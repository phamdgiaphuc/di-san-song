import calendar
import csv
import io
from collections import defaultdict
from datetime import date, datetime
from typing import Any
from sqlalchemy.orm import Session
from src.audit.models import AuditLog
from src.auth.models import User
from src.booking.models import Booking
from src.booking.state_machine import compute_booking_retained_amount
from src.common.cache import ADMIN_ANALYTICS_NS, cache_store
from src.common.config import get_settings
from src.common.models import get_config_value
from src.common.telemetry import trace_span
from src.common.time_utils import VN_TZ, ensure_utc, utc_now
from src.passport.models import Review
from src.payment.models import Payment, Refund
from src.tour.models import Provider, Tour, TourSession

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_csv_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection (CSV/Excel DDE) on string cells."""
    if isinstance(value, str) and value and value[0] in _FORMULA_PREFIXES:
        return "'" + value
    return value


def _build_commission_history(db: Session) -> dict[str, list[tuple[datetime, int, int]]]:
    """Build per-provider timeline of commission_rate changes from immutable audit logs."""
    logs = (
        db.query(
            AuditLog.entity_id,
            AuditLog.created_at,
            AuditLog.old_value,
            AuditLog.new_value,
        )
        .filter(
            AuditLog.entity_type == "provider",
            AuditLog.entity_id.isnot(None),
            AuditLog.old_value.isnot(None),
            AuditLog.new_value.isnot(None),
        )
        .order_by(AuditLog.created_at.asc(), AuditLog.id.asc())
        .all()
    )
    history: dict[str, list[tuple[datetime, int, int]]] = defaultdict(list)
    for entity_id, created_at, old_value, new_value in logs:
        if not isinstance(old_value, dict) or not isinstance(new_value, dict):
            continue
        old_rate = old_value.get("commission_rate")
        new_rate = new_value.get("commission_rate")
        if old_rate is None or new_rate is None or int(old_rate) == int(new_rate):
            continue
        history[str(entity_id)].append(
            (ensure_utc(created_at), int(old_rate), int(new_rate))
        )
    return history


def _effective_commission_rate(
    provider_id: str,
    at_dt: datetime,
    prov_map: dict[str, Any],
    commission_history: dict[str, list[tuple[datetime, int, int]]],
    default_rate: int,
) -> int:
    events = commission_history.get(provider_id)
    if events:
        at_utc = ensure_utc(at_dt)
        for change_ts, old_rate, _new_rate in events:
            if change_ts > at_utc:
                return old_rate
        return events[-1][2]
    prov = prov_map.get(provider_id)
    return prov.commission_rate if prov else default_rate


def _booking_retained_gross(b: Booking, refunds_for_booking: list[Refund]) -> int:
    """Compute retained gross revenue for a booking (net of non-rejected refunds)."""
    if b.status in ("confirmed", "checked_in", "completed", "no_show"):
        return b.total_price
    if b.status in ("cancelled", "refunded") and b.paid_at is not None:
        non_rejected = sum(r.amount for r in refunds_for_booking if r.status != "rejected")
        if non_rejected == 0 and b.status == "refunded" and b.refund_amount:
            non_rejected = b.refund_amount
        return max(0, b.total_price - non_rejected)
    return 0


def _compute_admin_analytics_uncached(db: Session) -> dict[str, Any]:
    """Compute real DB analytics using column projections (no large text/JSON blobs)."""
    with trace_span("compute_admin_analytics"):
        bookings = (
            db.query(
                Booking.id,
                Booking.status,
                Booking.total_price,
                Booking.refund_amount,
                Booking.provider_id,
                Booking.tour_id,
                Booking.guest_count,
                Booking.paid_at,
                Booking.created_at,
            )
            .all()
        )
        provider_rows = (
            db.query(
                Provider.id,
                Provider.business_name,
                Provider.craft,
                Provider.verification_status,
                Provider.commission_rate,
                Provider.is_active,
                User.status.label("user_status"),
                User.deleted_at.label("user_deleted_at"),
            )
            .outerjoin(User, User.id == Provider.user_id)
            .all()
        )
        live_providers = [
            p
            for p in provider_rows
            if p.user_status is not None
            and p.user_status != "deleted"
            and p.user_deleted_at is None
        ]
        live_provider_ids = {p.id for p in live_providers}

        all_tours = (
            db.query(
                Tour.id,
                Tour.provider_id,
                Tour.craft,
                Tour.status,
                Tour.is_active,
            )
            .all()
        )
        live_tours = [
            t for t in all_tours if t.provider_id in live_provider_ids and t.status != "deleted"
        ]
        live_tour_ids = {t.id for t in live_tours}
        live_sessions = (
            db.query(
                TourSession.tour_id,
                TourSession.capacity,
                TourSession.booked_count,
            )
            .filter(TourSession.tour_id.in_(live_tour_ids))
            .all()
            if live_tour_ids
            else []
        )
        reviews = (
            db.query(Review.provider_id, Review.rating)
            .join(User, User.id == Review.user_id)
            .filter(User.deleted_at.is_(None))
            .all()
        )
        payments = db.query(Payment.booking_id, Payment.amount, Payment.status).all()
        refunds = db.query(Refund.booking_id, Refund.amount, Refund.status).all()

        prov_map = {p.id: p for p in provider_rows}
        tour_map = {t.id: t for t in all_tours}
        default_rate = int(get_config_value(db, "default_commission_rate", 10))
        commission_history = _build_commission_history(db)

        payments_by_booking: dict[str, list[Any]] = defaultdict(list)
        for pay in payments:
            payments_by_booking[pay.booking_id].append(pay)

        refunds_by_booking: dict[str, list[Any]] = defaultdict(list)
        for r in refunds:
            refunds_by_booking[r.booking_id].append(r)

        # Pre-compute per-booking retained gross and historical commission once for exact consistency
        revenue_rows: list[tuple[Any, int, int]] = []
        for b in bookings:
            _captured, retained = compute_booking_retained_amount(
                b.status,
                b.total_price,
                b.refund_amount,
                payments_by_booking[b.id],
                refunds_by_booking[b.id],
            )
            if retained <= 0:
                continue
            rate = _effective_commission_rate(
                b.provider_id,
                b.paid_at or b.created_at,
                prov_map,
                commission_history,
                default_rate,
            )
            fee = round(retained * rate / 100)
            revenue_rows.append((b, retained, fee))

        gmv = sum(retained for _, retained, _ in revenue_rows)
        platform_commission = sum(fee for _, _, fee in revenue_rows)
        net_payout = gmv - platform_commission

        status_counts: dict[str, int] = defaultdict(int)
        for b in bookings:
            status_counts[b.status] += 1

        total_cap = sum(s.capacity for s in live_sessions)
        total_booked = sum(s.booked_count for s in live_sessions)
        occupancy_rate = round((total_booked / total_cap) * 100, 1) if total_cap > 0 else 0.0

        completed_count = status_counts["completed"]
        completion_rate = (
            round((completed_count / len(revenue_rows)) * 100, 1) if revenue_rows else 0.0
        )

        # Real monthly & daily revenue series grouped by Vietnam time (UTC+7)
        monthly_map: dict[str, dict[str, Any]] = {}
        daily_bucket: dict[str, dict[str, int]] = {}
        for b, retained, fee in revenue_rows:
            dt_vn = ensure_utc(b.paid_at or b.created_at).astimezone(VN_TZ)
            ym = dt_vn.strftime("%Y-%m")
            ymd = dt_vn.strftime("%Y-%m-%d")
            label = f"Th{dt_vn.month:02d}/{dt_vn.year}"
            if ym not in monthly_map:
                monthly_map[ym] = {
                    "month": ym,
                    "label": label,
                    "gross": 0,
                    "commission": 0,
                    "net": 0,
                    "bookings": 0,
                }
            monthly_map[ym]["gross"] += retained
            monthly_map[ym]["commission"] += fee
            monthly_map[ym]["net"] += retained - fee
            monthly_map[ym]["bookings"] += 1

            if ymd not in daily_bucket:
                daily_bucket[ymd] = {"gross": 0, "commission": 0, "net": 0, "bookings": 0}
            daily_bucket[ymd]["gross"] += retained
            daily_bucket[ymd]["commission"] += fee
            daily_bucket[ymd]["net"] += retained - fee
            daily_bucket[ymd]["bookings"] += 1

        monthly_series = [monthly_map[k] for k in sorted(monthly_map.keys())]

        # Expand every covered month (plus current VN month if any revenue exists) into full calendar days
        today_vn = utc_now().astimezone(VN_TZ).date()
        covered_months = set(monthly_map.keys())
        if revenue_rows:
            covered_months.add(today_vn.strftime("%Y-%m"))

        daily_series: list[dict[str, Any]] = []
        for ym in sorted(covered_months):
            year_i, month_i = int(ym[:4]), int(ym[5:7])
            days_in_month = calendar.monthrange(year_i, month_i)[1]
            month_label = f"Tháng {month_i:02d}/{year_i}"
            for day_num in range(1, days_in_month + 1):
                d_obj = date(year_i, month_i, day_num)
                ymd = d_obj.strftime("%Y-%m-%d")
                bucket = daily_bucket.get(ymd)
                daily_series.append(
                    {
                        "date": ymd,
                        "month": ym,
                        "month_label": month_label,
                        "day": day_num,
                        "label": f"{day_num:02d}/{month_i:02d}",
                        "full_label": f"{day_num:02d}/{month_i:02d}/{year_i}",
                        "gross": bucket["gross"] if bucket else 0,
                        "commission": bucket["commission"] if bucket else 0,
                        "net": bucket["net"] if bucket else 0,
                        "bookings": bucket["bookings"] if bucket else 0,
                        "is_future": d_obj > today_vn,
                    }
                )

        # Craft category breakdown
        craft_map: dict[str, dict[str, Any]] = {}
        for b, retained, _ in revenue_rows:
            t = tour_map.get(b.tour_id)
            craft = t.craft if t else "Khác"
            if craft not in craft_map:
                craft_map[craft] = {"craft": craft, "bookings": 0, "guests": 0, "gross": 0}
            craft_map[craft]["bookings"] += 1
            craft_map[craft]["guests"] += b.guest_count
            craft_map[craft]["gross"] += retained
        craft_breakdown = sorted(craft_map.values(), key=lambda x: x["gross"], reverse=True)

        # Provider performance breakdown
        rev_by_prov: dict[str, list[Any]] = defaultdict(list)
        for r in reviews:
            rev_by_prov[r.provider_id].append(r)

        sess_by_tour: dict[str, list[Any]] = defaultdict(list)
        for s in live_sessions:
            sess_by_tour[s.tour_id].append(s)

        tours_by_prov: dict[str, list[Any]] = defaultdict(list)
        for t in live_tours:
            tours_by_prov[t.provider_id].append(t)

        rev_rows_by_prov: dict[str, list[tuple[Any, int, int]]] = defaultdict(list)
        for item in revenue_rows:
            rev_rows_by_prov[item[0].provider_id].append(item)

        provider_perf: list[dict[str, Any]] = []
        for p in live_providers:
            p_rev_rows = rev_rows_by_prov[p.id]
            p_gross = sum(retained for _, retained, _ in p_rev_rows)
            p_fee = sum(fee for _, _, fee in p_rev_rows)
            p_tours = tours_by_prov[p.id]
            p_sessions = [s for t in p_tours for s in sess_by_tour[t.id]]
            p_cap = sum(s.capacity for s in p_sessions)
            p_booked = sum(s.booked_count for s in p_sessions)
            p_revs = rev_by_prov[p.id]
            avg_r = round(sum(r.rating for r in p_revs) / len(p_revs), 2) if p_revs else 0.0
            provider_perf.append(
                {
                    "provider_id": p.id,
                    "business_name": p.business_name,
                    "craft": p.craft,
                    "verification_status": p.verification_status,
                    "commission_rate": p.commission_rate,
                    "paid_bookings": len(p_rev_rows),
                    "completed_bookings": sum(1 for b, _, _ in p_rev_rows if b.status == "completed"),
                    "gross_revenue": p_gross,
                    "platform_commission": p_fee,
                    "net_payout": p_gross - p_fee,
                    "occupancy_rate": round((p_booked / p_cap) * 100, 1) if p_cap > 0 else 0.0,
                    "avg_rating": avg_r,
                    "review_count": len(p_revs),
                }
            )
        provider_perf.sort(key=lambda x: x["gross_revenue"], reverse=True)

        return {
            "overview": {
                "total_gmv": gmv,
                "platform_commission": platform_commission,
                "net_payout": net_payout,
                "total_bookings": len(bookings),
                "paid_bookings": len(revenue_rows),
                "completed_bookings": completed_count,
                "completion_rate": completion_rate,
                "occupancy_rate": occupancy_rate,
                "pending_refunds": sum(1 for r in refunds if r.status == "pending"),
                "pending_providers": sum(1 for p in live_providers if p.verification_status == "pending" and p.is_active),
                "pending_tours": sum(1 for t in live_tours if t.status == "pending_review"),
                "active_providers": sum(1 for p in live_providers if p.verification_status == "approved" and p.is_active),
                "published_tours": sum(1 for t in live_tours if t.status == "published" and t.is_active),
                "status_counts": dict(status_counts),
            },
            "monthly_series": monthly_series,
            "daily_series": daily_series,
            "craft_breakdown": craft_breakdown,
            "provider_performance": provider_perf,
        }


def compute_admin_analytics(db: Session, *, bypass_cache: bool = False) -> dict[str, Any]:
    """Integrated Analyst dashboard metrics with Stage 2 shared cache & commit-aware invalidation."""
    ttl = getattr(get_settings(), "CACHE_ANALYTICS_TTL_SECONDS", 60)
    return cache_store.get_or_load(
        ADMIN_ANALYTICS_NS,
        "overview",
        ttl,
        lambda: _compute_admin_analytics_uncached(db),
        bypass=bypass_cache,
    )


def export_analytics_csv(db: Session, *, bypass_cache: bool = False) -> str:
    data = compute_admin_analytics(db, bypass_cache=bypass_cache)
    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for Excel
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Làng nghề",
            "Nghề thủ công",
            "Trạng thái duyệt",
            "Chiết khấu (%)",
            "Đơn đã thanh toán",
            "Đơn hoàn tất",
            "Tổng GMV (VND)",
            "Hoa hồng nền tảng (VND)",
            "Thực nhận Provider (VND)",
            "Tỷ lệ lấp đầy (%)",
            "Đánh giá TB",
        ]
    )
    for row in data["provider_performance"]:
        writer.writerow(
            [
                _sanitize_csv_cell(row["business_name"]),
                _sanitize_csv_cell(row["craft"]),
                _sanitize_csv_cell(row["verification_status"]),
                row["commission_rate"],
                row["paid_bookings"],
                row["completed_bookings"],
                row["gross_revenue"],
                row["platform_commission"],
                row["net_payout"],
                row["occupancy_rate"],
                row["avg_rating"],
            ]
        )
    return buf.getvalue()
