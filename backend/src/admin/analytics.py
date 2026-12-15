import csv
import io
from collections import defaultdict
from typing import Any
from sqlalchemy.orm import Session
from src.booking.models import Booking
from src.common.models import get_config_value
from src.common.time_utils import VN_TZ, ensure_utc
from src.passport.models import Review
from src.payment.models import Refund
from src.tour.models import Provider, Tour, TourSession


def compute_admin_analytics(db: Session) -> dict[str, Any]:
    """Integrated Analyst dashboard metrics computed from real DB rows (no fake hardcoded months)."""
    bookings = db.query(Booking).all()
    providers = db.query(Provider).all()
    tours = db.query(Tour).all()
    sessions = db.query(TourSession).all()
    reviews = db.query(Review).all()
    refunds = db.query(Refund).all()

    prov_map = {p.id: p for p in providers}
    tour_map = {t.id: t for t in tours}
    default_rate = int(get_config_value(db, "default_commission_rate", 10))

    paid_statuses = {"confirmed", "checked_in", "completed"}
    paid_bookings = [b for b in bookings if b.status in paid_statuses]

    gmv = sum(b.total_price for b in paid_bookings)
    platform_commission = 0
    for b in paid_bookings:
        prov = prov_map.get(b.provider_id)
        rate = prov.commission_rate if prov else default_rate
        platform_commission += round(b.total_price * rate / 100)
    net_payout = gmv - platform_commission

    status_counts: dict[str, int] = defaultdict(int)
    for b in bookings:
        status_counts[b.status] += 1

    total_cap = sum(s.capacity for s in sessions)
    total_booked = sum(s.booked_count for s in sessions)
    occupancy_rate = round((total_booked / total_cap) * 100, 1) if total_cap > 0 else 0.0

    completed_count = status_counts["completed"]
    completion_rate = (
        round((completed_count / len(paid_bookings)) * 100, 1) if paid_bookings else 0.0
    )

    # Real monthly revenue series grouped by VN month (YYYY-MM)
    monthly_map: dict[str, dict[str, Any]] = {}
    for b in paid_bookings:
        dt_vn = ensure_utc(b.paid_at or b.created_at).astimezone(VN_TZ)
        ym = dt_vn.strftime("%Y-%m")
        label = f"T{dt_vn.month}/{str(dt_vn.year)[2:]}"
        if ym not in monthly_map:
            monthly_map[ym] = {
                "month": ym,
                "label": label,
                "gross": 0,
                "commission": 0,
                "net": 0,
                "bookings": 0,
            }
        prov = prov_map.get(b.provider_id)
        rate = prov.commission_rate if prov else default_rate
        fee = round(b.total_price * rate / 100)
        monthly_map[ym]["gross"] += b.total_price
        monthly_map[ym]["commission"] += fee
        monthly_map[ym]["net"] += b.total_price - fee
        monthly_map[ym]["bookings"] += 1

    monthly_series = [monthly_map[k] for k in sorted(monthly_map.keys())]

    # Craft category breakdown
    craft_map: dict[str, dict[str, Any]] = {}
    for b in paid_bookings:
        t = tour_map.get(b.tour_id)
        craft = t.craft if t else "Khác"
        if craft not in craft_map:
            craft_map[craft] = {"craft": craft, "bookings": 0, "guests": 0, "gross": 0}
        craft_map[craft]["bookings"] += 1
        craft_map[craft]["guests"] += b.guest_count
        craft_map[craft]["gross"] += b.total_price
    craft_breakdown = sorted(craft_map.values(), key=lambda x: x["gross"], reverse=True)

    # Provider performance breakdown
    rev_by_prov: dict[str, list[Review]] = defaultdict(list)
    for r in reviews:
        rev_by_prov[r.provider_id].append(r)

    sess_by_tour: dict[str, list[TourSession]] = defaultdict(list)
    for s in sessions:
        sess_by_tour[s.tour_id].append(s)

    provider_perf: list[dict[str, Any]] = []
    for p in providers:
        p_bookings = [b for b in paid_bookings if b.provider_id == p.id]
        p_gross = sum(b.total_price for b in p_bookings)
        p_fee = round(p_gross * p.commission_rate / 100)
        p_tours = [t for t in tours if t.provider_id == p.id]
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
                "paid_bookings": len(p_bookings),
                "completed_bookings": sum(1 for b in p_bookings if b.status == "completed"),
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
            "paid_bookings": len(paid_bookings),
            "completed_bookings": completed_count,
            "completion_rate": completion_rate,
            "occupancy_rate": occupancy_rate,
            "pending_refunds": sum(1 for r in refunds if r.status == "pending"),
            "pending_providers": sum(1 for p in providers if p.verification_status == "pending"),
            "pending_tours": sum(1 for t in tours if t.status == "pending_review"),
            "active_providers": sum(1 for p in providers if p.verification_status == "approved"),
            "published_tours": sum(1 for t in tours if t.status == "published"),
            "status_counts": dict(status_counts),
        },
        "monthly_series": monthly_series,
        "craft_breakdown": craft_breakdown,
        "provider_performance": provider_perf,
    }


def export_analytics_csv(db: Session) -> str:
    data = compute_admin_analytics(db)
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
                row["business_name"],
                row["craft"],
                row["verification_status"],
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
