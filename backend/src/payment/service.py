from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.time_utils import to_utc_iso, utc_now
from src.outbox.service import enqueue_event
from src.security.refund_preview import (
    sign_refund_preview_token,
    verify_refund_preview_token,
)

from .adapter import get_payment_adapter
from .models import Payment, Refund, RefundPolicy


def get_refund_percent_for_hours(db: Session, hours_until_slot: float) -> int:
    """Lookup PRD tiered refund policy: >=48h 100%, 24-48h 50%, <24h 0%."""
    policies = (
        db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
    )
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


def serialize_refund(r: Refund, threshold_vnd: int | None = None) -> dict[str, Any]:
    is_large = threshold_vnd is None or r.amount > threshold_vnd
    return {
        "id": r.id,
        "booking_id": r.booking_id,
        "payment_id": r.payment_id,
        "amount": r.amount,
        "reason": r.reason,
        "status": r.status,
        "notes": r.notes,
        "requested_by": r.requested_by,
        "approved_by": r.approved_by,
        "approved_at": to_utc_iso(r.approved_at),
        "second_approved_by": r.second_approved_by,
        "second_approved_at": to_utc_iso(r.second_approved_at),
        "processed_at": to_utc_iso(r.processed_at),
        "gateway_refund_id": r.gateway_refund_id,
        "attempt": r.attempt,
        "requires_dry_run": is_large,
        "requires_dual_approval": False,
        "required_approvals": 1,
        "approvals_recorded": int(r.approved_by is not None),
        "created_at": to_utc_iso(r.created_at),
    }


def _get_large_refund_threshold(db: Session) -> int | None:
    val = get_config_value(db, "refund_large_threshold_vnd", None)
    if val is None:
        return None
    try:
        return int(val)
    except (TypeError, ValueError):
        return None


def _is_large_refund(db: Session, amount: int) -> bool:
    threshold = _get_large_refund_threshold(db)
    # Architecture / State-machines §5 (D22): fail closed if threshold unset
    if threshold is None:
        return True
    return amount > threshold


def _compute_refundable_remaining(db: Session, refund: Refund) -> tuple[int, int]:
    """Return (captured_amount, refundable_remaining) for a refund's booking/payment."""
    payment = None
    if refund.payment_id:
        payment = (
            db.query(Payment)
            .filter(
                Payment.id == refund.payment_id,
                Payment.status.in_(["paid", "partially_refunded", "refunded"]),
            )
            .first()
        )
    if not payment:
        payment = (
            db.query(Payment)
            .filter(
                Payment.booking_id == refund.booking_id,
                Payment.status.in_(["paid", "partially_refunded", "refunded"]),
            )
            .first()
        )
    captured_amount = payment.amount if payment else 0
    other_non_rejected = sum(
        r.amount
        for r in db.query(Refund)
        .filter(
            Refund.booking_id == refund.booking_id,
            Refund.id != refund.id,
            Refund.status != "rejected",
        )
        .all()
    )
    refundable_remaining = max(0, captured_amount - other_non_rejected)
    return captured_amount, refundable_remaining


def dry_run_refund(
    db: Session,
    *,
    refund_id: str,
    admin_id: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    refund = db.query(Refund).filter(Refund.id == refund_id).first()
    if not refund:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.")
    if refund.status != "pending":
        raise AppError(409, "BAD_STATE", f"Chỉ có thể chạy dry-run khi hoàn tiền ở trạng thái pending (hiện tại: {refund.status}).")

    captured_amount, refundable_remaining = _compute_refundable_remaining(db, refund)
    if refund.amount > refundable_remaining:
        raise AppError(
            409,
            "OVER_REFUND",
            f"Số tiền hoàn ({refund.amount:,}đ) vượt quá số tiền có thể hoàn còn lại ({refundable_remaining:,}đ).",
        )
    is_large = _is_large_refund(db, refund.amount)
    ttl = int(get_config_value(db, "refund_preview_ttl_minutes", 15))
    preview_token, expires_at = sign_refund_preview_token(
        refund_id=refund.id,
        booking_id=refund.booking_id,
        amount=refund.amount,
        approver_id=admin_id,
        ttl_minutes=ttl,
    )

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_DRY_RUN",
        entity_type="refund",
        entity_id=refund.id,
        new_value={
            "amount": refund.amount,
            "captured_amount": captured_amount,
            "requires_dry_run": is_large,
            "requires_dual_approval": False,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()

    return {
        "refund_id": refund.id,
        "booking_id": refund.booking_id,
        "amount": refund.amount,
        "currency": "VND",
        "captured_amount": captured_amount,
        "refundable_remaining": refundable_remaining,
        "requires_dry_run": is_large,
        "requires_dual_approval": False,
        "required_approvals": 1,
        "preview_token": preview_token,
        "expires_at": expires_at,
    }


def decide_refund(
    db: Session,
    *,
    refund_id: str,
    admin_id: str,
    action: str,
    preview_token: str | None = None,
    notes: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    refund = db.query(Refund).filter(Refund.id == refund_id).first()
    if not refund:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.")
    if refund.status != "pending":
        raise AppError(409, "BAD_STATE", f"Yêu cầu hoàn tiền đang ở trạng thái {refund.status}, không thể duyệt.")

    threshold = _get_large_refund_threshold(db)
    is_large = _is_large_refund(db, refund.amount)

    if action == "reject":
        from src.booking.models import Booking

        refund.status = "rejected"
        refund.notes = (notes or "").strip() or refund.notes
        booking = db.query(Booking).filter(Booking.id == refund.booking_id).first()
        if booking:
            remaining_refund = sum(
                int(x.amount or 0)
                for x in db.query(Refund)
                .filter(
                    Refund.booking_id == refund.booking_id,
                    Refund.id != refund.id,
                    Refund.status != "rejected",
                )
                .all()
            )
            booking.refund_amount = remaining_refund
        write_audit_log(
            db,
            actor_id=admin_id,
            action="REFUND_REJECT",
            entity_type="refund",
            entity_id=refund.id,
            old_value={"status": "pending"},
            new_value={"status": "rejected", "notes": refund.notes},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        db.commit()
        db.refresh(refund)
        return serialize_refund(refund, threshold)

    if action != "approve":
        raise AppError(422, "VALIDATION_ERROR", "Hành động chỉ nhận 'approve' hoặc 'reject'.")

    if refund.requested_by and refund.requested_by == admin_id:
        raise AppError(409, "SAME_APPROVER", "Người tạo yêu cầu hoàn tiền không thể tự duyệt.")

    _, refundable_remaining = _compute_refundable_remaining(db, refund)
    if refund.amount > refundable_remaining:
        raise AppError(
            409,
            "OVER_REFUND",
            f"Số tiền hoàn ({refund.amount:,}đ) vượt quá số tiền có thể hoàn còn lại ({refundable_remaining:,}đ).",
        )

    if is_large:
        if not preview_token:
            raise AppError(422, "PREVIEW_STALE", "Hoàn tiền giá trị lớn bắt buộc chạy dry-run và gửi preview_token.")
        verify_refund_preview_token(
            token=preview_token,
            refund_id=refund.id,
            booking_id=refund.booking_id,
            amount=refund.amount,
            approver_id=admin_id,
        )

    now = utc_now()
    old_snapshot = {
        "status": refund.status,
        "approved_by": refund.approved_by,
        "second_approved_by": refund.second_approved_by,
    }

    refund.approved_by = admin_id
    refund.approved_at = now
    refund.status = "approved"

    if notes:
        refund.notes = notes.strip()

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_APPROVE",
        entity_type="refund",
        entity_id=refund.id,
        old_value=old_snapshot,
        new_value={
            "status": refund.status,
            "approved_by": refund.approved_by,
            "second_approved_by": refund.second_approved_by,
            "requires_dry_run": is_large,
            "requires_dual_approval": False,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(refund)
    return serialize_refund(refund, threshold)


def _sync_payment_refund_status(db: Session, payment: Payment | None, booking_id: str) -> None:
    if not payment:
        return
    total_done = sum(
        x.amount
        for x in db.query(Refund)
        .filter(Refund.booking_id == booking_id, Refund.status == "done")
        .all()
    )
    if total_done >= payment.amount:
        payment.status = "refunded"
    elif total_done > 0:
        payment.status = "partially_refunded"


def finalize_completed_refunds(db: Session, completed_refunds: list[Refund]) -> None:
    """Update eligible bookings to 'refunded' with cumulative done refund_amount and enqueue outbox event."""
    from src.booking.models import Booking

    for r in completed_refunds:
        booking = db.query(Booking).filter(Booking.id == r.booking_id).first()
        if not booking:
            continue
        total_refunded = sum(
            x.amount
            for x in db.query(Refund)
            .filter(Refund.booking_id == booking.id, Refund.status == "done")
            .all()
        )
        if booking.status in ("expired", "cancelled", "no_show", "refunded"):
            booking.status = "refunded"
            booking.refund_amount = total_refunded
            enqueue_event(
                db,
                topic="booking.refunded",
                payload={
                    "booking_id": booking.id,
                    "booking_code": booking.code,
                    "user_id": booking.user_id,
                    "refund_id": r.id,
                },
            )


def process_approved_refunds(db: Session) -> list[Refund]:
    """Scheduler job: atomically claim approved -> processing -> done|failed via PaymentAdapter."""
    adapter = get_payment_adapter()
    approved = db.query(Refund).filter(Refund.status == "approved").all()
    completed: list[Refund] = []
    for r in approved:
        # Atomic claim prevents double gateway refund if two workers overlap.
        claim = db.execute(
            update(Refund)
            .where(Refund.id == r.id, Refund.status == "approved")
            .values(status="processing")
            .execution_options(synchronize_session=False)
        )
        if claim.rowcount != 1:
            continue
        db.refresh(r)

        payment = db.query(Payment).filter(Payment.id == r.payment_id).first() if r.payment_id else None
        payment_ref = (payment.transaction_code or payment.order_ref) if payment else r.booking_id
        req_id = f"{r.id}:{r.attempt}"
        res = adapter.refund(
            refund_request_id=req_id,
            payment_reference=payment_ref,
            amount=r.amount,
            reason=r.reason,
        )
        if res.outcome == "done":
            r.status = "done"
            r.gateway_refund_id = res.gateway_refund_id
            r.processed_at = utc_now()
            db.flush()
            _sync_payment_refund_status(db, payment, r.booking_id)
            completed.append(r)
        elif res.outcome == "failed":
            r.status = "failed"
            r.processed_at = utc_now()
        # 'unknown' stays in 'processing' per D16 until admin reconciles
    if approved:
        db.flush()
    return completed


def reconcile_refund(
    db: Session,
    *,
    refund_id: str,
    admin_id: str,
    outcome: str,
    gateway_refund_id: str | None,
    reason: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> tuple[Refund, bool]:
    refund = db.query(Refund).filter(Refund.id == refund_id).first()
    if not refund:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.")
    if refund.status != "processing":
        raise AppError(409, "BAD_STATE", "Chỉ có thể đối soát hoàn tiền đang ở trạng thái processing.")
    if len(reason.strip()) < 2:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do (tối thiểu 2 ký tự).")
    if outcome == "done" and not (gateway_refund_id or "").strip():
        raise AppError(422, "VALIDATION_ERROR", "Cần mã giao dịch hoàn tiền (gateway_refund_id) khi xác nhận done.")
    if outcome not in ("done", "failed"):
        raise AppError(422, "VALIDATION_ERROR", "Outcome chỉ nhận 'done' hoặc 'failed'.")

    old_status = refund.status
    refund.status = outcome
    refund.processed_at = utc_now()
    refund.notes = reason.strip()
    became_done = False
    if outcome == "done":
        refund.gateway_refund_id = gateway_refund_id.strip() if gateway_refund_id else None
        db.flush()
        payment = db.query(Payment).filter(Payment.id == refund.payment_id).first() if refund.payment_id else None
        _sync_payment_refund_status(db, payment, refund.booking_id)
        became_done = True

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_RECONCILE",
        entity_type="refund",
        entity_id=refund.id,
        old_value={"status": old_status},
        new_value={
            "status": refund.status,
            "gateway_refund_id": refund.gateway_refund_id,
            "reason": reason.strip(),
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.flush()
    return refund, became_done


def retry_refund(
    db: Session,
    *,
    refund_id: str,
    admin_id: str,
    reason: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    refund = db.query(Refund).filter(Refund.id == refund_id).first()
    if not refund:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hoàn tiền.")
    if refund.status != "failed":
        raise AppError(409, "BAD_STATE", "Chỉ có thể thử lại hoàn tiền từ trạng thái failed.")
    if len(reason.strip()) < 2:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do (tối thiểu 2 ký tự).")

    old_attempt = refund.attempt
    refund.status = "pending"
    refund.attempt += 1
    refund.approved_by = None
    refund.approved_at = None
    refund.second_approved_by = None
    refund.second_approved_at = None
    refund.gateway_refund_id = None
    refund.processed_at = None
    refund.notes = reason.strip()

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_RETRY",
        entity_type="refund",
        entity_id=refund.id,
        old_value={"status": "failed", "attempt": old_attempt},
        new_value={"status": "pending", "attempt": refund.attempt, "reason": reason.strip()},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(refund)
    return serialize_refund(refund, _get_large_refund_threshold(db))
