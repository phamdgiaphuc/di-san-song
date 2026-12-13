import hashlib
import json
import re
import secrets
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.auth.service import is_plausible_cccd, normalize_cccd, normalize_phone
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.passport.models import Review
from src.passport.service import validate_voucher_for_user
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment, PaymentWebhookEvent, Refund
from src.payment.service import get_refund_percent_for_hours
from src.security.checkin_qr import sign_checkin_token, verify_checkin_token
from src.tour.models import Provider, Tour, TourSession
from src.tour.service import release_seats, reserve_seats

from .models import Booking
from .state_machine import assert_booking_transition, derive_payment_status

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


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


def serialize_booking(
    db: Session,
    b: Booking,
    *,
    include_checkin_token: bool = False,
    include_payment_url: bool = False,
) -> dict[str, Any]:
    payments = db.query(Payment).filter(Payment.booking_id == b.id).order_by(Payment.created_at.desc()).all()
    refunds = db.query(Refund).filter(Refund.booking_id == b.id).order_by(Refund.created_at.desc()).all()
    review = db.query(Review).filter(Review.booking_id == b.id).first()
    session = db.query(TourSession).filter(TourSession.id == b.session_id).first()

    payment_status = derive_payment_status(payments, refunds)
    latest_payment = payments[0] if payments else None
    now = utc_now()

    checkin_token: str | None = None
    if include_checkin_token and b.status == "confirmed" and b.checkin_jti and session:
        grace = int(get_config_value(db, "checkin_grace_minutes", 60))
        checkin_token = sign_checkin_token(
            booking_id=b.id,
            booking_code=b.code,
            session_id=b.session_id,
            checkin_jti=b.checkin_jti,
            session_end_at=session.end_at,
            grace_minutes=grace,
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

    return {
        "id": b.id,
        "code": b.code,
        "tour_id": b.tour_id,
        "slot_id": b.session_id,
        "session_id": b.session_id,
        "provider_id": b.provider_id,
        "visitor_id": b.user_id,
        "visitor_name": b.visitor_name,
        "visitor_cccd": b.visitor_cccd,
        "visitor_phone": b.visitor_phone,
        "visitor_email": b.visitor_email,
        "guests": b.guest_count,
        "total_amount": b.total_price,
        "discount_amount": b.discount_amount,
        "voucher_code": b.voucher_code,
        "selected_addons": b.selected_addons or [],
        "companions": b.companions or [],
        "status": b.status,
        "payment_status": payment_status,
        "order_ref": latest_payment.order_ref if latest_payment else None,
        "payment_url": payment_url,
        "checkin_token": checkin_token,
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
        "review_id": review.id if review else None,
        "created_at": to_utc_iso(b.created_at),
    }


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
    req_hash = _compute_request_hash(body.model_dump())

    # 1. Idempotency check
    existing = (
        db.query(Booking)
        .filter(Booking.user_id == user_id, Booking.idempotency_key == idempotency_key)
        .first()
    )
    if existing:
        if existing.request_hash != req_hash:
            raise AppError(
                422,
                "IDEMPOTENCY_KEY_REUSED",
                "Idempotency-Key đã được dùng cho một yêu cầu đặt chỗ khác.",
            )
        return serialize_booking(db, existing, include_payment_url=True), True

    # 2. Validate inputs
    clean_cccd = normalize_cccd(body.visitor_cccd) or ""
    if not is_plausible_cccd(clean_cccd):
        raise AppError(422, "VALIDATION_ERROR", "Số CCCD không hợp lệ (cần 12 chữ số đúng cấu trúc).")
    clean_phone = normalize_phone(body.visitor_phone)
    if not re.match(r"^0\d{9,10}$", clean_phone):
        raise AppError(422, "VALIDATION_ERROR", "Số điện thoại cần gồm 10–11 chữ số.")

    # 3. Abuse limit D27: count active pending holds
    now = utc_now()
    max_holds = int(get_config_value(db, "booking_max_pending_holds_per_user", 3))
    active_holds = (
        db.query(Booking)
        .filter(
            Booking.user_id == user_id,
            Booking.status == "pending",
            Booking.hold_expires_at > now,
        )
        .count()
    )
    if active_holds >= max_holds:
        raise AppError(
            429,
            "RATE_LIMITED",
            f"Bạn đang có {active_holds} đơn chờ thanh toán chưa hoàn tất (tối đa {max_holds}).",
            details={"reason": "pending_holds", "limit": max_holds},
        )

    # 4. Load tour, provider, slot and pre-check availability
    tour = db.query(Tour).filter(Tour.id == body.tour_id).first()
    slot = db.query(TourSession).filter(TourSession.id == body.slot_id).first()
    if not tour or not slot or slot.tour_id != tour.id:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm hoặc suất học.")
    if tour.status != "published" or not tour.is_active:
        raise AppError(409, "BAD_STATE", "Trải nghiệm hiện không mở đặt chỗ.")

    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()
    if not provider or provider.verification_status != "approved":
        raise AppError(409, "BAD_STATE", "Làng nghề chưa được duyệt hoạt động.")

    if slot.is_locked or slot.status != "open":
        raise AppError(409, "SLOT_UNAVAILABLE", "Suất trải nghiệm đã đóng hoặc tạm khóa.")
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
        pct = min(50, tour.group_discount_percent)
        group_discount = round(base_subtotal * pct / 100)

    valid_voucher, voucher_pct = validate_voucher_for_user(db, user_id, body.voucher_code)
    after_group = max(0, base_subtotal - group_discount)
    voucher_discount = round(after_group * voucher_pct / 100) if voucher_pct > 0 else 0
    total_discount = group_discount + voucher_discount

    addon_map = {a["id"]: a for a in (tour.addons or []) if "id" in a}
    selected_addons = [addon_map[aid] for aid in body.selected_addon_ids if aid in addon_map]
    addons_total = sum(max(0, int(a.get("price", 0))) for a in selected_addons)

    total_price = max(1000, base_subtotal - total_discount + addons_total)

    hold_minutes = int(get_config_value(db, "booking_hold_minutes", 15))
    hold_expires_at = now + timedelta(minutes=hold_minutes)
    order_ref = "ORD-" + hashlib.sha256(f"{user_id}:{idempotency_key}".encode("utf-8")).hexdigest()[:16].upper()

    # 6. Architecture §9.1: Call payment adapter BEFORE seat transaction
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

    # 7. Atomic seat reservation + booking + payment in ONE transaction
    reserve_seats(db, slot.id, body.guests)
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
        session_id=slot.id,
        tour_id=tour.id,
        provider_id=tour.provider_id,
        visitor_name=body.visitor_name.strip(),
        visitor_cccd=clean_cccd,
        visitor_phone=clean_phone,
        visitor_email=body.visitor_email.strip() if body.visitor_email else None,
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
        if valid_voucher:  # lost the race on the single-use voucher index
            raise AppError(409, "VOUCHER_ALREADY_USED", f"Mã {valid_voucher} chỉ được dùng 1 lần cho mỗi tài khoản.") from exc
        raise
    db.refresh(booking)
    return serialize_booking(db, booking, include_payment_url=True), False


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
    booking.status = "confirmed"
    booking.paid_at = now
    booking.checkin_jti = str(uuid.uuid4())
    booking.checkin_jti_used = False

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


def handle_payment_webhook(
    db: Session,
    *,
    signature: str | None,
    raw_body: bytes,
    simulate_late: bool = False,
) -> dict[str, Any]:
    """Verify signature BEFORE any state change (Constitution I). Handle late payments & dedupe."""
    adapter = get_payment_adapter()
    verified = adapter.verify_webhook(signature, raw_body)
    if verified is None:
        # Store rejected webhook audit record for forensics
        try:
            raw_json = json.loads(raw_body.decode("utf-8"))
        except Exception:
            raw_json = {"raw": raw_body.decode("utf-8", errors="replace")}
        # Forensic record only. It must NOT reuse the claimed (transaction_code, event_type): that key
        # is the dedupe key of the genuine webhook, and the claimed values are attacker-controlled
        # (and may exceed the column widths).
        db.add(
            PaymentWebhookEvent(
                gateway=adapter.gateway_name,
                transaction_code=f"REJECTED-{uuid.uuid4().hex}",
                event_type="payment.rejected",
                signature_valid=False,
                payload=raw_json,
                outcome="rejected",
            )
        )
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "Chữ ký webhook thanh toán không hợp lệ.")

    # Dedupe webhook event
    existing_ev = (
        db.query(PaymentWebhookEvent)
        .filter(
            PaymentWebhookEvent.gateway == adapter.gateway_name,
            PaymentWebhookEvent.transaction_code == verified.transaction_code,
            PaymentWebhookEvent.event_type == verified.event_type,
        )
        .first()
    )
    if existing_ev:
        return {"ok": True, "outcome": "duplicate", "booking_id": None}

    wh_event = PaymentWebhookEvent(
        gateway=adapter.gateway_name,
        transaction_code=verified.transaction_code,
        event_type=verified.event_type,
        signature_valid=True,
        payload=verified.raw_data,
        received_at=utc_now(),
    )
    db.add(wh_event)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return {"ok": True, "outcome": "duplicate", "booking_id": None}

    payment = db.query(Payment).filter(Payment.order_ref == verified.order_ref).first()
    if not payment:
        wh_event.outcome = "rejected"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "rejected", "booking_id": None}

    booking = db.query(Booking).filter(Booking.id == payment.booking_id).first()
    if not booking:
        wh_event.outcome = "rejected"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "rejected", "booking_id": None}

    if verified.status == "FAILED":
        payment.status = "failed"
        payment.transaction_code = verified.transaction_code
        payment.gateway_response = verified.raw_data
        wh_event.outcome = "failed"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "failed", "booking_id": booking.id}

    if verified.amount != payment.amount:
        wh_event.outcome = "rejected"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "rejected", "booking_id": booking.id}

    now = utc_now()
    if booking.status in ("confirmed", "checked_in", "completed"):
        wh_event.outcome = "duplicate"
        wh_event.processed_at = now
        db.commit()
        return {"ok": True, "outcome": "duplicate", "booking_id": booking.id}

    hold_valid = ensure_utc(booking.hold_expires_at) >= now and not simulate_late

    if booking.status == "pending" and hold_valid:
        confirm_booking_in_txn(
            db,
            booking=booking,
            payment=payment,
            transaction_code=verified.transaction_code,
            gateway_response=verified.raw_data,
        )
        wh_event.outcome = "confirmed"
        wh_event.processed_at = now
        relay_pending_events(db)
        db.commit()
        return {"ok": True, "outcome": "confirmed", "booking_id": booking.id}

    # Late payment: hold expired (or already expired/cancelled while payment in flight)
    if booking.status == "pending":
        booking.status = "expired"
        release_seats(db, booking.session_id, booking.guest_count)
        enqueue_event(
            db,
            topic="booking.expired",
            payload={"booking_id": booking.id, "booking_code": booking.code, "user_id": booking.user_id},
        )

    payment.status = "paid"
    payment.transaction_code = verified.transaction_code
    payment.paid_at = now
    payment.gateway_response = verified.raw_data

    # Create late_payment refund in pending state (Super Admin approves per D22)
    existing_refund = (
        db.query(Refund)
        .filter(
            Refund.booking_id == booking.id,
            Refund.reason == "late_payment",
            Refund.status != "rejected",
        )
        .first()
    )
    if not existing_refund:
        db.add(
            Refund(
                booking_id=booking.id,
                payment_id=payment.id,
                amount=verified.amount,
                reason="late_payment",
                status="pending",
                notes="Thanh toán đến sau khi hết thời gian giữ chỗ 15 phút.",
            )
        )
    wh_event.outcome = "late_payment"
    wh_event.processed_at = now
    relay_pending_events(db)
    db.commit()
    return {"ok": True, "outcome": "late_payment", "booking_id": booking.id}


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
    now = utc_now()
    if booking.status == "confirmed" and session and ensure_utc(session.start_at) <= now:
        raise AppError(409, "BAD_STATE", "Suất trải nghiệm đã bắt đầu nên không thể hủy đơn.")

    refund_percent = 0
    refund_amount = 0
    if booking.status == "confirmed":
        hours_until = (
            (ensure_utc(session.start_at) - now).total_seconds() / 3600.0
            if session
            else 48.0
        )
        refund_percent = get_refund_percent_for_hours(db, hours_until)
        refund_amount = round(booking.total_price * refund_percent / 100)

    old_status = booking.status
    assert_booking_transition(old_status, "cancelled")
    booking.status = "cancelled"
    booking.cancelled_reason = "customer"
    booking.cancelled_by = user_id
    booking.cancelled_at = now
    booking.refund_amount = refund_amount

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
        paid_pay = (
            db.query(Payment)
            .filter(Payment.booking_id == booking.id, Payment.status == "paid")
            .first()
        )
        db.add(
            Refund(
                booking_id=booking.id,
                payment_id=paid_pay.id if paid_pay else None,
                amount=refund_amount,
                reason="customer",
                status="pending",
                requested_by=user_id,
                notes=f"Khách hủy đơn trước giờ học ({refund_percent}% theo chính sách hoàn tiền).",
            )
        )

    enqueue_event(
        db,
        topic="booking.cancelled",
        payload={"booking_id": booking.id, "booking_code": booking.code, "user_id": booking.user_id},
    )
    relay_pending_events(db)
    db.commit()
    db.refresh(booking)

    msg = (
        f"Đã hủy đơn {booking.code} và tạo yêu cầu hoàn {refund_amount:,} đ ({refund_percent}%)."
        if refund_amount > 0
        else f"Đã hủy đơn {booking.code} và trả lại {booking.guest_count} chỗ trống."
    )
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
    if old_slot and ensure_utc(old_slot.start_at) <= now:
        raise AppError(409, "BAD_STATE", "Suất hiện tại đã bắt đầu nên không thể đổi lịch.")
    if ensure_utc(new_slot.start_at) <= now:
        raise AppError(409, "SLOT_UNAVAILABLE", "Suất mới đã bắt đầu hoặc đã qua.")
    new_tour = db.query(Tour).filter(Tour.id == new_slot.tour_id).first()
    if not new_tour or new_tour.status != "published" or not new_tour.is_active:
        raise AppError(409, "BAD_STATE", "Trải nghiệm hiện không mở đặt chỗ.")
    hours_until = (
        (ensure_utc(old_slot.start_at) - now).total_seconds() / 3600.0
        if old_slot
        else 48.0
    )
    if hours_until < 24 and booking.reschedule_count >= 1:
        raise AppError(
            409,
            "BAD_STATE",
            "Dưới 24 giờ trước suất học và bạn đã sử dụng lượt hỗ trợ đổi lịch.",
        )

    # Atomic reserve on new slot first; raises 409 SLOT_UNAVAILABLE if full/locked
    reserve_seats(db, new_slot.id, booking.guest_count)
    release_seats(db, booking.session_id, booking.guest_count)
    booking.session_id = new_slot.id
    booking.reschedule_count += 1
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Đã đổi lịch đơn {booking.code} sang {new_slot.start_time} · {new_slot.date}.",
        "booking": serialize_booking(db, booking, include_checkin_token=True, include_payment_url=True),
    }


def provider_checkin_booking(
    db: Session, *, provider: Provider, token: str | None, code: str | None
) -> dict[str, Any]:
    """Fix Bug #2: Strictly requires Provider ownership + valid ES256 token or booking code + single-use jti."""
    booking: Booking | None = None
    if token and token.strip():
        payload = verify_checkin_token(token.strip())
        booking_id = payload["sub"]
        jti = payload["jti"]
        booking = db.query(Booking).filter(Booking.id == booking_id).first()
        if not booking:
            raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất từ mã QR.")
        if booking.provider_id != provider.id:
            raise AppError(403, "NOT_OWNER", "Đơn đặt suất này thuộc một làng nghề khác.")
        if booking.checkin_jti != jti or booking.checkin_jti_used:
            raise AppError(409, "TOKEN_REUSED", "Mã QR này đã được sử dụng để check-in trước đó.")
    elif code and code.strip():
        clean = code.strip().upper()
        booking = (
            db.query(Booking)
            .filter((Booking.code == clean) | (Booking.id == code.strip()))
            .first()
        )
        if not booking:
            raise AppError(404, "NOT_FOUND", "Không tìm thấy mã đặt suất.")
        if booking.provider_id != provider.id:
            raise AppError(403, "NOT_OWNER", "Đơn đặt suất này thuộc một làng nghề khác.")
    else:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng cung cấp mã QR hoặc mã đơn đặt suất.")

    if booking.status in ("checked_in", "completed") or booking.checkin_jti_used:
        raise AppError(409, "TOKEN_REUSED", f"Đơn {booking.code} đã được check-in trước đó.")
    if booking.status != "confirmed":
        raise AppError(
            409,
            "BAD_STATE",
            f"Chỉ có thể check-in đơn đã xác nhận thanh toán (trạng thái hiện tại: {booking.status}).",
        )

    assert_booking_transition(booking.status, "checked_in")
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    if session:
        grace = timedelta(minutes=int(get_config_value(db, "checkin_grace_minutes", 60)))
        if not (ensure_utc(session.start_at) - grace <= now <= ensure_utc(session.end_at) + grace):
            raise AppError(
                409,
                "CHECKIN_WINDOW",
                "Chỉ check-in được trong khoảng từ trước giờ bắt đầu đến sau giờ kết thúc suất (có thời gian ân hạn).",
            )
    booking.status = "checked_in"
    booking.checked_in_at = now
    booking.checkin_jti_used = True
    if booking.craft_status == "none":
        booking.craft_status = "crafting"
        booking.craft_updated_at = now
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Check-in thành công cho khách {booking.visitor_name} ({booking.guest_count} khách · {booking.code}).",
        "booking": serialize_booking(db, booking),
    }


def provider_complete_booking(
    db: Session, *, provider: Provider, booking_id_or_code: str, artisan_notes: str | None = None
) -> dict[str, Any]:
    """Fix Bug #2: Strictly requires Provider ownership and checked_in -> completed transition."""
    clean = booking_id_or_code.strip()
    booking = (
        db.query(Booking)
        .filter((Booking.id == clean) | (Booking.code == clean.upper()))
        .first()
    )
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền hoàn tất đơn của làng nghề khác.")

    assert_booking_transition(booking.status, "completed")
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    if session and now < ensure_utc(session.start_at):
        raise AppError(409, "COMPLETE_WINDOW", "Chưa thể hoàn tất khi suất trải nghiệm chưa bắt đầu.")
    booking.status = "completed"
    booking.completed_at = now
    if artisan_notes:
        booking.artisan_notes = artisan_notes.strip()

    enqueue_event(
        db,
        topic="booking.completed",
        payload={
            "booking_id": booking.id,
            "booking_code": booking.code,
            "user_id": booking.user_id,
            "provider_id": booking.provider_id,
            "tour_id": booking.tour_id,
        },
    )
    relay_pending_events(db)
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Đã hoàn tất buổi trải nghiệm & đóng dấu Hộ chiếu Di sản cho đơn {booking.code}.",
        "booking": serialize_booking(db, booking),
    }


def provider_update_craft_status(
    db: Session,
    *,
    provider: Provider,
    booking_id: str,
    craft_status: str,
    craft_note: str | None = None,
) -> dict[str, Any]:
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu đơn đặt suất này.")
    booking.craft_status = craft_status
    if craft_note is not None:
        booking.craft_note = craft_note.strip()
    booking.craft_updated_at = utc_now()
    db.commit()
    db.refresh(booking)
    return {"booking": serialize_booking(db, booking)}
