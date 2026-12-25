"""Pure-stdlib RFC 6238 TOTP helper for Admin MFA (zero extra runtime dependencies)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32-encoded TOTP secret (unpadded uppercase)."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _decode_b32_secret(secret: str) -> bytes:
    cleaned = secret.strip().replace(" ", "").upper()
    pad_len = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad_len), casefold=True)


def compute_totp(
    secret: str,
    for_time: int | None = None,
    *,
    step: int = 30,
    digits: int = 6,
) -> str:
    ts = int(time.time()) if for_time is None else int(for_time)
    counter = ts // step
    key = _decode_b32_secret(secret)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10**digits)).zfill(digits)


def verify_totp(
    secret: str,
    code: str,
    *,
    valid_window: int = 1,
    for_time: int | None = None,
    step: int = 30,
    digits: int = 6,
) -> bool:
    if not secret or not code:
        return False
    clean_code = code.strip().replace(" ", "")
    if len(clean_code) != digits or not clean_code.isdigit():
        return False
    base_ts = int(time.time()) if for_time is None else int(for_time)
    try:
        matched = False
        for offset in range(-valid_window, valid_window + 1):
            candidate = compute_totp(
                secret,
                for_time=base_ts + (offset * step),
                step=step,
                digits=digits,
            )
            if hmac.compare_digest(clean_code, candidate):
                matched = True
        return matched
    except Exception:
        return False


def build_totp_uri(
    secret: str,
    account_name: str,
    issuer: str = "Di San Song Admin",
) -> str:
    label = f"{quote(issuer)}:{quote(account_name)}"
    return (
        f"otpauth://totp/{label}"
        f"?secret={quote(secret)}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"
    )
