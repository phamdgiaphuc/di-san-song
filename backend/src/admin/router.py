from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.audit.models import AuditLog
from src.audit.service import verify_audit_chain, write_audit_log
from src.auth.deps import (
    AuthPrincipal,
    check_admin_source_ip,
    get_current_admin,
    require_admin_mfa,
    require_admin_roles,
)
from src.auth.models import User
from src.auth.schemas import AdminLoginRequest
from src.auth.service import build_user_profile, login_admin_user, logout_session
from src.booking.models import Booking
from src.booking.service import serialize_booking
from src.common.config import get_settings
from src.common.db import get_db
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.time_utils import to_utc_iso
from src.passport.service import compute_weekly_rankings
from src.payment.models import Refund, RefundPolicy
from src.payment.service import (
    decide_refund,
    dry_run_refund,
    process_approved_refunds,
    reconcile_refund,
    retry_refund,
    serialize_refund,
)
from src.scheduler.jobs import run_all_jobs
from src.security.mfa import get_current_totp_dev
from src.tour.models import Provider, Tour, TourRevision
from src.tour.service import serialize_provider, serialize_tour

from .service import (
    admin_confirm_booking_payment,
    admin_user_action,
    compute_admin_analytics,
    export_analytics_csv,
    get_system_configs_list,
    moderate_tour_action,
    review_tour_revision,
    replace_refund_policies,
    update_system_config_value,
    verify_provider_action,
)

router = APIRouter(prefix="/api/v1/admin", tags=["Admin Application Layer"])
# Mounted by main_admin ONLY when APP_ENV == "dev".
dev_router = APIRouter(prefix="/api/v1/admin", tags=["Dev only"])


class ProviderVerifyBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None
    commission_rate: int | None = Field(default=None, ge=0, le=50)


class TourModerateBody(BaseModel):
    action: Literal["publish", "reject", "suspend", "reinstate", "archive"]
    notes: str | None = None


class UserActionBody(BaseModel):
    action: Literal["lock", "unlock", "delete", "reset_mfa"]
    reason: str | None = None


class ConfirmPaymentBody(BaseModel):
    note: str | None = None
    allow_expired_override: bool = False


class RefundDecideBody(BaseModel):
    action: Literal["approve", "reject"]
    preview_token: str | None = None
    notes: str | None = None


class RefundReconcileBody(BaseModel):
    outcome: Literal["done", "failed"]
    gateway_refund_id: str | None = None
    reason: str = Field(min_length=2)


class RefundRetryBody(BaseModel):
    reason: str = Field(min_length=2)


class ConfigUpdateBody(BaseModel):
    key: str
    value: Any
    reason: str = Field(min_length=2)


class RefundPolicyItem(BaseModel):
    hours_before: int = Field(ge=0)
    refund_percent: int = Field(ge=0, le=100)
    description: str | None = None


class UpdatePoliciesBody(BaseModel):
    policies: list[RefundPolicyItem] = Field(min_length=1)


# ---- Auth & Dev TOTP Helper ----
@router.post("/login")
def admin_login(body: AdminLoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = check_admin_source_ip(request)
    return login_admin_user(
        db,
        email=str(body.email),
        password=body.password,
        mfa_code=body.mfa_code,
        ip_address=client_ip,
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/logout")
def admin_logout(
    principal: AuthPrincipal = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    logout_session(db, principal.session_id, principal.user.id, is_admin=True)
    return {"ok": True}


@router.get("/me")
def admin_me(
    principal: AuthPrincipal = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return {"user": build_user_profile(db, principal.user), "roles": principal.roles}


@dev_router.get("/dev/totp-preview")
def admin_dev_totp_preview(
    email: str = Query(...),
    request: Request = None,  # type: ignore[assignment]
    db: Session = Depends(get_db),
):
    """Non-production helper for testing MFA on seeded demo admin accounts."""
    settings = get_settings()
    if settings.APP_ENV == "production":
        raise AppError(404, "NOT_FOUND", "Endpoint không khả dụng.")
    if request is not None:
        check_admin_source_ip(request)
    user = db.query(User).filter(User.email == email.strip().lower()).first()
    if not user or not user.mfa_secret:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tài khoản Admin có MFA.")
    code, remaining = get_current_totp_dev(user.mfa_secret)
    return {"email": user.email, "totp": code, "expires_in_seconds": remaining}


# ---- Providers & Tours & Users (content_manager + super_admin) ----
@router.get("/providers")
def admin_list_providers(
    status: str | None = Query(default=None),
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    db: Session = Depends(get_db),
):
    q = db.query(Provider)
    if status:
        q = q.filter(Provider.verification_status == status)
    rows = q.order_by(Provider.created_at.desc()).all()
    return {"data": [serialize_provider(p, include_private=True) for p in rows]}


@router.get("/providers/{provider_id}")
def admin_get_provider(
    provider_id: str,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    db: Session = Depends(get_db),
):
    provider = db.query(Provider).filter(Provider.id == provider_id).first()
    if not provider:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="READ_PII",
        entity_type="provider",
        entity_id=provider.id,
        is_pii_read=True,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    db.commit()
    return {"provider": serialize_provider(provider, include_private=True)}


@router.patch("/providers/{provider_id}/verify")
def admin_verify_provider(
    provider_id: str,
    body: ProviderVerifyBody,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return {
        "provider": verify_provider_action(
            db,
            provider_id=provider_id,
            admin_id=principal.user.id,
            action=body.action,
            notes=body.notes,
            commission_rate=body.commission_rate,
            ip_address=principal.ip_address,
            user_agent=principal.user_agent,
        )
    }


@router.get("/tours")
def admin_list_tours(
    status: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    db: Session = Depends(get_db),
):
    q = db.query(Tour)
    if status:
        q = q.filter(Tour.status == status)
    rows = q.order_by(Tour.created_at.desc()).all()
    prov_map = {p.id: p.business_name for p in db.query(Provider).all()}
    pending_revisions = {
        r.tour_id: r.payload for r in db.query(TourRevision).filter(TourRevision.status == "pending").all()
    }
    out = []
    for t in rows:
        item = serialize_tour(t, include_private=True)
        item["provider_name"] = prov_map.get(t.provider_id, "")
        item["has_pending_revision"] = t.id in pending_revisions
        item["pending_changes"] = {
            k: v for k, v in pending_revisions.get(t.id, {}).items() if getattr(t, k) != v
        }
        out.append(item)
    return {"data": out}


@router.patch("/tours/{tour_id}/moderate")
def admin_moderate_tour(
    tour_id: str,
    body: TourModerateBody,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return {
        "tour": moderate_tour_action(
            db,
            tour_id=tour_id,
            admin_id=principal.user.id,
            action=body.action,
            notes=body.notes,
            ip_address=principal.ip_address,
            user_agent=principal.user_agent,
        )
    }


class TourRevisionReviewBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None


@router.post("/tours/{tour_id}/revision")
def admin_review_tour_revision(
    tour_id: str,
    body: TourRevisionReviewBody,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return review_tour_revision(
        db,
        tour_id=tour_id,
        admin_id=principal.user.id,
        action=body.action,
        notes=body.notes,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.get("/users")
def admin_list_users(
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    db: Session = Depends(get_db),
):
    users = db.query(User).order_by(User.created_at.desc()).all()
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="READ_PII",
        entity_type="user",
        is_pii_read=True,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
        metadata_json={"count": len(users)},
    )
    db.commit()
    return {"data": [build_user_profile(db, u) for u in users]}


@router.post("/users/{user_id}/action")
def admin_post_user_action(
    user_id: str,
    body: UserActionBody,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return admin_user_action(
        db,
        target_user_id=user_id,
        admin_id=principal.user.id,
        admin_roles=principal.roles,
        action=body.action,
        reason=body.reason,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


# ---- Super Admin ONLY (includes Integrated Analyst + Bookings/Payment + Refunds + Config + Audit) ----
@router.get("/bookings")
def admin_list_bookings(
    status: str | None = Query(default=None),
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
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
    return {"data": out}


@router.post("/bookings/{booking_id}/confirm-payment")
def admin_confirm_payment(
    booking_id: str,
    body: ConfirmPaymentBody | None = None,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    booking = admin_confirm_booking_payment(
        db,
        booking_id=booking_id,
        admin_id=principal.user.id,
        note=body.note if body else None,
        allow_expired_override=body.allow_expired_override if body else False,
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
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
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
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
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
        booking = db.query(Booking).filter(Booking.id == refund.booking_id).first()
        if booking and booking.status in ("expired", "cancelled", "no_show"):
            booking.status = "refunded"
            booking.refund_amount = refund.amount
    db.commit()
    raw_thresh = get_config_value(db, "refund_large_threshold_vnd", None)
    threshold = int(raw_thresh) if raw_thresh is not None else None
    return {"refund": serialize_refund(refund, threshold)}


@router.post("/refunds/{refund_id}/retry")
def admin_retry_refund(
    refund_id: str,
    body: RefundRetryBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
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
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    completed = process_approved_refunds(db)
    for r in completed:
        booking = db.query(Booking).filter(Booking.id == r.booking_id).first()
        if booking and booking.status in ("expired", "cancelled", "no_show"):
            booking.status = "refunded"
            booking.refund_amount = r.amount
    db.commit()
    return {"processed": len(completed)}


# ---- Integrated Analyst Analytics (Super Admin ONLY) ----
@router.get("/analytics/overview")
def admin_analytics_overview(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return compute_admin_analytics(db)


@router.get("/analytics/revenue")
def admin_analytics_revenue(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    data = compute_admin_analytics(db)
    return {"monthly_series": data["monthly_series"]}


@router.get("/analytics/crafts")
def admin_analytics_crafts(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    data = compute_admin_analytics(db)
    return {"craft_breakdown": data["craft_breakdown"]}


@router.get("/analytics/providers")
def admin_analytics_providers(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    data = compute_admin_analytics(db)
    return {"provider_performance": data["provider_performance"]}


@router.get("/analytics/export.csv")
def admin_analytics_export_csv(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    csv_text = export_analytics_csv(db)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="disansong-analytics.csv"'},
    )


@router.get("/rankings")
def admin_get_rankings(
    week_start: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    entries = compute_weekly_rankings(db, week_start=week_start)
    db.commit()
    return {"week_start": entries[0]["week_start"] if entries else None, "entries": entries}


@router.post("/rankings/recalculate")
def admin_recalculate_rankings(
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    entries = compute_weekly_rankings(db)
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="RANKING_RECALCULATE",
        entity_type="weekly_ranking",
        new_value={"count": len(entries)},
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )
    db.commit()
    return {"entries": entries}


# ---- System Config & Refund Policies (Super Admin ONLY) ----
@router.get("/config")
def admin_get_config(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return {"configs": get_system_configs_list(db)}


@router.patch("/config")
def admin_update_config(
    body: ConfigUpdateBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return {
        "config": update_system_config_value(
            db,
            key=body.key,
            value=body.value,
            reason=body.reason,
            admin_id=principal.user.id,
            ip_address=principal.ip_address,
            user_agent=principal.user_agent,
        )
    }


@router.get("/refund-policies")
def admin_get_refund_policies(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
    return {
        "policies": [
            {
                "id": p.id,
                "hours_before": p.hours_before,
                "refund_percent": p.refund_percent,
                "description": p.description,
            }
            for p in rows
        ]
    }


@router.put("/refund-policies")
def admin_put_refund_policies(
    body: UpdatePoliciesBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    _mfa: AuthPrincipal = Depends(require_admin_mfa),
    db: Session = Depends(get_db),
):
    return {
        "policies": replace_refund_policies(
            db,
            policies=[p.model_dump() for p in body.policies],
            admin_id=principal.user.id,
            ip_address=principal.ip_address,
            user_agent=principal.user_agent,
        )
    }


# ---- Audit Logs & Hash Chain (Super Admin ONLY) ----
@router.get("/audit-logs")
def admin_query_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    action: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action == action)
    rows = q.order_by(AuditLog.id.desc()).limit(limit).all()
    return {
        "data": [
            {
                "id": r.id,
                "actor_id": r.actor_id,
                "action": r.action,
                "entity_type": r.entity_type,
                "entity_id": r.entity_id,
                "old_value": r.old_value,
                "new_value": r.new_value,
                "ip_address": r.ip_address,
                "is_pii_read": r.is_pii_read,
                "prev_hash": r.prev_hash,
                "hash": r.hash,
                "created_at": to_utc_iso(r.created_at),
            }
            for r in rows
        ]
    }


@router.post("/audit-logs/verify-chain")
def admin_verify_hash_chain(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return verify_audit_chain(db)


@router.post("/jobs/run")
def admin_run_scheduler_jobs(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return run_all_jobs(db)
