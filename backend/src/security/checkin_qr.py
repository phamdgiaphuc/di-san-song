from datetime import datetime, timedelta
from functools import lru_cache
from typing import Any

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from src.common.config import get_settings
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, utc_now


@lru_cache(maxsize=4)
def _load_ec_key_pair(private_pem: str) -> tuple[ec.EllipticCurvePrivateKey, str]:
    key = serialization.load_pem_private_key(
        private_pem.encode("utf-8"),
        password=None,
    )
    if not isinstance(key, ec.EllipticCurvePrivateKey):
        raise TypeError("CHECKIN_SIGNING_PRIVATE_KEY_PEM must be an EllipticCurvePrivateKey.")
    pub_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return key, pub_pem


def _get_private_key() -> ec.EllipticCurvePrivateKey:
    priv, _ = _load_ec_key_pair(get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM)
    return priv


def _get_public_key_pem() -> str:
    _, pub_pem = _load_ec_key_pair(get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM)
    return pub_pem


def sign_checkin_token(
    booking_id: str,
    booking_code: str,
    session_id: str,
    checkin_jti: str,
    session_end_at: datetime,
    grace_minutes: int = 60,
) -> str:
    """Sign an ES256 check-in token on read (D10). Never stored in DB."""
    settings = get_settings()
    now = utc_now()
    exp_dt = max(
        now + timedelta(minutes=15),
        ensure_utc(session_end_at) + timedelta(minutes=grace_minutes),
    )
    payload = {
        "sub": booking_id,
        "code": booking_code,
        "sid": session_id,
        "jti": checkin_jti,
        "iat": int(now.timestamp()),
        "exp": int(exp_dt.timestamp()),
    }
    return jwt.encode(
        payload,
        _get_private_key(),
        algorithm="ES256",
        headers={"kid": settings.CHECKIN_KEY_ID},
    )


def verify_checkin_token(token: str) -> dict[str, Any]:
    """Verify ES256 signature and expiry of a check-in QR token."""
    settings = get_settings()
    try:
        header = jwt.get_unverified_header(token)
        kid = header.get("kid")
        if not kid or kid != settings.CHECKIN_KEY_ID:
            raise AppError(400, "VALIDATION_ERROR", "Khóa ký mã QR không hợp lệ.")
        pub_pem = _get_public_key_pem()
        payload = jwt.decode(token, pub_pem, algorithms=["ES256"])
        if not payload.get("sub") or not payload.get("jti"):
            raise AppError(400, "VALIDATION_ERROR", "Mã QR check-in thiếu thông tin.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise AppError(400, "VALIDATION_ERROR", "Mã QR check-in đã hết hạn.") from exc
    except jwt.InvalidTokenError as exc:
        raise AppError(400, "VALIDATION_ERROR", "Chữ ký mã QR không hợp lệ.") from exc


def get_public_checkin_keys() -> dict[str, Any]:
    settings = get_settings()
    return {
        "keys": [
            {
                "kid": settings.CHECKIN_KEY_ID,
                "alg": "ES256",
                "status": "active",
                "public_key_pem": _get_public_key_pem(),
            }
        ]
    }
