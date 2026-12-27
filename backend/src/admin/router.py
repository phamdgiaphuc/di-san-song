from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    check_admin_source_ip,
    get_current_admin,
    get_current_admin_allow_mfa_setup,
)
from src.common.config import get_settings
from src.auth.schemas import (
    AdminLoginRequest,
    AdminMfaDisableRequest,
    AdminMfaVerifyRequest,
)
from src.auth.service import (
    build_user_profile,
    disable_admin_mfa,
    enable_admin_mfa,
    login_admin_user,
    logout_session,
    setup_admin_mfa,
)
from src.common.db import get_admin_db

from . import routes_finance, routes_moderation, routes_system

router = APIRouter(prefix="/api/v1/admin", tags=["Admin Application Layer"])


# ---- Auth ----
@router.post("/login")
def admin_login(body: AdminLoginRequest, request: Request, db: Session = Depends(get_admin_db)):
    client_ip = check_admin_source_ip(request)
    return login_admin_user(
        db,
        email=str(body.email),
        password=body.password,
        mfa_code=body.mfa_code,
        ip_address=client_ip,
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/mfa/setup")
def admin_mfa_setup(
    principal: AuthPrincipal = Depends(get_current_admin_allow_mfa_setup),
    db: Session = Depends(get_admin_db),
):
    return setup_admin_mfa(
        db,
        principal.user,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.post("/mfa/verify-enable")
def admin_mfa_verify_enable(
    body: AdminMfaVerifyRequest,
    principal: AuthPrincipal = Depends(get_current_admin_allow_mfa_setup),
    db: Session = Depends(get_admin_db),
):
    return enable_admin_mfa(
        db,
        principal.user,
        code=body.code,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.post("/mfa/disable")
def admin_mfa_disable(
    body: AdminMfaDisableRequest,
    principal: AuthPrincipal = Depends(get_current_admin),
    db: Session = Depends(get_admin_db),
):
    return disable_admin_mfa(
        db,
        principal.user,
        password=body.password,
        code=body.code,
        ip_address=principal.ip_address,
        user_agent=principal.user_agent,
    )


@router.post("/logout")
def admin_logout(
    principal: AuthPrincipal = Depends(get_current_admin_allow_mfa_setup),
    db: Session = Depends(get_admin_db),
):
    logout_session(db, principal.session_id, principal.user.id, is_admin=True)
    return {"ok": True}


@router.get("/me")
def admin_me(
    principal: AuthPrincipal = Depends(get_current_admin_allow_mfa_setup),
    db: Session = Depends(get_admin_db),
):
    mfa_enabled = bool(principal.user.mfa_enabled)
    return {
        "user": build_user_profile(db, principal.user),
        "roles": principal.roles,
        "mfa_enabled": mfa_enabled,
        "mfa_setup_required": bool(getattr(get_settings(), "admin_mfa_required", False) and not mfa_enabled),
    }

router.include_router(routes_moderation.router)
router.include_router(routes_finance.router)
router.include_router(routes_system.router)
