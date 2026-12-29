import logging
from typing import Any
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from src.auth.models import User
from src.common.errors import AppError
from src.common.telemetry import get_correlation_id
from src.common.time_utils import ensure_utc, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment, PaymentWebhookEvent, Refund
from src.tour.models import Provider, Tour, TourSession
from src.tour.service import release_seats, tour_honors_holds
from .models import Booking
from src.booking.service import _eff_booking_start, confirm_booking_in_txn

logger = logging.getLogger(__name__)
security_logger = logging.getLogger("disansong.security")


def _record_duplicate_or_late_refund(
    db: Session,
    *,
    booking: Booking,
    payment: Payment,
    verified: Any,
    now: Any,
    refund_reason: str,
    refund_notes: str,
) -> None:
    """Record captured funds on a secondary/late payment and queue a deduped pending refund."""
    payment.status = "paid"
    payment.transaction_code = verified.transaction_code
    payment.paid_at = now
    payment.gateway_response = verified.raw_data
    existing_pay_refund = (
        db.query(Refund)
        .filter(Refund.payment_id == payment.id, Refund.status != "rejected")
        .first()
    )
    if not existing_pay_refund:
        prior_non_rejected = sum(
            int(r.amount or 0)
            for r in db.query(Refund)
            .filter(Refund.booking_id == booking.id, Refund.status != "rejected")
            .all()
        )
        booking.refund_amount = prior_non_rejected + verified.amount
        db.add(
            Refund(
                booking_id=booking.id,
                payment_id=payment.id,
                amount=verified.amount,
                reason=refund_reason,
                status="pending",
                notes=refund_notes,
            )
        )


def _handle_concurrent_confirm_race(
    db: Session,
    *,
    booking: Booking,
    payment: Payment,
    verified: Any,
    wh_event: PaymentWebhookEvent,
    now: Any,
) -> dict[str, Any]:
    """If another payment won the confirm race, record capture & queue refund instead of dropping as duplicate."""
    other_paid = (
        db.query(Payment.id)
        .filter(
            Payment.booking_id == booking.id,
            Payment.id != payment.id,
            Payment.status.in_(["paid", "refunded", "partially_refunded"]),
        )
        .first()
        is not None
    )
    if other_paid:
        _record_duplicate_or_late_refund(
            db,
            booking=booking,
            payment=payment,
            verified=verified,
            now=now,
            refund_reason="late_payment",
            refund_notes="Thanh toán trùng đồng thời từ giao dịch khác sau khi đơn đã được xác nhận.",
        )
        wh_event.outcome = "late_payment"
        wh_event.processed_at = now
        relay_pending_events(db)
        db.commit()
        return {"ok": True, "outcome": "late_payment", "booking_id": booking.id}
    wh_event.outcome = "duplicate"
    wh_event.processed_at = now
    db.commit()
    return {"ok": True, "outcome": "duplicate", "booking_id": booking.id}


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
        logger.warning("Rejected payment webhook: invalid signature (%d bytes)", len(raw_body))
        security_logger.warning(
            "security_event action=WEBHOOK_INVALID_SIGNATURE bytes=%d corr_id=%s",
            len(raw_body),
            get_correlation_id() or "-",
        )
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

    if verified.status not in ("PAID", "FAILED"):
        wh_event.outcome = "rejected"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "rejected", "booking_id": booking.id}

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

    expected_currency = (payment.currency or "VND").upper()
    if verified.amount != payment.amount or verified.currency.upper() != expected_currency:
        wh_event.outcome = "rejected"
        wh_event.processed_at = utc_now()
        db.commit()
        return {"ok": True, "outcome": "rejected", "booking_id": booking.id}

    now = utc_now()
    if payment.status in ("paid", "refunded", "partially_refunded"):
        wh_event.outcome = "duplicate"
        wh_event.processed_at = now
        db.commit()
        return {"ok": True, "outcome": "duplicate", "booking_id": booking.id}

    if booking.status in ("confirmed", "checked_in", "completed", "no_show", "refunded"):
        other_paid = (
            db.query(Payment.id)
            .filter(
                Payment.booking_id == booking.id,
                Payment.id != payment.id,
                Payment.status.in_(["paid", "refunded", "partially_refunded"]),
            )
            .first()
            is not None
        )
        if not other_paid:
            wh_event.outcome = "duplicate"
            wh_event.processed_at = now
            db.commit()
            return {"ok": True, "outcome": "duplicate", "booking_id": booking.id}

        # Superseded attempt settled after another payment already confirmed the booking:
        # record the captured funds and queue a refund for this duplicate charge without altering booking status.
        _record_duplicate_or_late_refund(
            db,
            booking=booking,
            payment=payment,
            verified=verified,
            now=now,
            refund_reason="late_payment",
            refund_notes="Thanh toán trùng từ giao dịch trước đó sau khi đơn đã được xác nhận bằng giao dịch khác.",
        )
        wh_event.outcome = "late_payment"
        wh_event.processed_at = now
        db.commit()
        return {"ok": True, "outcome": "late_payment", "booking_id": booking.id}

    # Guard against resurrecting a previously failed payment while booking is still pending.
    # (Cancelled/expired bookings locally mark payment.status='failed', so those still fall through
    # to the late-payment refund path below.)
    if booking.status == "pending" and payment.status == "failed":
        _record_duplicate_or_late_refund(
            db,
            booking=booking,
            payment=payment,
            verified=verified,
            now=now,
            refund_reason="late_payment",
            refund_notes="Giao dịch trước đó đã đánh dấu thất bại nhưng cổng thanh toán báo thu tiền muộn.",
        )
        wh_event.outcome = "late_payment"
        wh_event.processed_at = now
        relay_pending_events(db)
        db.commit()
        return {"ok": True, "outcome": "late_payment", "booking_id": booking.id}

    hold_valid = ensure_utc(booking.hold_expires_at) >= now and not simulate_late

    # Verify customer, tour, provider, and slot remain active before confirming a hold.
    customer = db.query(User).filter(User.id == booking.user_id).first()
    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    provider = db.query(Provider).filter(Provider.id == booking.provider_id).first()
    provider_owner = (
        db.query(User).filter(User.id == provider.user_id).first() if provider else None
    )
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    eff_start = _eff_booking_start(booking, session)
    slot_valid = (
        session is not None
        and session.status != "cancelled"
        and (eff_start is None or eff_start > now)
    )
    entities_active = (
        customer is not None
        and customer.status == "active"
        and customer.deleted_at is None
        and tour is not None
        and tour_honors_holds(db, tour)
        and provider is not None
        and provider.verification_status == "approved"
        and provider.is_active
        and provider_owner is not None
        and provider_owner.status == "active"
        and provider_owner.deleted_at is None
    )

    if booking.status == "pending" and hold_valid and entities_active and slot_valid:
        try:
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
        except AppError as exc:
            if exc.code != "BAD_STATE":
                raise
            db.refresh(booking)
            if booking.status in ("confirmed", "checked_in", "completed", "no_show", "refunded"):
                return _handle_concurrent_confirm_race(
                    db,
                    booking=booking,
                    payment=payment,
                    verified=verified,
                    wh_event=wh_event,
                    now=now,
                )

    # Late payment or entity deactivated while payment was in flight: atomically expire hold and refund
    if booking.status == "pending":
        claim = db.execute(
            update(Booking)
            .where(Booking.id == booking.id, Booking.status == "pending")
            .values(status="expired", updated_at=now)
            .execution_options(synchronize_session=False)
        )
        if claim.rowcount == 1:
            db.refresh(booking)
            release_seats(db, booking.session_id, booking.guest_count)
            enqueue_event(
                db,
                topic="booking.expired",
                payload={"booking_id": booking.id, "booking_code": booking.code, "user_id": booking.user_id},
            )
        else:
            db.refresh(booking)
            if booking.status in ("confirmed", "checked_in", "completed", "no_show", "refunded"):
                return _handle_concurrent_confirm_race(
                    db,
                    booking=booking,
                    payment=payment,
                    verified=verified,
                    wh_event=wh_event,
                    now=now,
                )

    payment.status = "paid"
    payment.transaction_code = verified.transaction_code
    payment.paid_at = now
    payment.gateway_response = verified.raw_data
    booking.paid_at = booking.paid_at or now

    # Create pending refund per Payment (Super Admin approves per D22) so multiple late payments each get refunded
    existing_refund = (
        db.query(Refund)
        .filter(
            Refund.payment_id == payment.id,
            Refund.status != "rejected",
        )
        .first()
    )
    if not existing_refund:
        if not hold_valid:
            refund_reason = "late_payment"
            refund_notes = "Thanh toán đến sau khi hết thời gian giữ chỗ 15 phút."
        elif booking.status == "cancelled" and booking.cancelled_reason == "customer":
            refund_reason = "customer"
            refund_notes = "Khách đã hủy đơn trước khi kết quả thanh toán được gửi về."
        else:
            refund_reason = "provider_cancel"
            refund_notes = "Tour hoặc tài khoản đã ngưng hoạt động trong lúc thanh toán đang xử lý."
        prior_non_rejected = sum(
            int(r.amount or 0)
            for r in db.query(Refund)
            .filter(Refund.booking_id == booking.id, Refund.status != "rejected")
            .all()
        )
        booking.refund_amount = prior_non_rejected + verified.amount
        db.add(
            Refund(
                booking_id=booking.id,
                payment_id=payment.id,
                amount=verified.amount,
                reason=refund_reason,
                status="pending",
                notes=refund_notes,
            )
        )
    wh_event.outcome = "late_payment"
    wh_event.processed_at = now
    relay_pending_events(db)
    db.commit()
    return {"ok": True, "outcome": "late_payment", "booking_id": booking.id}
