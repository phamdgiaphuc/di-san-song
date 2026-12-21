"""Admin routes: bookings and refunds."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from src.audit.service import write_audit_log
from src.auth.deps import (
    AuthPrincipal,
    require_admin_roles,
)
from src.booking.models import Booking
from src.booking.service import serialize_booking
from src.common.db import get_db
from src.common.models import get_config_value
from src.outbox.service import relay_pending_events
from src.payment.models import Refund
from src.payment.service import (
    decide_refund,
    dry_run_refund,
    finalize_completed_refunds,
    process_approved_refunds,
    reconcile_refund,
    retry_refund,
    serialize_refund,
)
from src.scheduler.jobs import cleanup_stale_unpaid_bookings, sweep_expired_holds
from src.tour.models import Provider, Tour
from .service import (
    admin_confirm_booking_payment,
)
from .schemas import (
    CleanupUnpaidBookingsBody,
    ConfirmPaymentBody,
    RefundDecideBody,
    RefundReconcileBody,
    RefundRetryBody,
)


router = APIRouter()


# ---- Super Admin ONLY (includes Integrated Analyst + Bookings/Payment + Refunds + Config + Audit) ----
@router.get("/bookings")
def admin_list_bookings(
    status: str | None = Query(default=None),
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    expired_swept = sweep_expired_holds(db)
    cleanup_res = cleanup_stale_unpaid_bookings(db)
    if expired_swept > 0:
        relay_pending_events(db)
    q = db.query(Booking)
    if status:
        q = q.filter(Booking.status == status)
    rows = q.order_by(Booking.created_at.desc()).all()
    tour_map = {t.id: t.title for t in db.query(Tour).all()}
    prov_map = {p.id: p.business_name for p in db.query(Provider).all()}
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="READ_PII",
        entity_type="booking",
        is_pii_read=True,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
        metadata_json={"count": len(rows)},
    )
    db.commit()
    out = []
    for b in rows:
        item = serialize_booking(db, b)
        item["tour_title"] = tour_map.get(b.tour_id, "")
        item["provider_name"] = prov_map.get(b.provider_id, "")
        out.append(item)
    return {
        "data": out,
        "cleanup_policy_hours": cleanup_res["retention_hours"],
        "auto_cleaned_count": cleanup_res["cleaned_bookings"],
    }


@router.post("/bookings/cleanup-unpaid")
def admin_cleanup_unpaid_bookings(
    body: CleanupUnpaidBookingsBody | None = None,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    expired = sweep_expired_holds(db)
    if expired > 0:
        relay_pending_events(db)
    res = cleanup_stale_unpaid_bookings(
        db,
        older_than_hours=body.older_than_hours if body else 0,
        actor_id=principal.user.id,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    db.commit()
    return {
        "expired_holds": expired,
        "cleaned_bookings": res["cleaned_bookings"],
        "cleaned_codes": res["cleaned_codes"],
    }


@router.post("/bookings/{booking_id}/confirm-payment")
def admin_confirm_payment(
    booking_id: str,
    body: ConfirmPaymentBody | None = None,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    booking = admin_confirm_booking_payment(
        db,
        booking_id=booking_id,
        admin_id=principal.user.id,
        note=body.note if body else None,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    return {"booking": booking}


@router.get("/refunds")
def admin_list_refunds(
    status: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    q = db.query(Refund)
    if status:
        q = q.filter(Refund.status == status)
    rows = q.order_by(Refund.created_at.desc()).all()
    raw_thresh = get_config_value(db, "refund_large_threshold_vnd", None)
    threshold = int(raw_thresh) if raw_thresh is not None else None
    booking_map = {b.id: b for b in db.query(Booking).all()}
    out = []
    for r in rows:
        item = serialize_refund(r, threshold)
        b = booking_map.get(r.booking_id)
        item["booking_code"] = b.code if b else ""
        item["visitor_name"] = b.visitor_name if b else ""
        out.append(item)
    return {"data": out, "large_threshold_vnd": threshold}


@router.post("/refunds/{refund_id}/dry-run")
def admin_dry_run_refund(
    refund_id: str,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return dry_run_refund(
        db,
        refund_id=refund_id,
        admin_id=principal.user.id,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.patch("/refunds/{refund_id}")
def admin_decide_refund(
    refund_id: str,
    body: RefundDecideBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    res = decide_refund(
        db,
        refund_id=refund_id,
        admin_id=principal.user.id,
        action=body.action,
        preview_token=body.preview_token,
        notes=body.notes,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    return {"refund": res}


@router.post("/refunds/{refund_id}/reconcile")
def admin_reconcile_refund(
    refund_id: str,
    body: RefundReconcileBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    refund, became_done = reconcile_refund(
        db,
        refund_id=refund_id,
        admin_id=principal.user.id,
        outcome=body.outcome,
        gateway_refund_id=body.gateway_refund_id,
        reason=body.reason,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    if became_done:
        finalize_completed_refunds(db, [refund])
        relay_pending_events(db)
    db.commit()
    raw_thresh = get_config_value(db, "refund_large_threshold_vnd", None)
    threshold = int(raw_thresh) if raw_thresh is not None else None
    return {"refund": serialize_refund(refund, threshold)}


@router.post("/refunds/{refund_id}/retry")
def admin_retry_refund(
    refund_id: str,
    body: RefundRetryBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return {
        "refund": retry_refund(
            db,
            refund_id=refund_id,
            admin_id=principal.user.id,
            reason=body.reason,
            ip_address=principal.ip_address,
            user_agent=principal.user_agent,
        )
    }


@router.post("/refunds/process-approved")
def admin_trigger_refund_processor(
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    if db.get_bind().dialect.name == "postgresql":
        acquired = db.execute(
            text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": 918273645}
        ).scalar()
        if not acquired:
            db.rollback()
            return {"processed": 0, "skipped": True, "reason": "jobs already running"}
    completed = process_approved_refunds(db)
    if completed:
        finalize_completed_refunds(db, completed)
        relay_pending_events(db)
    db.commit()
    return {"processed": len(completed)}


