from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    check_admin_source_ip,
    get_current_admin,
)
from src.auth.schemas import AdminLoginRequest
from src.auth.service import build_user_profile, login_admin_user, logout_session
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
        ip_address=client_ip,
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/logout")
def admin_logout(
    principal: AuthPrincipal = Depends(get_current_admin),
    db: Session = Depends(get_admin_db),
):
    logout_session(db, principal.session_id, principal.user.id, is_admin=True)
    return {"ok": True}


@router.get("/me")
def admin_me(
    principal: AuthPrincipal = Depends(get_current_admin),
    db: Session = Depends(get_admin_db),
):
    return {"user": build_user_profile(db, principal.user), "roles": principal.roles}

router.include_router(routes_moderation.router)
router.include_router(routes_finance.router)
router.include_router(routes_system.router)
