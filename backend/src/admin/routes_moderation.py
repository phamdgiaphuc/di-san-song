"""Admin routes: provider verification, tour moderation, user management."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from src.ai.admin_service import review_tour_for_moderation
from src.audit.service import write_audit_log
from src.auth.deps import (
    AuthPrincipal,
    require_admin_roles,
)
from src.auth.models import User
from src.auth.service import build_user_profile
from src.common.db import get_db
from src.common.errors import AppError
from src.tour.deletion import purge_expired_rejected_tours
from src.tour.models import Provider, Tour, TourRevision
from src.tour.service import serialize_provider, serialize_tour
from .service import (
    admin_user_action,
    delete_tour_action,
    moderate_tour_action,
    review_tour_revision,
    verify_provider_action,
)
from .schemas import (
    ProviderVerifyBody,
    TourDeleteBody,
    TourModerateBody,
    TourRevisionReviewBody,
    UserActionBody,
)


router = APIRouter()


# ---- Providers & Tours & Users (super_admin) ----
@router.get("/providers")
def admin_list_providers(
    status: str | None = Query(default=None),
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Provider, User)
        .join(User, User.id == Provider.user_id)
        .filter(User.status != "deleted", User.deleted_at.is_(None))
    )
    if status:
        q = q.filter(Provider.verification_status == status)
    rows = q.order_by(Provider.created_at.desc()).all()
    out = []
    for p, u in rows:
        item = serialize_provider(p, include_private=True)
        item["user_status"] = u.status
        out.append(item)
    return {"data": out}


@router.get("/providers/{provider_id}")
def admin_get_provider(
    provider_id: str,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    row = (
        db.query(Provider, User)
        .join(User, User.id == Provider.user_id)
        .filter(Provider.id == provider_id, User.status != "deleted", User.deleted_at.is_(None))
        .first()
    )
    if not row:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
    provider, owner = row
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
    item = serialize_provider(provider, include_private=True)
    item["user_status"] = owner.status
    return {"provider": item}


@router.patch("/providers/{provider_id}/verify")
def admin_verify_provider(
    provider_id: str,
    body: ProviderVerifyBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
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
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    purge_expired_rejected_tours(db)
    q = (
        db.query(Tour)
        .join(Provider, Provider.id == Tour.provider_id)
        .join(User, User.id == Provider.user_id)
        .filter(
            User.status != "deleted",
            User.deleted_at.is_(None),
            Tour.status != "deleted",
        )
    )
    if status:
        q = q.filter(Tour.status == status)
    rows = q.order_by(Tour.created_at.desc()).all()
    prov_map = {
        p.id: p.business_name
        for p in db.query(Provider)
        .join(User, User.id == Provider.user_id)
        .filter(User.status != "deleted", User.deleted_at.is_(None))
        .all()
    }
    pending_revisions = {
        r.tour_id: r
        for r in db.query(TourRevision).filter(TourRevision.status == "pending").all()
    }
    out = []
    for t in rows:
        item = serialize_tour(t, include_private=True)
        rev = pending_revisions.get(t.id)
        pending_changes = (
            {k: v for k, v in rev.payload.items() if getattr(t, k) != v}
            if rev
            else {}
        )
        original_values = (
            {k: getattr(t, k) for k in pending_changes.keys()}
            if pending_changes
            else {}
        )
        item["provider_name"] = prov_map.get(t.provider_id, "")
        item["has_pending_revision"] = rev is not None
        item["previous_status"] = rev.previous_status if rev else None
        item["pending_changes"] = pending_changes
        item["original_values"] = original_values
        out.append(item)
    return {"data": out}


@router.post("/tours/{tour_id}/ai-review")
def admin_ai_review_tour(
    tour_id: str,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return review_tour_for_moderation(db, admin_id=principal.user.id, tour_id=tour_id)


@router.patch("/tours/{tour_id}/moderate")
def admin_moderate_tour(
    tour_id: str,
    body: TourModerateBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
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
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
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


@router.post("/tours/{tour_id}/delete")
def admin_delete_tour(
    tour_id: str,
    body: TourDeleteBody | None = None,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    return delete_tour_action(
        db,
        tour_id=tour_id,
        admin_id=principal.user.id,
        confirm_title=body.confirm_title if body else None,
        reason=body.reason if body else None,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.get("/users")
def admin_list_users(
    include_deleted: bool = Query(default=False),
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    q = db.query(User)
    if not include_deleted:
        q = q.filter(User.status != "deleted", User.deleted_at.is_(None))
    users = q.order_by(User.created_at.desc()).all()
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="READ_PII",
        entity_type="user",
        is_pii_read=True,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
        metadata_json={"count": len(users), "include_deleted": include_deleted},
    )
    db.commit()
    return {"data": [build_user_profile(db, u) for u in users]}


@router.post("/users/{user_id}/action")
def admin_post_user_action(
    user_id: str,
    body: UserActionBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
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


