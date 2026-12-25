"""Transparent AES-256-GCM field-level encryption at rest for sensitive PII & MFA secrets."""

from __future__ import annotations

import base64
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import String
from sqlalchemy.types import TypeDecorator

from src.common.config import get_settings

ENC_PREFIX = "enc:v1:"
_HKDF_SALT = b"disansong-pii-at-rest-v1"
_HKDF_INFO = b"field-encryption-aes256gcm"


def _derive_key() -> bytes:
    settings = get_settings()
    raw_secret = (getattr(settings, "PII_ENCRYPTION_KEY", "") or "").strip()
    if not raw_secret:
        raw_secret = settings.JWT_SECRET_KEY
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    )
    return hkdf.derive(raw_secret.encode("utf-8"))


def encrypt_pii(value: str | None) -> str | None:
    if value is None or value == "":
        return value
    if value.startswith(ENC_PREFIX):
        return value
    nonce = os.urandom(12)
    aesgcm = AESGCM(_derive_key())
    ct = aesgcm.encrypt(nonce, value.encode("utf-8"), None)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_pii(value: str | None) -> str | None:
    if value is None or value == "" or not value.startswith(ENC_PREFIX):
        return value
    raw = base64.urlsafe_b64decode(value[len(ENC_PREFIX) :].encode("ascii"))
    if len(raw) < 13:
        raise ValueError("Invalid encrypted PII payload")
    nonce, ct = raw[:12], raw[12:]
    aesgcm = AESGCM(_derive_key())
    return aesgcm.decrypt(nonce, ct, None).decode("utf-8")


class EncryptedString(TypeDecorator):
    """SQLAlchemy string column encrypted transparently with AES-256-GCM at rest."""

    impl = String(255)
    cache_ok = True

    def __init__(self, length: int = 255) -> None:
        super().__init__(length=length)

    def process_bind_param(self, value: str | None, _dialect) -> str | None:
        return encrypt_pii(value)

    def process_result_value(self, value: str | None, _dialect) -> str | None:
        return decrypt_pii(value)
