"""Transparent AES-256-GCM field-level encryption at rest for sensitive PII & MFA secrets."""

from __future__ import annotations

import base64
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import String
from sqlalchemy.types import TypeDecorator

from src.common.config import get_settings

ENC_PREFIX = "enc:v1:"
_HKDF_SALT = b"disansong-pii-at-rest-v1"
_HKDF_INFO = b"field-encryption-aes256gcm"


def _derive_key_from_secret(raw_secret: str) -> bytes:
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    )
    return hkdf.derive(raw_secret.encode("utf-8"))


def _primary_secret() -> str:
    settings = get_settings()
    raw_secret = (getattr(settings, "PII_ENCRYPTION_KEY", "") or "").strip()
    if not raw_secret:
        raw_secret = settings.JWT_SECRET_KEY
    return raw_secret


def _derive_key() -> bytes:
    return _derive_key_from_secret(_primary_secret())


def _candidate_decryption_keys() -> list[bytes]:
    """Return ordered AES-256 keys: primary PII_ENCRYPTION_KEY, PII_PREVIOUS_ENCRYPTION_KEYS, and JWT_SECRET_KEY fallback."""
    settings = get_settings()
    secrets_list: list[str] = [_primary_secret()]
    prev_raw = getattr(settings, "PII_PREVIOUS_ENCRYPTION_KEYS", "") or ""
    for item in prev_raw.split(","):
        cleaned = item.strip()
        if cleaned and cleaned not in secrets_list:
            secrets_list.append(cleaned)
    jwt_sec = (getattr(settings, "JWT_SECRET_KEY", "") or "").strip()
    if jwt_sec and jwt_sec not in secrets_list:
        secrets_list.append(jwt_sec)
    return [_derive_key_from_secret(sec) for sec in secrets_list]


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
    last_exc: Exception | None = None
    for key in _candidate_decryption_keys():
        try:
            return AESGCM(key).decrypt(nonce, ct, None).decode("utf-8")
        except InvalidTag as exc:
            last_exc = exc
    assert last_exc is not None
    raise last_exc


def needs_pii_reencryption(value: str | None) -> bool:
    """Return True if value is plaintext or encrypted under a non-primary fallback key."""
    if value is None or value == "":
        return False
    if not value.startswith(ENC_PREFIX):
        return True
    raw = base64.urlsafe_b64decode(value[len(ENC_PREFIX) :].encode("ascii"))
    if len(raw) < 13:
        raise ValueError("Invalid encrypted PII payload")
    nonce, ct = raw[:12], raw[12:]
    try:
        AESGCM(_derive_key()).decrypt(nonce, ct, None)
        return False
    except InvalidTag:
        decrypt_pii(value)  # Verify decryptable by a configured fallback key
        return True


def reencrypt_pii_value(value: str | None) -> str | None:
    """Decrypt with any candidate key and re-encrypt under the current primary PII_ENCRYPTION_KEY."""
    if value is None or value == "":
        return value
    plaintext = decrypt_pii(value)
    if plaintext is None or plaintext == "":
        return plaintext
    nonce = os.urandom(12)
    ct = AESGCM(_derive_key()).encrypt(nonce, plaintext.encode("utf-8"), None)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return f"{ENC_PREFIX}{token}"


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
