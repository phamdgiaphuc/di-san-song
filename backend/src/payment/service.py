import logging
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

logger = logging.getLogger(__name__)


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
    return amount >= threshold


def create_cancellation_refunds_for_booking(
    db: Session,
    *,
    booking: Any,
    target_refund_amount: int,
    reason: str,
    requested_by: str | None,
    notes: str,
) -> int:
    """Queue per-payment pending Refund row(s) for uncovered captured payments on a cancelled booking."""
    needed = max(0, int(target_refund_amount or 0))
    if needed <= 0:
        return 0

    paid_payments = (
        db.query(Payment)
        .filter(
            Payment.booking_id == booking.id,
            Payment.status.in_(["paid", "partially_refunded", "refunded"]),
        )
        .order_by(Payment.created_at.asc())
        .all()
    )
    active_refunds = (
        db.query(Refund)
        .filter(Refund.booking_id == booking.id, Refund.status != "rejected")
        .all()
    )
    existing_non_rejected_total = sum(int(r.amount or 0) for r in active_refunds)

    covered_by_pid: dict[str, int] = {}
    unassigned_refund_total = 0
    for r in active_refunds:
        amt = max(0, int(r.amount or 0))
        if r.payment_id:
            covered_by_pid[r.payment_id] = covered_by_pid.get(r.payment_id, 0) + amt
        else:
            unassigned_refund_total += amt

    created_total = 0
    if paid_payments:
        rem_unassigned = unassigned_refund_total
        rem_needed = needed
        for p in paid_payments:
            if rem_needed <= 0:
                break
            uncovered = max(0, int(p.amount or 0) - covered_by_pid.get(p.id, 0))
            if rem_unassigned > 0 and uncovered > 0:
                consume = min(uncovered, rem_unassigned)
                uncovered -= consume
                rem_unassigned -= consume
            if uncovered <= 0:
                continue
            alloc = min(rem_needed, uncovered)
            db.add(
                Refund(
                    booking_id=booking.id,
                    payment_id=p.id,
                    amount=alloc,
                    reason=reason,
                    status="pending",
                    requested_by=requested_by,
                    notes=notes,
                )
            )
            created_total += alloc
            rem_needed -= alloc
    elif not active_refunds:
        db.add(
            Refund(
                booking_id=booking.id,
                payment_id=None,
                amount=needed,
                reason=reason,
                status="pending",
                requested_by=requested_by,
                notes=notes,
            )
        )
        created_total = needed

    cumulative = existing_non_rejected_total + created_total
    if cumulative > 0:
        booking.refund_amount = cumulative
    return created_total


def _compute_refundable_remaining(db: Session, refund: Refund) -> tuple[int, int]:
    """Return (captured_amount, refundable_remaining) enforcing both per-payment and booking-total bounds."""
    paid_payments = (
        db.query(Payment)
        .filter(
            Payment.booking_id == refund.booking_id,
            Payment.status.in_(["paid", "partially_refunded", "refunded"]),
        )
        .all()
    )
    total_booking_captured = sum(int(p.amount or 0) for p in paid_payments)
    other_refunds = (
        db.query(Refund)
        .filter(
            Refund.booking_id == refund.booking_id,
            Refund.id != refund.id,
            Refund.status != "rejected",
        )
        .all()
    )
    total_other_non_rejected = sum(int(r.amount or 0) for r in other_refunds)
    booking_remaining = max(0, total_booking_captured - total_other_non_rejected)

    if refund.payment_id:
        payment = next((p for p in paid_payments if p.id == refund.payment_id), None)
        if payment is not None:
            captured_amount = int(payment.amount or 0)
            payment_other = sum(
                int(r.amount or 0) for r in other_refunds if r.payment_id == payment.id
            )
            payment_remaining = max(0, captured_amount - payment_other)
            return captured_amount, min(payment_remaining, booking_remaining)

    return total_booking_captured, booking_remaining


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

        new_notes = (notes or "").strip() or refund.notes
        claim = db.execute(
            update(Refund)
            .where(Refund.id == refund_id, Refund.status == "pending")
            .values(status="rejected", notes=new_notes)
            .execution_options(synchronize_session=False)
        )
        if claim.rowcount != 1:
            db.rollback()
            current = db.query(Refund).filter(Refund.id == refund_id).first()
            cur_status = current.status if current else "unknown"
            raise AppError(
                409,
                "BAD_STATE",
                f"Yêu cầu hoàn tiền đang ở trạng thái {cur_status}, không thể duyệt.",
            )
        db.refresh(refund)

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
        "status": "pending",
        "approved_by": refund.approved_by,
        "second_approved_by": refund.second_approved_by,
    }
    update_values: dict[str, Any] = {
        "status": "approved",
        "approved_by": admin_id,
        "approved_at": now,
    }
    if notes:
        update_values["notes"] = notes.strip()

    claim = db.execute(
        update(Refund)
        .where(Refund.id == refund_id, Refund.status == "pending")
        .values(**update_values)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        db.rollback()
        current = db.query(Refund).filter(Refund.id == refund_id).first()
        cur_status = current.status if current else "unknown"
        raise AppError(
            409,
            "BAD_STATE",
            f"Yêu cầu hoàn tiền đang ở trạng thái {cur_status}, không thể duyệt.",
        )
    db.refresh(refund)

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
    done_refunds = (
        db.query(Refund)
        .filter(Refund.booking_id == booking_id, Refund.status == "done")
        .all()
    )
    total_done = sum(int(x.amount or 0) for x in done_refunds if x.payment_id == payment.id)
    if total_done == 0 and any(x.payment_id is None for x in done_refunds):
        paid_count = (
            db.query(Payment.id)
            .filter(
                Payment.booking_id == booking_id,
                Payment.status.in_(["paid", "partially_refunded", "refunded"]),
            )
            .count()
        )
        if paid_count <= 1:
            total_done = sum(int(x.amount or 0) for x in done_refunds if x.payment_id is None)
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
    """Scheduler job: atomically claim approved -> processing (committed before gateway I/O)
    -> done|failed via PaymentAdapter.
    """
    approved_ids = [
        row[0]
        for row in db.query(Refund.id).filter(Refund.status == "approved").all()
    ]
    if not approved_ids:
        return []

    adapter = get_payment_adapter()
    completed: list[Refund] = []
    for refund_id in approved_ids:
        # 1. Atomically claim approved -> processing and COMMIT before calling external gateway I/O.
        #    If the process crashes, gateway errors, or a subsequent transaction rolls back, the
        #    row remains in 'processing' (never reverts to 'approved'), preventing double refunds.
        claim = db.execute(
            update(Refund)
            .where(Refund.id == refund_id, Refund.status == "approved")
            .values(status="processing")
            .execution_options(synchronize_session=False)
        )
        if claim.rowcount != 1:
            continue

        r = db.query(Refund).filter(Refund.id == refund_id).first()
        if not r:
            db.commit()
            continue
        db.refresh(r)

        payment = (
            db.query(Payment).filter(Payment.id == r.payment_id).first()
            if r.payment_id
            else None
        )
        payment_ref = (payment.transaction_code or payment.order_ref) if payment else r.booking_id
        req_id = f"{r.id}:{r.attempt}"
        amount = r.amount
        reason = r.reason
        payment_id = r.payment_id
        booking_id = r.booking_id

        db.commit()

        # 2. Execute external gateway I/O outside any open DB transaction.
        try:
            res = adapter.refund(
                refund_request_id=req_id,
                payment_reference=payment_ref,
                amount=amount,
                reason=reason,
            )
        except Exception:
            # Ambiguous outcome: refund is already durably 'processing' per D16 until admin reconciles.
            logger.exception(
                "Gateway refund failed for refund_id=%s (req_id=%s); keeping status='processing'",
                refund_id,
                req_id,
            )
            continue

        # 3. Atomically transition processing -> done|failed and commit immediately.
        now = utc_now()
        if res.outcome == "done":
            try:
                upd = db.execute(
                    update(Refund)
                    .where(Refund.id == refund_id, Refund.status == "processing")
                    .values(
                        status="done",
                        gateway_refund_id=res.gateway_refund_id,
                        processed_at=now,
                    )
                    .execution_options(synchronize_session=False)
                )
                if upd.rowcount == 1:
                    ref_row = db.query(Refund).filter(Refund.id == refund_id).first()
                    if ref_row is not None:
                        db.refresh(ref_row)
                        pay_row = (
                            db.query(Payment).filter(Payment.id == payment_id).first()
                            if payment_id
                            else None
                        )
                        _sync_payment_refund_status(db, pay_row, booking_id)
                        db.commit()
                        completed.append(ref_row)
                    else:
                        db.commit()
                else:
                    db.rollback()
            except Exception:
                db.rollback()
                raise
        elif res.outcome == "failed":
            try:
                upd = db.execute(
                    update(Refund)
                    .where(Refund.id == refund_id, Refund.status == "processing")
                    .values(
                        status="failed",
                        processed_at=now,
                    )
                    .execution_options(synchronize_session=False)
                )
                if upd.rowcount == 1:
                    ref_row = db.query(Refund).filter(Refund.id == refund_id).first()
                    if ref_row is not None:
                        db.refresh(ref_row)
                    db.commit()
                else:
                    db.rollback()
            except Exception:
                db.rollback()
                raise
        # 'unknown' stays in 'processing' per D16 until admin reconciles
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
    cleaned_reason = reason.strip()
    if len(cleaned_reason) < 2:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do (tối thiểu 2 ký tự).")
    if outcome == "done" and not (gateway_refund_id or "").strip():
        raise AppError(422, "VALIDATION_ERROR", "Cần mã giao dịch hoàn tiền (gateway_refund_id) khi xác nhận done.")
    if outcome not in ("done", "failed"):
        raise AppError(422, "VALIDATION_ERROR", "Outcome chỉ nhận 'done' hoặc 'failed'.")

    now = utc_now()
    update_values: dict[str, Any] = {
        "status": outcome,
        "processed_at": now,
        "notes": cleaned_reason,
    }
    if outcome == "done":
        update_values["gateway_refund_id"] = gateway_refund_id.strip() if gateway_refund_id else None

    claim = db.execute(
        update(Refund)
        .where(Refund.id == refund_id, Refund.status == "processing")
        .values(**update_values)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise AppError(409, "BAD_STATE", "Chỉ có thể đối soát hoàn tiền đang ở trạng thái processing.")
    db.refresh(refund)

    became_done = False
    if outcome == "done":
        payment = db.query(Payment).filter(Payment.id == refund.payment_id).first() if refund.payment_id else None
        _sync_payment_refund_status(db, payment, refund.booking_id)
        became_done = True

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_RECONCILE",
        entity_type="refund",
        entity_id=refund.id,
        old_value={"status": "processing"},
        new_value={
            "status": refund.status,
            "gateway_refund_id": refund.gateway_refund_id,
            "reason": cleaned_reason,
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
    cleaned_reason = reason.strip()
    if len(cleaned_reason) < 2:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do (tối thiểu 2 ký tự).")

    old_attempt = refund.attempt
    claim = db.execute(
        update(Refund)
        .where(
            Refund.id == refund_id,
            Refund.status == "failed",
            Refund.attempt == old_attempt,
        )
        .values(
            status="pending",
            attempt=Refund.attempt + 1,
            approved_by=None,
            approved_at=None,
            second_approved_by=None,
            second_approved_at=None,
            gateway_refund_id=None,
            processed_at=None,
            notes=cleaned_reason,
        )
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        db.rollback()
        raise AppError(409, "BAD_STATE", "Chỉ có thể thử lại hoàn tiền từ trạng thái failed.")
    db.refresh(refund)

    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_RETRY",
        entity_type="refund",
        entity_id=refund.id,
        old_value={"status": "failed", "attempt": old_attempt},
        new_value={"status": "pending", "attempt": refund.attempt, "reason": cleaned_reason},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(refund)
    return serialize_refund(refund, _get_large_refund_threshold(db))
