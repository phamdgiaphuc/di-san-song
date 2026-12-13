import hashlib
import secrets
from datetime import timedelta
from typing import Any

import jwt

from src.common.config import get_settings
from src.common.errors import AppError
from src.common.time_utils import utc_now

PUBLIC_ACCESS_MINUTES = 15
PUBLIC_REFRESH_DAYS = 7
ADMIN_SESSION_HOURS = 8


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def create_public_access_token(
    user_id: str, roles: list[str], session_id: str
) -> tuple[str, int]:
    settings = get_settings()
    now = utc_now()
    expires_in = PUBLIC_ACCESS_MINUTES * 60
    payload = {
        "sub": user_id,
        "roles": roles,
        "sid": session_id,
        "kind": "user",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=PUBLIC_ACCESS_MINUTES)).timestamp()),
    }
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm="HS256")
    return token, expires_in


def decode_public_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])
        if payload.get("kind") != "user":
            raise AppError(401, "UNAUTHORIZED", "Token không hợp lệ cho cổng public.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.") from exc
    except jwt.InvalidTokenError as exc:
        raise AppError(401, "UNAUTHORIZED", "Token xác thực không hợp lệ.") from exc


def create_admin_access_token(user_id: str, roles: list[str], session_id: str) -> str:
    """Admin tokens expire after ADMIN_SESSION_HOURS and are also revocable via AuthSession."""
    settings = get_settings()
    now = utc_now()
    payload = {
        "sub": user_id,
        "roles": roles,
        "sid": session_id,
        "kind": "admin",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=ADMIN_SESSION_HOURS)).timestamp()),
    }
    return jwt.encode(payload, settings.ADMIN_JWT_SECRET_KEY, algorithm="HS256")


def decode_admin_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token, settings.ADMIN_JWT_SECRET_KEY, algorithms=["HS256"]
        )
        if payload.get("kind") != "admin":
            raise AppError(401, "UNAUTHORIZED", "Token không hợp lệ cho Admin API.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "UNAUTHORIZED", "Phiên Admin đã hết hạn, vui lòng đăng nhập lại.") from exc
    except jwt.InvalidTokenError as exc:
        raise AppError(401, "UNAUTHORIZED", "Token Admin không hợp lệ.") from exc
