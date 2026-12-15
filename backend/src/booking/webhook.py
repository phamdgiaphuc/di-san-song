import json
import uuid
from typing import Any
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment, PaymentWebhookEvent, Refund
from src.tour.service import release_seats
from .models import Booking
from src.booking.service import confirm_booking_in_txn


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
        if payment.status != "pending":
            # Already paid/refunded: a stray or reordered FAILED event must not downgrade it.
            wh_event.outcome = "duplicate"
            wh_event.processed_at = utc_now()
            db.commit()
            return {"ok": True, "outcome": "duplicate", "booking_id": booking.id}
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
