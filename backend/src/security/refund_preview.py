import base64
import hashlib
import hmac
import json
from datetime import timedelta
from typing import Any

from src.common.config import get_settings
from src.common.errors import AppError
from src.common.time_utils import utc_now


def sign_refund_preview_token(
    refund_id: str,
    booking_id: str,
    amount: int,
    approver_id: str,
    ttl_minutes: int = 15,
) -> tuple[str, str]:
    """Create a stateless HMAC-SHA256 preview_token binding dry-run values to an approver."""
    settings = get_settings()
    exp_dt = utc_now() + timedelta(minutes=ttl_minutes)
    payload = {
        "refund_id": refund_id,
        "booking_id": booking_id,
        "amount": amount,
        "currency": "VND",
        "approver_id": approver_id,
        "exp": int(exp_dt.timestamp()),
    }
    body_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).decode("ascii")
    sig = hmac.new(
        settings.REFUND_PREVIEW_SECRET.encode("utf-8"),
        body_b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{body_b64}.{sig}", exp_dt.isoformat()


def verify_refund_preview_token(
    token: str,
    refund_id: str,
    booking_id: str,
    amount: int,
    approver_id: str,
) -> dict[str, Any]:
    """Verify HMAC signature, expiry, approver identity, and refund state binding."""
    settings = get_settings()
    if "." not in token:
        raise AppError(400, "PREVIEW_STALE", "preview_token không đúng định dạng.")
    body_b64, sig = token.rsplit(".", 1)
    expected_sig = hmac.new(
        settings.REFUND_PREVIEW_SECRET.encode("utf-8"),
        body_b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        raise AppError(400, "PREVIEW_STALE", "preview_token không hợp lệ.")
    try:
        payload = json.loads(base64.urlsafe_b64decode(body_b64.encode("ascii")).decode("utf-8"))
    except Exception as exc:
        raise AppError(400, "PREVIEW_STALE", "preview_token bị hỏng.") from exc

    if int(utc_now().timestamp()) > int(payload.get("exp", 0)):
        raise AppError(409, "PREVIEW_STALE", "preview_token đã hết hạn. Vui lòng chạy lại dry-run.")
    if (
        payload.get("refund_id") != refund_id
        or payload.get("booking_id") != booking_id
        or int(payload.get("amount", -1)) != int(amount)
        or payload.get("approver_id") != approver_id
    ):
        raise AppError(
            409,
            "PREVIEW_STALE",
            "preview_token không khớp người duyệt hoặc thông tin hoàn tiền đã thay đổi.",
        )
    return payload
