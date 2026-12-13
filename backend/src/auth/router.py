from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from src.common.db import get_db
from src.common.errors import AppError

from .deps import AuthPrincipal, extract_client_ip, get_current_principal
from .schemas import LoginRequest, RefreshRequest, RegisterRequest, VerifyOtpRequest
from .service import (
    build_user_profile,
    login_public_user,
    logout_session,
    refresh_public_session,
    register_public_user,
    verify_otp_code,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


@router.post("/register", status_code=201)
def register(
    body: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return register_public_user(
        db,
        role=body.role,
        name=body.name,
        phone=body.phone,
        password=body.password,
        email=str(body.email) if body.email else None,
        cccd=body.cccd,
        craft=body.craft,
        address=body.address,
        artisan_name=body.artisan_name,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/login")
def login(
    body: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return login_public_user(
        db,
        identifier=body.identifier,
        password=body.password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/refresh")
def refresh(
    body: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return refresh_public_session(
        db,
        refresh_token=body.refresh_token,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )


@router.post("/verify-otp")
def verify_otp(
    body: VerifyOtpRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    # The OTP is bound to the authenticated session: you can only verify your own account.
    if body.user_id != principal.user.id:
        raise AppError(403, "FORBIDDEN", "Không thể xác thực OTP cho tài khoản khác.")
    verify_otp_code(db, principal.user, body.channel, body.otp)
    return {"verified": True, "user": build_user_profile(db, principal.user)}


@router.post("/logout")
def logout(
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    logout_session(db, principal.session_id, principal.user.id, is_admin=False)
    return {"ok": True}


@router.get("/me")
def get_me(
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    return {"user": build_user_profile(db, principal.user)}
