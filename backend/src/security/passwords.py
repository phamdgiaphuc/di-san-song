import base64
import hashlib

import bcrypt

from src.common.config import get_settings

_PREHASH_PREFIX = "bsha256$"


def _prehash(plain: str) -> bytes:
    """Compress >72-byte passwords to 44 ASCII bytes before bcrypt to avoid truncation/ValueError."""
    return base64.b64encode(hashlib.sha256(plain.encode("utf-8")).digest())


def hash_password(plain: str) -> str:
    """Hash a plaintext password using bcrypt (SHA-256 prehash when UTF-8 length > 72 bytes)."""
    rounds = 12 if get_settings().APP_ENV == "production" else 10
    salt = bcrypt.gensalt(rounds=rounds)
    raw = plain.encode("utf-8")
    if len(raw) > 72:
        return _PREHASH_PREFIX + bcrypt.hashpw(_prehash(plain), salt).decode("utf-8")
    return bcrypt.hashpw(raw, salt).decode("utf-8")


def verify_password(plain: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt (or prehashed bcrypt) hash."""
    if not plain or not password_hash:
        return False
    try:
        if password_hash.startswith(_PREHASH_PREFIX):
            stored = password_hash[len(_PREHASH_PREFIX) :]
            return bcrypt.checkpw(_prehash(plain), stored.encode("utf-8"))
        raw = plain.encode("utf-8")
        if len(raw) > 72:
            return False
        return bcrypt.checkpw(raw, password_hash.encode("utf-8"))
    except ValueError:
        return False
