"""Admin routes: analytics, rankings, config, refund policies, audit logs, scheduler jobs."""

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import text
from sqlalchemy.orm import Session
from src.ai.admin_service import get_ai_usage_stats
from src.audit.models import AuditLog
from src.audit.service import verify_audit_chain, write_audit_log
from src.auth.deps import (
    AuthPrincipal,
    require_admin_roles,
)
from src.common.db import get_admin_db, get_read_db
from src.common.time_utils import to_utc_iso
from src.passport.service import compute_weekly_rankings, get_ranking_snapshot
from src.payment.models import RefundPolicy
from src.scheduler.jobs import run_all_jobs
from .service import (
    get_system_configs_list,
    replace_refund_policies,
    update_system_config_value,
)
from .analytics import (
    compute_admin_analytics,
    export_analytics_csv,
)
from .schemas import ConfigUpdateBody, UpdatePoliciesBody


router = APIRouter()


# ---- Integrated Analyst Analytics (Super Admin ONLY) ----
@router.get("/analytics/overview")
def admin_analytics_overview(
    fresh: bool = Query(default=False),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    return compute_admin_analytics(db, bypass_cache=fresh)


@router.get("/analytics/revenue")
def admin_analytics_revenue(
    fresh: bool = Query(default=False),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    data = compute_admin_analytics(db, bypass_cache=fresh)
    return {
        "monthly_series": data["monthly_series"],
        "daily_series": data["daily_series"],
    }


@router.get("/analytics/crafts")
def admin_analytics_crafts(
    fresh: bool = Query(default=False),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    data = compute_admin_analytics(db, bypass_cache=fresh)
    return {"craft_breakdown": data["craft_breakdown"]}


@router.get("/analytics/providers")
def admin_analytics_providers(
    fresh: bool = Query(default=False),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    data = compute_admin_analytics(db, bypass_cache=fresh)
    return {"provider_performance": data["provider_performance"]}


@router.get("/analytics/export.csv")
def admin_analytics_export_csv(
    fresh: bool = Query(default=False),
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
    audit_db: Session = Depends(get_admin_db),
):
    csv_text = export_analytics_csv(db, bypass_cache=fresh)
    write_audit_log(
        audit_db,
        actor_id=principal.user.id,
        action="ADMIN_EXPORT_CSV",
        entity_type="analytics",
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
        metadata_json={"fresh": bool(fresh)},
    )
    audit_db.commit()
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="disansong-analytics.csv"'},
    )


@router.get("/rankings")
def admin_get_rankings(
    week_start: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    return get_ranking_snapshot(db, week_start=week_start)


@router.post("/rankings/recalculate")
def admin_recalculate_rankings(
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_admin_db),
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
    db: Session = Depends(get_read_db),
):
    return {"configs": get_system_configs_list(db)}


@router.patch("/config")
def admin_update_config(
    body: ConfigUpdateBody,
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_admin_db),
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
    db: Session = Depends(get_read_db),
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
    db: Session = Depends(get_admin_db),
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
    offset: int = Query(default=0, ge=0),
    action: str | None = Query(default=None),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action == action)
    total = q.count()
    ordered_q = q.order_by(AuditLog.id.desc())
    if offset:
        ordered_q = ordered_q.offset(offset)
    rows = ordered_q.limit(limit).all()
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
                "user_agent": r.user_agent,
                "correlation_id": r.correlation_id,
                "is_pii_read": r.is_pii_read,
                "prev_hash": r.prev_hash,
                "hash": r.hash,
                "created_at": to_utc_iso(r.created_at),
            }
            for r in rows
        ],
        "total": total,
    }


@router.post("/audit-logs/verify-chain")
def admin_verify_hash_chain(
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    return verify_audit_chain(db)


@router.post("/jobs/run")
def admin_run_scheduler_jobs(
    principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_admin_db),
):
    if db.get_bind().dialect.name == "postgresql":
        acquired = db.execute(
            text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": 918273645}
        ).scalar()
        if not acquired:
            db.rollback()
            return {"status": "skipped", "reason": "jobs already running"}
    result = run_all_jobs(db)
    write_audit_log(
        db,
        actor_id=principal.user.id,
        action="ADMIN_RUN_JOBS",
        entity_type="system",
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
        new_value={k: v for k, v in result.items() if isinstance(v, (int, bool, str))},
    )
    db.commit()
    return result


# ---- AI Usage Analytics (Super Admin ONLY) ----
@router.get("/ai/usage")
def admin_ai_usage(
    days: int = Query(default=14, ge=1, le=90),
    _principal: AuthPrincipal = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_read_db),
):
    return get_ai_usage_stats(db, days=days)
