import hashlib
import json
import re
import secrets
import threading
import uuid
from collections import defaultdict
from datetime import timedelta
from typing import Any, Callable

from sqlalchemy import and_, case, func, or_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.audit.models import AuditLog
from src.audit.service import write_audit_log
from src.auth.models import User
from src.auth.service import is_plausible_cccd, normalize_cccd, normalize_phone
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.telemetry import trace_span
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.notification.service import sync_booking_reminder
from src.outbox.service import enqueue_event, relay_pending_events
from src.passport.models import Review
from src.passport.service import validate_voucher_for_user
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment, Refund, RefundPolicy
from src.payment.service import (
    create_cancellation_refunds_for_booking,
    get_refund_percent_for_hours,
)
from src.security.checkin_qr import sign_checkin_token
from src.security.pii import mask_cccd, mask_email, mask_phone
from src.tour.models import Provider, Tour, TourSession
from src.tour.service import release_seats, reserve_seats, serialize_session, tour_honors_holds

from .models import Booking
from .state_machine import (
    assert_booking_transition,
    compute_booking_retained_amount,
    derive_payment_status,
)

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
MAX_RESCHEDULES_PER_BOOKING = 2
MAX_PAYMENT_ATTEMPTS_PER_BOOKING = 5
_USER_HOLD_LOCKS: tuple[threading.Lock, ...] = tuple(threading.Lock() for _ in range(256))


def _get_user_hold_lock(user_id: str) -> threading.Lock:
    idx = int.from_bytes(hashlib.sha256(user_id.encode("utf-8")).digest()[:2], "big") % len(_USER_HOLD_LOCKS)
    return _USER_HOLD_LOCKS[idx]


def _generate_unique_booking_code(db: Session) -> str:
    """Fix Review.md #2: 6-char high-entropy DSS-XXXXXX code checked against DB."""
    for _ in range(10):
        suffix = "".join(secrets.choice(ALPHABET) for _ in range(6))
        code = f"DSS-{suffix}"
        if not db.query(Booking.id).filter(Booking.code == code).first():
            return code
    return f"DSS-{uuid.uuid4().hex[:6].upper()}"


def _compute_request_hash(body_dict: dict[str, Any]) -> str:
    encoded = json.dumps(body_dict, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _fetch_idempotency_and_active_holds(
    db: Session,
    *,
    user_id: str,
    idempotency_key: str,
    now: Any,
) -> tuple[str | None, int]:
    """Fetch matching idempotency booking ID and active pending-hold count in ONE SQL query."""
    is_same_idem = Booking.idempotency_key == idempotency_key
    is_active_hold = and_(Booking.status == "pending", Booking.hold_expires_at > now)
    existing_id, active_holds = (
        db.query(
            func.max(case((is_same_idem, Booking.id))),
            func.count(case((is_active_hold, 1))),
        )
        .filter(
            Booking.user_id == user_id,
            or_(is_same_idem, is_active_hold),
        )
        .one()
    )
    return existing_id, int(active_holds or 0)


def _booking_session_rescheduled_forward(b: Booking, s: TourSession | None) -> bool:
    return (
        s is not None
        and b.slot_start_at is not None
        and ensure_utc(s.start_at) > ensure_utc(b.slot_start_at)
    )


def _eff_booking_start(b: Booking, s: TourSession | None):
    if _booking_session_rescheduled_forward(b, s):
        return ensure_utc(b.slot_start_at)
    if s is not None:
        return ensure_utc(s.start_at)
    if b.slot_start_at is not None:
        return ensure_utc(b.slot_start_at)
    return None


def _eff_booking_end(b: Booking, s: TourSession | None):
    if _booking_session_rescheduled_forward(b, s) and b.slot_end_at is not None:
        return ensure_utc(b.slot_end_at)
    if s is not None:
        return ensure_utc(s.end_at)
    if b.slot_end_at is not None:
        return ensure_utc(b.slot_end_at)
    return None


def _booking_on_live_session_cycle(b_slot_start_at: Any, s: TourSession | None) -> bool:
    return s is not None and (
        b_slot_start_at is None or ensure_utc(s.start_at) <= ensure_utc(b_slot_start_at)
    )


def _compute_effective_cancel_refund_percent(
    db: Session,
    booking: Booking,
    session: TourSession | None,
    tour: Tour | None,
    now: Any,
    provider: Provider | None = None,
) -> tuple[int, bool]:
    """Return (refund_percent, waived_by_tour_state)."""
    if booking.status != "confirmed":
        return 0, False
    if not tour or tour.status in ("suspended", "archived", "deleted"):
        return 100, True
    prov = provider or db.query(Provider).filter(Provider.id == booking.provider_id).first()
    if not prov or not prov.is_active or prov.verification_status != "approved":
        return 100, True
    eff_start = _eff_booking_start(booking, session)
    hours_until = (
        (eff_start - now).total_seconds() / 3600.0
        if eff_start is not None
        else 48.0
    )
    refund_percent = get_refund_percent_for_hours(db, hours_until)
    # Prevent reschedule-then-cancel refund policy bypass: cap refund_percent at the
    # lowest policy percentage that applied prior to any earlier reschedule of this booking.
    if booking.reschedule_count > 0:
        resched_logs = (
            db.query(AuditLog)
            .filter(
                AuditLog.action == "BOOKING_RESCHEDULE",
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == booking.id,
            )
            .all()
        )
        prior_caps = [
            int(log.old_value["max_refund_percent"])
            for log in resched_logs
            if isinstance(log.old_value, dict)
            and log.old_value.get("max_refund_percent") is not None
        ]
        if prior_caps:
            refund_percent = min(refund_percent, min(prior_caps))
    return refund_percent, False


def _refund_percent_from_policies(policies: list[RefundPolicy], hours_until_slot: float) -> int:
    if not policies:
        if hours_until_slot >= 48:
            return 100
        if hours_until_slot >= 24:
            return 50
        return 0
    for policy in policies:
        if hours_until_slot >= policy.hours_before:
            return policy.refund_percent
    return 0


def _build_booking_dict(
    b: Booking,
    *,
    payments: list[Payment],
    refunds: list[Refund],
    review_id: str | None,
    session: TourSession | None,
    tour_title: str | None,
    tour_status: str | None,
    provider_name: str | None,
    now: Any,
    effective_refund_percent: int | None,
    include_checkin_token: bool,
    checkin_grace_minutes: int,
    include_payment_url: bool,
    mask_provider_pii: bool,
) -> dict[str, Any]:
    payment_status = derive_payment_status(payments, refunds, booking_status=b.status)
    captured_amount, retained_amount = compute_booking_retained_amount(
        b.status, b.total_price, b.refund_amount, payments, refunds
    )
    latest_payment = payments[0] if payments else None
    latest_refund = refunds[0] if refunds else None

    snap_date = b.slot_date or (session.date if session else None)
    snap_start_time = b.slot_start_time or (session.start_time if session else None)
    snap_start_at = b.slot_start_at or (session.start_at if session else None)
    snap_end_at = b.slot_end_at or (session.end_at if session else None)

    checkin_token: str | None = None
    if include_checkin_token and b.status == "confirmed" and b.checkin_jti and snap_end_at is not None:
        checkin_token = sign_checkin_token(
            booking_id=b.id,
            booking_code=b.code,
            session_id=b.session_id,
            checkin_jti=b.checkin_jti,
            session_end_at=snap_end_at,
            grace_minutes=checkin_grace_minutes,
        )

    payment_url: str | None = None
    if (
        include_payment_url
        and b.status == "pending"
        and ensure_utc(b.hold_expires_at) > now
        and latest_payment is not None
        and latest_payment.status == "pending"
    ):
        payment_url = latest_payment.payment_url

    can_retry_payment = bool(
        include_payment_url
        and b.status == "pending"
        and ensure_utc(b.hold_expires_at) > now
        and (latest_payment is None or latest_payment.status == "failed")
    )

    visitor_cccd = b.visitor_cccd
    visitor_phone = b.visitor_phone
    visitor_email = b.visitor_email
    companions_out = b.companions or []
    if mask_provider_pii:
        visitor_cccd = mask_cccd(b.visitor_cccd) or ""
        if b.status not in ("confirmed", "checked_in", "completed"):
            visitor_phone = mask_phone(b.visitor_phone) or ""
            visitor_email = mask_email(b.visitor_email)
            companions_out = [
                {
                    **c,
                    "phone": mask_phone(c.get("phone")) or "" if isinstance(c, dict) else "",
                }
                for c in companions_out
            ]

    return {
        "id": b.id,
        "code": b.code,
        "tour_id": b.tour_id,
        "slot_id": b.session_id,
        "session_id": b.session_id,
        "provider_id": b.provider_id,
        "visitor_id": b.user_id,
        "visitor_name": b.visitor_name,
        "visitor_cccd": visitor_cccd,
        "visitor_phone": visitor_phone,
        "visitor_email": visitor_email,
        "guests": b.guest_count,
        "total_amount": b.total_price,
        "discount_amount": b.discount_amount,
        "voucher_code": b.voucher_code,
        "selected_addons": b.selected_addons or [],
        "companions": companions_out,
        "status": b.status,
        "payment_status": payment_status,
        "captured_amount": captured_amount,
        "retained_amount": retained_amount,
        "refund_status": latest_refund.status if latest_refund else None,
        "refund_reason": latest_refund.reason if latest_refund else None,
        "effective_refund_percent": effective_refund_percent,
        "tour_title": tour_title,
        "tour_status": tour_status,
        "provider_name": provider_name,
        "slot_date": snap_date,
        "slot_start_time": snap_start_time,
        "slot_start_at": to_utc_iso(snap_start_at) if snap_start_at else None,
        "slot_end_at": to_utc_iso(snap_end_at) if snap_end_at else None,
        "order_ref": latest_payment.order_ref if latest_payment else None,
        "payment_url": payment_url,
        "can_retry_payment": can_retry_payment,
        "checkin_token": checkin_token,
        "checkin_method": b.checkin_method,
        "hold_expires_at": to_utc_iso(b.hold_expires_at),
        "paid_at": to_utc_iso(b.paid_at),
        "checked_in_at": to_utc_iso(b.checked_in_at),
        "completed_at": to_utc_iso(b.completed_at),
        "stamped_at": to_utc_iso(b.completed_at),
        "reschedule_count": b.reschedule_count,
        "craft_status": b.craft_status,
        "craft_note": b.craft_note,
        "craft_updated_at": to_utc_iso(b.craft_updated_at),
        "cancelled_reason": b.cancelled_reason,
        "cancelled_at": to_utc_iso(b.cancelled_at),
        "refund_amount": b.refund_amount,
        "review_id": review_id,
        "created_at": to_utc_iso(b.created_at),
    }


def serialize_bookings_batch(
    db: Session,
    bookings: list[Booking],
    *,
    include_checkin_token: bool = False,
    include_payment_url: bool = False,
    mask_provider_pii: bool = False,
    checkin_token_predicate: Callable[[Booking], bool] | None = None,
    payment_url_predicate: Callable[[Booking], bool] | None = None,
) -> list[dict[str, Any]]:
    """Serialize N bookings using a constant number of batch SQL queries (eliminates N+1)."""
    if not bookings:
        return []

    with trace_span("serialize_bookings_batch", desc=f"{len(bookings)} rows", count=len(bookings)):
        booking_ids = [b.id for b in bookings]
        session_ids = list({b.session_id for b in bookings if b.session_id})
        tour_ids = list({b.tour_id for b in bookings if b.tour_id})
        provider_ids = list({b.provider_id for b in bookings if b.provider_id})

        payments_by_booking: dict[str, list[Payment]] = defaultdict(list)
        for pay in (
            db.query(Payment)
            .filter(Payment.booking_id.in_(booking_ids))
            .order_by(Payment.created_at.desc())
            .all()
        ):
            payments_by_booking[pay.booking_id].append(pay)

        refunds_by_booking: dict[str, list[Refund]] = defaultdict(list)
        for ref in (
            db.query(Refund)
            .filter(Refund.booking_id.in_(booking_ids))
            .order_by(Refund.created_at.desc())
            .all()
        ):
            refunds_by_booking[ref.booking_id].append(ref)

        review_id_by_booking: dict[str, str] = {}
        for rev_id, b_id in (
            db.query(Review.id, Review.booking_id)
            .filter(Review.booking_id.in_(booking_ids))
            .all()
        ):
            review_id_by_booking.setdefault(b_id, rev_id)

        sessions_by_id: dict[str, TourSession] = (
            {
                s.id: s
                for s in db.query(TourSession).filter(TourSession.id.in_(session_ids)).all()
            }
            if session_ids
            else {}
        )
        tours_by_id: dict[str, tuple[str, str]] = (
            {
                t_id: (t_title, t_status)
                for t_id, t_title, t_status in db.query(Tour.id, Tour.title, Tour.status)
                .filter(Tour.id.in_(tour_ids))
                .all()
            }
            if tour_ids
            else {}
        )
        providers_by_id: dict[str, tuple[str, bool, str]] = (
            {
                p_id: (p_name, bool(p_active), p_ver)
                for p_id, p_name, p_active, p_ver in db.query(
                    Provider.id,
                    Provider.business_name,
                    Provider.is_active,
                    Provider.verification_status,
                )
                .filter(Provider.id.in_(provider_ids))
                .all()
            }
            if provider_ids
            else {}
        )

        now = utc_now()
        need_policy_bookings: list[Booking] = []
        need_resched_ids: list[str] = []
        need_checkin_grace = False

        for b in bookings:
            sess = sessions_by_id.get(b.session_id)
            eff_start = _eff_booking_start(b, sess)
            tour_info = tours_by_id.get(b.tour_id)
            prov_info = providers_by_id.get(b.provider_id)
            provider_ok = bool(prov_info and prov_info[1] and prov_info[2] == "approved")
            if b.status == "confirmed" and (eff_start is None or eff_start > now):
                if tour_info and tour_info[1] not in ("suspended", "archived", "deleted") and provider_ok:
                    need_policy_bookings.append(b)
                    if b.reschedule_count > 0:
                        need_resched_ids.append(b.id)
            want_qr = (
                checkin_token_predicate(b)
                if checkin_token_predicate is not None
                else include_checkin_token
            )
            if want_qr and b.status == "confirmed" and b.checkin_jti and (b.slot_end_at is not None or sess is not None):
                need_checkin_grace = True

        policies: list[RefundPolicy] = (
            db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
            if need_policy_bookings
            else []
        )

        prior_caps_by_booking: dict[str, int] = {}
        if need_resched_ids:
            for ent_id, old_val in (
                db.query(AuditLog.entity_id, AuditLog.old_value)
                .filter(
                    AuditLog.action == "BOOKING_RESCHEDULE",
                    AuditLog.entity_type == "booking",
                    AuditLog.entity_id.in_(need_resched_ids),
                )
                .all()
            ):
                if isinstance(old_val, dict) and old_val.get("max_refund_percent") is not None:
                    cap = int(old_val["max_refund_percent"])
                    key = str(ent_id)
                    if key not in prior_caps_by_booking or cap < prior_caps_by_booking[key]:
                        prior_caps_by_booking[key] = cap

        checkin_grace = (
            int(get_config_value(db, "checkin_grace_minutes", 60))
            if need_checkin_grace
            else 60
        )

        out: list[dict[str, Any]] = []
        for b in bookings:
            sess = sessions_by_id.get(b.session_id)
            tour_info = tours_by_id.get(b.tour_id)
            tour_title = tour_info[0] if tour_info else None
            tour_status = tour_info[1] if tour_info else None
            prov_info = providers_by_id.get(b.provider_id)
            provider_name = prov_info[0] if prov_info else None
            provider_ok = bool(prov_info and prov_info[1] and prov_info[2] == "approved")

            eff_start = _eff_booking_start(b, sess)
            effective_refund_percent: int | None = None
            if b.status == "confirmed" and (eff_start is None or eff_start > now):
                if (
                    not tour_info
                    or tour_status in ("suspended", "archived", "deleted")
                    or not provider_ok
                ):
                    effective_refund_percent = 100
                else:
                    hours_until = (
                        (eff_start - now).total_seconds() / 3600.0
                        if eff_start is not None
                        else 48.0
                    )
                    pct = _refund_percent_from_policies(policies, hours_until)
                    prior_cap = prior_caps_by_booking.get(b.id)
                    if prior_cap is not None:
                        pct = min(pct, prior_cap)
                    effective_refund_percent = pct
            elif b.status == "pending":
                effective_refund_percent = 0

            want_qr = (
                checkin_token_predicate(b)
                if checkin_token_predicate is not None
                else include_checkin_token
            )
            want_pay = (
                payment_url_predicate(b)
                if payment_url_predicate is not None
                else include_payment_url
            )

            out.append(
                _build_booking_dict(
                    b,
                    payments=payments_by_booking[b.id],
                    refunds=refunds_by_booking[b.id],
                    review_id=review_id_by_booking.get(b.id),
                    session=sess,
                    tour_title=tour_title,
                    tour_status=tour_status,
                    provider_name=provider_name,
                    now=now,
                    effective_refund_percent=effective_refund_percent,
                    include_checkin_token=want_qr,
                    checkin_grace_minutes=checkin_grace,
                    include_payment_url=want_pay,
                    mask_provider_pii=mask_provider_pii,
                )
            )
        return out


def serialize_booking(
    db: Session,
    b: Booking,
    *,
    include_checkin_token: bool = False,
    include_payment_url: bool = False,
    mask_provider_pii: bool = False,
) -> dict[str, Any]:
    return serialize_bookings_batch(
        db,
        [b],
        include_checkin_token=include_checkin_token,
        include_payment_url=include_payment_url,
        mask_provider_pii=mask_provider_pii,
    )[0]


def create_booking(
    db: Session,
    *,
    user_id: str,
    idempotency_key: str,
    body: Any,
) -> tuple[dict[str, Any], bool]:
    """Create a pending booking with 15-minute hold and atomic seat reservation.
    Returns (serialized_booking, is_replay).
    """
    if len(idempotency_key) > 64:
        raise AppError(422, "VALIDATION_ERROR", "Idempotency-Key không được vượt quá 64 ký tự.")

    req_hash = _compute_request_hash(body.model_dump())
    now = utc_now()

    # 1. Idempotency pre-check + active pending-hold count in ONE SQL query
    existing_id, active_holds = _fetch_idempotency_and_active_holds(
        db,
        user_id=user_id,
        idempotency_key=idempotency_key,
        now=now,
    )
    if existing_id:
        existing = db.get(Booking, existing_id)
        if existing:
            if existing.request_hash != req_hash:
                raise AppError(
                    422,
                    "IDEMPOTENCY_KEY_REUSED",
                    "Idempotency-Key đã được dùng cho một yêu cầu đặt chỗ khác.",
                )
            return serialize_booking(db, existing, include_payment_url=True), True

    # 2. Validate inputs
    clean_name = body.visitor_name.strip()
    if len(clean_name) < 2:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Họ và tên người đại diện cần có ít nhất 2 ký tự.",
        )
    raw_email = (body.visitor_email or "").strip().lower()
    if raw_email and not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", raw_email):
        raise AppError(422, "VALIDATION_ERROR", "Email liên hệ không hợp lệ.")
    clean_email = raw_email or None
    clean_cccd = normalize_cccd(body.visitor_cccd) or ""
    if not is_plausible_cccd(clean_cccd):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Số CCCD không hợp lệ (cần đúng 12 chữ số, không được gồm 12 chữ số giống nhau).",
        )
    clean_phone = normalize_phone(body.visitor_phone)
    if not re.match(r"^0\d{9,10}$", clean_phone):
        raise AppError(422, "VALIDATION_ERROR", "Số điện thoại cần gồm 10–11 chữ số.")

    # 3. Abuse limit D27: enforce active pending-hold cap (count fetched in step 1)
    max_holds = int(get_config_value(db, "booking_max_pending_holds_per_user", 3))
    if active_holds >= max_holds:
        raise AppError(
            429,
            "RATE_LIMITED",
            f"Bạn đang có {active_holds} đơn chờ thanh toán chưa hoàn tất (tối đa {max_holds}).",
            details={"reason": "pending_holds", "limit": max_holds},
        )

    # 4. Load tour, slot, provider, and owner in ONE query and pre-check availability
    row = (
        db.query(Tour, TourSession, Provider, User)
        .outerjoin(
            TourSession,
            (TourSession.id == body.slot_id) & (TourSession.tour_id == Tour.id),
        )
        .outerjoin(Provider, Provider.id == Tour.provider_id)
        .outerjoin(User, User.id == Provider.user_id)
        .filter(Tour.id == body.tour_id)
        .first()
    )
    tour, slot, provider, prov_owner = row if row else (None, None, None, None)
    if not tour or not slot or slot.tour_id != tour.id:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm hoặc suất học.")
    if tour.status != "published" or not tour.is_active:
        raise AppError(409, "BAD_STATE", "Trải nghiệm hiện không mở đặt chỗ.")
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not prov_owner
        or prov_owner.status != "active"
        or prov_owner.deleted_at is not None
    ):
        raise AppError(409, "BAD_STATE", "Làng nghề chưa được duyệt hoặc đã ngừng hoạt động.")

    if slot.is_locked or slot.status != "open" or ensure_utc(slot.start_at) <= now:
        raise AppError(409, "SLOT_UNAVAILABLE", "Suất trải nghiệm đã đóng, đã bắt đầu hoặc tạm khóa.")
    if (slot.capacity - slot.booked_count) < body.guests:
        raise AppError(
            409,
            "SLOT_UNAVAILABLE",
            f"Suất này chỉ còn {max(0, slot.capacity - slot.booked_count)} chỗ trống.",
        )

    # 5. Pricing calculation (whole VND)
    base_subtotal = tour.price_per_person * body.guests
    group_discount = 0
    if (
        tour.group_discount_min_guests
        and tour.group_discount_percent
        and body.guests >= tour.group_discount_min_guests
    ):
        pct = max(0, min(50, tour.group_discount_percent))
        group_discount = round(base_subtotal * pct / 100)

    valid_voucher, voucher_pct = validate_voucher_for_user(db, user_id, body.voucher_code)
    after_group = max(0, base_subtotal - group_discount)
    voucher_discount = round(after_group * voucher_pct / 100) if voucher_pct > 0 else 0
    total_discount = group_discount + voucher_discount

    addon_map = {a["id"]: a for a in (tour.addons or []) if "id" in a}
    dedup_addon_ids = list(dict.fromkeys(body.selected_addon_ids))
    invalid_addons = [aid for aid in dedup_addon_ids if aid not in addon_map]
    if invalid_addons:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            f"Dịch vụ bổ sung không thuộc tour này: {', '.join(invalid_addons)}",
        )
    selected_addons = [addon_map[aid] for aid in dedup_addon_ids]
    addons_total = sum(max(0, int(a.get("price", 0))) for a in selected_addons)

    total_price = max(1000, base_subtotal - total_discount + addons_total)

    hold_minutes = int(get_config_value(db, "booking_hold_minutes", 15))
    hold_expires_at = now + timedelta(minutes=hold_minutes)
    order_ref = "ORD-" + hashlib.sha256(f"{user_id}:{idempotency_key}".encode("utf-8")).hexdigest()[:16].upper()

    # 6. Architecture §9.1: Capture scalars & release read txn BEFORE calling payment adapter
    slot_id_val = slot.id
    slot_date_val = slot.date
    slot_start_time_val = slot.start_time
    slot_start_at_val = slot.start_at
    slot_end_at_val = slot.end_at
    tour_id_val = tour.id
    tour_title_val = tour.title
    tour_status_val = tour.status
    provider_id_val = tour.provider_id
    provider_name_val = provider.business_name
    db.rollback()

    adapter = get_payment_adapter()
    try:
        pay_res = adapter.create_payment(
            order_ref=order_ref,
            amount=total_price,
            currency="VND",
            return_url=f"/bookings/return",
            expires_at=hold_expires_at,
        )
    except Exception as exc:
        raise AppError(502, "PAYMENT_FAILED", "Không thể khởi tạo cổng thanh toán.") from exc

    # 7. Atomic per-user hold-limit serialization + seat reservation + booking + payment in ONE transaction
    user_lock = _get_user_hold_lock(user_id)
    user_lock.acquire()
    try:
        if db.get_bind().dialect.name == "postgresql":
            db.query(User.id).filter(User.id == user_id).with_for_update().first()

        now_commit = utc_now()
        existing_in_txn_id, active_holds_locked = _fetch_idempotency_and_active_holds(
            db,
            user_id=user_id,
            idempotency_key=idempotency_key,
            now=now_commit,
        )
        if existing_in_txn_id:
            existing_in_txn = db.get(Booking, existing_in_txn_id)
            if existing_in_txn:
                if existing_in_txn.request_hash != req_hash:
                    db.rollback()
                    raise AppError(
                        422,
                        "IDEMPOTENCY_KEY_REUSED",
                        "Idempotency-Key đã được dùng cho một yêu cầu đặt chỗ khác.",
                    )
                return serialize_booking(db, existing_in_txn, include_payment_url=True), True

        if active_holds_locked >= max_holds:
            db.rollback()
            raise AppError(
                429,
                "RATE_LIMITED",
                f"Bạn đang có {active_holds_locked} đơn chờ thanh toán chưa hoàn tất (tối đa {max_holds}).",
                details={"reason": "pending_holds", "limit": max_holds},
            )

        recheck_row = (
            db.query(Tour, TourSession, Provider, User)
            .outerjoin(
                TourSession,
                (TourSession.id == slot_id_val) & (TourSession.tour_id == Tour.id),
            )
            .outerjoin(Provider, Provider.id == Tour.provider_id)
            .outerjoin(User, User.id == Provider.user_id)
            .filter(Tour.id == tour_id_val)
            .first()
        )
        t_chk, s_chk, p_chk, po_chk = recheck_row if recheck_row else (None, None, None, None)
        if (
            not t_chk
            or t_chk.status != "published"
            or not t_chk.is_active
            or not p_chk
            or p_chk.verification_status != "approved"
            or not p_chk.is_active
            or not po_chk
            or po_chk.status != "active"
            or po_chk.deleted_at is not None
        ):
            db.rollback()
            raise AppError(409, "BAD_STATE", "Trải nghiệm hoặc làng nghề vừa tạm ngưng hoạt động.")
        if (
            not s_chk
            or s_chk.is_locked
            or s_chk.status != "open"
            or ensure_utc(s_chk.start_at) <= now_commit
        ):
            db.rollback()
            raise AppError(409, "SLOT_UNAVAILABLE", "Suất trải nghiệm đã đóng, đã bắt đầu hoặc tạm khóa.")

        reserve_seats(db, slot_id_val, body.guests)
        booking_code = _generate_unique_booking_code(db)

        craft_status = "none"
        if any(
            kw in str(a.get("name", "")).lower()
            for a in selected_addons
            for kw in ("nung", "gửi", "sơn")
        ):
            craft_status = "crafting"

        clean_companions = [
            {"name": c.name.strip(), "phone": normalize_phone(c.phone)}
            for c in body.companions
            if len(c.name.strip()) >= 2 or len(c.phone.strip()) >= 9
        ]

        booking = Booking(
            code=booking_code,
            user_id=user_id,
            session_id=slot_id_val,
            tour_id=tour_id_val,
            provider_id=provider_id_val,
            slot_date=slot_date_val,
            slot_start_time=slot_start_time_val,
            slot_start_at=slot_start_at_val,
            slot_end_at=slot_end_at_val,
            visitor_name=clean_name,
            visitor_cccd=clean_cccd,
            visitor_phone=clean_phone,
            visitor_email=clean_email,
            status="pending",
            guest_count=body.guests,
            total_price=total_price,
            discount_amount=total_discount,
            voucher_code=valid_voucher,
            selected_addons=selected_addons,
            companions=clean_companions,
            idempotency_key=idempotency_key,
            request_hash=req_hash,
            hold_expires_at=hold_expires_at,
            craft_status=craft_status,
            special_requests=body.special_requests,
            created_at=now,
        )
        db.add(booking)
        db.flush()

        payment = Payment(
            booking_id=booking.id,
            gateway=adapter.gateway_name,
            order_ref=order_ref,
            amount=total_price,
            currency="VND",
            status="pending",
            payment_url=pay_res.payment_url,
            created_at=now,
        )
        db.add(payment)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            existing_after = (
                db.query(Booking)
                .filter(Booking.user_id == user_id, Booking.idempotency_key == idempotency_key)
                .first()
            )
            if existing_after:
                if existing_after.request_hash != req_hash:
                    raise AppError(
                        422,
                        "IDEMPOTENCY_KEY_REUSED",
                        "Idempotency-Key đã được dùng cho một yêu cầu đặt chỗ khác.",
                    ) from exc
                return serialize_booking(db, existing_after, include_payment_url=True), True
            if valid_voucher:  # lost the race on the single-use voucher index
                raise AppError(409, "VOUCHER_ALREADY_USED", f"Mã {valid_voucher} chỉ được dùng 1 lần cho mỗi tài khoản.") from exc
            raise
    finally:
        user_lock.release()
    return (
        _build_booking_dict(
            booking,
            payments=[payment],
            refunds=[],
            review_id=None,
            session=None,
            tour_title=tour_title_val,
            tour_status=tour_status_val,
            provider_name=provider_name_val,
            now=now,
            effective_refund_percent=0,
            include_checkin_token=False,
            checkin_grace_minutes=60,
            include_payment_url=True,
            mask_provider_pii=False,
        ),
        False,
    )


def confirm_booking_in_txn(
    db: Session,
    *,
    booking: Booking,
    payment: Payment | None,
    transaction_code: str,
    gateway_response: dict[str, Any] | None = None,
) -> None:
    """Confirm a pending booking within its active hold and issue checkin_jti."""
    assert_booking_transition(booking.status, "confirmed")
    now = utc_now()
    jti = str(uuid.uuid4())
    claim = db.execute(
        update(Booking)
        .where(Booking.id == booking.id, Booking.status == "pending")
        .values(
            status="confirmed",
            paid_at=now,
            checkin_jti=jti,
            checkin_jti_used=False,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise AppError(409, "BAD_STATE", "Đơn không còn ở trạng thái chờ thanh toán.")
    db.refresh(booking)

    if payment:
        payment.status = "paid"
        payment.transaction_code = transaction_code
        payment.paid_at = now
        payment.gateway_response = gateway_response

    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    enqueue_event(
        db,
        topic="booking.confirmed",
        payload={
            "booking_id": booking.id,
            "booking_code": booking.code,
            "user_id": booking.user_id,
            "provider_id": booking.provider_id,
            "session_start_at": to_utc_iso(session.start_at) if session else None,
        },
    )


def cancel_booking_by_user(
    db: Session, *, booking_id: str, user_id: str
) -> dict[str, Any]:
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != user_id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền hủy đơn của người khác.")
    if booking.status not in ("pending", "confirmed"):
        raise AppError(409, "BAD_STATE", f"Không thể hủy đơn ở trạng thái '{booking.status}'.")

    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    now = utc_now()
    if booking.status == "pending" and ensure_utc(booking.hold_expires_at) <= now:
        from src.scheduler.jobs import expire_booking_if_past_hold

        if expire_booking_if_past_hold(db, booking):
            relay_pending_events(db)
            db.commit()
        raise AppError(409, "BAD_STATE", "Đơn giữ chỗ đã hết hạn tự động.")
    eff_start = _eff_booking_start(booking, session)
    if booking.status == "confirmed" and eff_start is not None and eff_start <= now:
        raise AppError(409, "BAD_STATE", "Suất trải nghiệm đã bắt đầu nên không thể hủy đơn.")

    refund_percent = 0
    refund_amount = 0
    waived_by_tour = False
    if booking.status == "confirmed":
        refund_percent, waived_by_tour = _compute_effective_cancel_refund_percent(
            db, booking, session, tour, now
        )
        refund_amount = round(booking.total_price * refund_percent / 100)

    old_status = booking.status
    old_booking_slot_start_at = booking.slot_start_at
    assert_booking_transition(old_status, "cancelled")
    claim = db.execute(
        update(Booking)
        .where(Booking.id == booking.id, Booking.status == old_status)
        .values(
            status="cancelled",
            cancelled_reason="customer",
            cancelled_by=user_id,
            cancelled_at=now,
            refund_amount=refund_amount,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise AppError(409, "BAD_STATE", "Trạng thái đơn đã thay đổi, vui lòng tải lại.")
    db.refresh(booking)

    if _booking_on_live_session_cycle(old_booking_slot_start_at, session):
        release_seats(db, booking.session_id, booking.guest_count)

    if old_status == "pending":
        pending_pay = (
            db.query(Payment)
            .filter(Payment.booking_id == booking.id, Payment.status == "pending")
            .first()
        )
        if pending_pay:
            pending_pay.status = "failed"
    elif refund_amount > 0:
        create_cancellation_refunds_for_booking(
            db,
            booking=booking,
            target_refund_amount=refund_amount,
            reason="provider_cancel" if waived_by_tour else "customer",
            requested_by=None if waived_by_tour else user_id,
            notes=(
                "Hoàn 100% do tour đang tạm đình chỉ hoặc ngưng hoạt động."
                if waived_by_tour
                else f"Khách hủy đơn trước giờ học ({refund_percent}% theo chính sách hoàn tiền)."
            ),
        )

    enqueue_event(
        db,
        topic="booking.cancelled",
        payload={"booking_id": booking.id, "booking_code": booking.code, "user_id": booking.user_id},
    )
    relay_pending_events(db)
    db.commit()
    db.refresh(booking)

    if refund_amount > 0:
        msg = f"Đã hủy đơn {booking.code} và tạo yêu cầu hoàn {refund_amount:,} đ ({refund_percent}%)."
    elif old_status == "confirmed":
        msg = f"Đã hủy đơn {booking.code}. Theo chính sách hủy, đơn này không được hoàn tiền (0%); đã trả lại {booking.guest_count} chỗ trống."
    else:
        msg = f"Đã hủy đơn chờ thanh toán {booking.code} và trả lại {booking.guest_count} chỗ trống."
    return {
        "ok": True,
        "message": msg,
        "refund_percent": refund_percent,
        "refund_amount": refund_amount,
        "booking": serialize_booking(db, booking),
    }


def reschedule_booking_by_user(
    db: Session, *, booking_id: str, user_id: str, new_slot_id: str
) -> dict[str, Any]:
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != user_id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền đổi lịch đơn của người khác.")
    if booking.status not in ("pending", "confirmed"):
        raise AppError(409, "BAD_STATE", "Chỉ đơn chưa check-in mới có thể đổi lịch.")

    old_slot = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    new_slot = db.query(TourSession).filter(TourSession.id == new_slot_id).first()
    if not new_slot or new_slot.tour_id != booking.tour_id:
        raise AppError(422, "VALIDATION_ERROR", "Suất mới không hợp lệ cho tour này.")
    if new_slot.id == booking.session_id:
        raise AppError(422, "VALIDATION_ERROR", "Bạn đang ở khung giờ này rồi.")

    now = utc_now()
    if booking.status == "pending" and ensure_utc(booking.hold_expires_at) <= now:
        raise AppError(409, "BAD_STATE", "Đơn đã hết hạn giữ chỗ nên không thể đổi lịch.")
    eff_old_start = _eff_booking_start(booking, old_slot)
    if eff_old_start is not None and eff_old_start <= now:
        raise AppError(409, "BAD_STATE", "Suất hiện tại đã bắt đầu nên không thể đổi lịch.")
    if ensure_utc(new_slot.start_at) <= now:
        raise AppError(409, "SLOT_UNAVAILABLE", "Suất mới đã bắt đầu hoặc đã qua.")
    new_tour = db.query(Tour).filter(Tour.id == new_slot.tour_id).first()
    if not new_tour or not tour_honors_holds(db, new_tour):
        raise AppError(409, "BAD_STATE", "Trải nghiệm hiện không mở đặt chỗ.")
    provider = db.query(Provider).filter(Provider.id == new_tour.provider_id).first()
    prov_owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not prov_owner
        or prov_owner.status != "active"
        or prov_owner.deleted_at is not None
    ):
        raise AppError(409, "BAD_STATE", "Làng nghề hiện không còn hoạt động.")
    hours_until = (
        (eff_old_start - now).total_seconds() / 3600.0
        if eff_old_start is not None
        else 48.0
    )
    if booking.reschedule_count >= MAX_RESCHEDULES_PER_BOOKING:
        raise AppError(
            409,
            "BAD_STATE",
            f"Mỗi đơn chỉ được đổi lịch tối đa {MAX_RESCHEDULES_PER_BOOKING} lần.",
        )
    if hours_until < 24 and booking.reschedule_count >= 1:
        raise AppError(
            409,
            "BAD_STATE",
            "Dưới 24 giờ trước suất học và bạn đã sử dụng lượt hỗ trợ đổi lịch.",
        )

    old_slot_id = booking.session_id
    old_booking_slot_start_at = booking.slot_start_at
    old_status = booking.status
    old_reschedule_count = booking.reschedule_count
    old_refund_pct = (
        get_refund_percent_for_hours(db, hours_until)
        if old_status == "confirmed"
        else None
    )

    # Atomic reserve on new slot first; raises 409 SLOT_UNAVAILABLE if full/locked
    reserve_seats(db, new_slot.id, booking.guest_count)
    update_vals: dict[str, Any] = {
        "session_id": new_slot.id,
        "slot_date": new_slot.date,
        "slot_start_time": new_slot.start_time,
        "slot_start_at": new_slot.start_at,
        "slot_end_at": new_slot.end_at,
        "reschedule_count": old_reschedule_count + 1,
        "updated_at": now,
    }
    if old_status == "confirmed":
        # Rotate checkin_jti so any QR issued for the old slot is immediately invalidated.
        update_vals["checkin_jti"] = str(uuid.uuid4())
        update_vals["checkin_jti_used"] = False
    claim = db.execute(
        update(Booking)
        .where(
            Booking.id == booking.id,
            Booking.status == old_status,
            Booking.session_id == old_slot_id,
            Booking.reschedule_count == old_reschedule_count,
        )
        .values(**update_vals)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        db.rollback()
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất vừa thay đổi trạng thái, vui lòng tải lại và thử lại.",
        )
    if _booking_on_live_session_cycle(old_booking_slot_start_at, old_slot):
        release_seats(db, old_slot_id, booking.guest_count)
    if old_status == "confirmed":
        sync_booking_reminder(
            db,
            booking_id=booking.id,
            user_id=booking.user_id,
            booking_code=booking.code,
            new_start_at=new_slot.start_at,
        )
    write_audit_log(
        db,
        actor_id=user_id,
        action="BOOKING_RESCHEDULE",
        entity_type="booking",
        entity_id=booking.id,
        old_value={
            "session_id": old_slot_id,
            "max_refund_percent": old_refund_pct,
        },
        new_value={
            "session_id": new_slot.id,
            "reschedule_count": old_reschedule_count + 1,
        },
    )
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Đã đổi lịch đơn {booking.code} sang {new_slot.start_time} · {new_slot.date}.",
        "booking": serialize_booking(db, booking, include_checkin_token=True, include_payment_url=True),
    }


def list_booking_reschedule_slots(
    db: Session, *, booking_id: str, user_id: str
) -> list[dict[str, Any]]:
    """Return open future slots eligible for rescheduling an existing booking, even when tour is hidden."""
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != user_id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền xem lịch đổi cho đơn của người khác.")
    if booking.status not in ("pending", "confirmed"):
        return []
    now = utc_now()
    if booking.status == "pending" and ensure_utc(booking.hold_expires_at) <= now:
        return []
    if booking.reschedule_count >= MAX_RESCHEDULES_PER_BOOKING:
        return []

    old_slot = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    eff_old_start = _eff_booking_start(booking, old_slot)
    if eff_old_start is not None and eff_old_start <= now:
        return []
    hours_until = (
        (eff_old_start - now).total_seconds() / 3600.0
        if eff_old_start is not None
        else 48.0
    )
    if booking.status == "confirmed" and hours_until < 24 and booking.reschedule_count >= 1:
        return []

    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    if not tour or not tour_honors_holds(db, tour):
        return []
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()
    prov_owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not prov_owner
        or prov_owner.status != "active"
        or prov_owner.deleted_at is not None
    ):
        return []

    slots = (
        db.query(TourSession)
        .filter(
            TourSession.tour_id == tour.id,
            TourSession.id != booking.session_id,
            TourSession.status == "open",
            TourSession.is_locked.is_(False),
            TourSession.start_at > now,
            (TourSession.capacity - TourSession.booked_count) >= booking.guest_count,
        )
        .order_by(TourSession.date.asc(), TourSession.start_time.asc())
        .all()
    )
    return [serialize_session(s) for s in slots]


def retry_booking_payment(
    db: Session, *, booking_id: str, user_id: str
) -> tuple[dict[str, Any], bool]:
    """Create a fresh Payment attempt for a pending booking whose previous attempt failed."""
    from src.scheduler.jobs import expire_booking_if_past_hold

    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != user_id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền thanh toán đơn của người khác.")

    if expire_booking_if_past_hold(db, booking):
        relay_pending_events(db)
        db.commit()
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã quá hạn giữ chỗ và đã bị khóa thanh toán. Vui lòng chọn lại trải nghiệm và đặt mới.",
        )

    now = utc_now()
    if booking.status == "expired" or (
        booking.status == "pending" and ensure_utc(booking.hold_expires_at) <= now
    ):
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã hết hạn giữ chỗ và đã bị khóa thanh toán. Vui lòng chọn lại trải nghiệm và đặt mới.",
        )
    if booking.status != "pending":
        raise AppError(
            409,
            "BAD_STATE",
            f"Chỉ có thể thanh toán lại cho đơn đang chờ thanh toán (trạng thái hiện tại: {booking.status}).",
        )

    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    if not tour or not tour_honors_holds(db, tour):
        raise AppError(409, "BAD_STATE", "Trải nghiệm không còn hoạt động để thanh toán.")

    provider = db.query(Provider).filter(Provider.id == booking.provider_id).first()
    prov_owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not prov_owner
        or prov_owner.status != "active"
        or prov_owner.deleted_at is not None
    ):
        raise AppError(409, "BAD_STATE", "Làng nghề đã ngừng hoạt động nên không thể thanh toán.")

    slot = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    eff_slot_start = _eff_booking_start(booking, slot)
    if not slot or slot.status == "cancelled" or (eff_slot_start is not None and eff_slot_start <= now):
        raise AppError(409, "SLOT_UNAVAILABLE", "Suất trải nghiệm đã bắt đầu hoặc đã bị hủy.")

    payments = (
        db.query(Payment)
        .filter(Payment.booking_id == booking.id)
        .order_by(Payment.created_at.desc())
        .all()
    )
    if any(p.status in ("paid", "refunded", "partially_refunded") for p in payments):
        raise AppError(409, "BAD_STATE", "Đơn đặt suất này đã được thanh toán.")
    if any(p.status == "pending" for p in payments):
        return serialize_booking(db, booking, include_payment_url=True), False
    if len(payments) >= MAX_PAYMENT_ATTEMPTS_PER_BOOKING:
        raise AppError(
            429,
            "RATE_LIMITED",
            f"Bạn đã thử thanh toán lại quá {MAX_PAYMENT_ATTEMPTS_PER_BOOKING} lần cho đơn này.",
        )

    order_ref = f"ORD-{uuid.uuid4().hex[:16].upper()}"
    booking_id_val = booking.id
    booking_total_price = booking.total_price
    booking_currency = booking.currency or "VND"
    booking_hold_expires = ensure_utc(booking.hold_expires_at)
    # Release read transaction before external payment gateway I/O
    db.rollback()

    adapter = get_payment_adapter()
    try:
        pay_res = adapter.create_payment(
            order_ref=order_ref,
            amount=booking_total_price,
            currency=booking_currency,
            return_url="/bookings/return",
            expires_at=booking_hold_expires,
        )
    except AppError:
        raise
    except Exception as exc:
        raise AppError(502, "PAYMENT_FAILED", "Không thể khởi tạo giao dịch thanh toán lại.") from exc

    # Re-validate booking & existing attempts (locking booking row on Postgres to serialize retries).
    bk_q = db.query(Booking).filter(Booking.id == booking_id_val)
    if db.get_bind().dialect.name == "postgresql":
        bk_q = bk_q.with_for_update()
    locked_booking = bk_q.first()
    now_after = utc_now()
    if (
        not locked_booking
        or locked_booking.status != "pending"
        or ensure_utc(locked_booking.hold_expires_at) <= now_after
    ):
        raise AppError(409, "BAD_STATE", "Đơn đặt suất không còn ở trạng thái chờ thanh toán.")

    current_payments = (
        db.query(Payment)
        .filter(Payment.booking_id == locked_booking.id)
        .order_by(Payment.created_at.desc())
        .all()
    )
    if any(p.status in ("paid", "refunded", "partially_refunded") for p in current_payments):
        raise AppError(409, "BAD_STATE", "Đơn đặt suất này đã được thanh toán.")
    if any(p.status == "pending" for p in current_payments):
        return serialize_booking(db, locked_booking, include_payment_url=True), False

    pay_created_at = now_after
    if current_payments:
        latest_ts = ensure_utc(current_payments[0].created_at)
        if pay_created_at <= latest_ts:
            pay_created_at = latest_ts + timedelta(milliseconds=1)

    new_payment = Payment(
        booking_id=locked_booking.id,
        gateway=adapter.gateway_name,
        order_ref=order_ref,
        amount=locked_booking.total_price,
        currency=locked_booking.currency or "VND",
        status="pending",
        payment_url=pay_res.payment_url,
        created_at=pay_created_at,
    )
    db.add(new_payment)
    db.commit()
    db.refresh(locked_booking)
    return serialize_booking(db, locked_booking, include_payment_url=True), True


