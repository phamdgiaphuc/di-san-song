"""Admin routes: provider verification, tour moderation, user management."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from src.audit.service import write_audit_log
from src.auth.deps import (
    AuthPrincipal,
    require_admin_roles,
)
from src.auth.models import User
from src.auth.service import build_user_profile
from src.common.db import get_db
from src.common.errors import AppError
from src.tour.models import Provider, Tour, TourRevision
from src.tour.service import serialize_provider, serialize_tour
from .service import (
    admin_user_action,
    moderate_tour_action,
    review_tour_revision,
    verify_provider_action,
)
from .schemas import ProviderVerifyBody, TourModerateBody, UserActionBody, TourRevisionReviewBody


router = APIRouter()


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




@router.post("/tours/{tour_id}/revision")
def admin_review_tour_revision(
    tour_id: str,
    body: TourRevisionReviewBody,
    principal: AuthPrincipal = Depends(require_admin_roles("content_manager", "super_admin")),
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


