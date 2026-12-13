import time

import pyotp


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def build_otpauth_uri(secret: str, email: str, issuer: str = "Di San Song Admin") -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=issuer)


def verify_totp_code(secret: str | None, code: str | None) -> bool:
    if not secret or not code:
        return False
    cleaned = code.strip()
    if not cleaned.isdigit() or len(cleaned) != 6:
        return False
    totp = pyotp.TOTP(secret)
    return totp.verify(cleaned, valid_window=1)


def get_current_totp_dev(secret: str) -> tuple[str, int]:
    """Return current 6-digit TOTP and seconds remaining in current 30s window."""
    totp = pyotp.TOTP(secret)
    now = int(time.time())
    remaining = totp.interval - (now % totp.interval)
    return totp.now(), remaining
