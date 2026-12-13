from src.common.errors import AppError
from src.payment.models import Payment, Refund

BOOKING_STATUSES = {
    "pending",
    "confirmed",
    "checked_in",
    "completed",
    "cancelled",
    "expired",
    "no_show",
    "refunded",
}

ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"confirmed", "expired", "cancelled"},
    "confirmed": {"checked_in", "cancelled", "no_show"},
    "checked_in": {"completed"},
    "expired": {"refunded"},
    "cancelled": {"refunded"},
    "no_show": {"refunded"},
    "completed": set(),
    "refunded": set(),
}


def assert_booking_transition(current_status: str, target_status: str) -> None:
    if target_status not in ALLOWED_TRANSITIONS.get(current_status, set()):
        raise AppError(
            409,
            "BAD_STATE",
            f"Không thể chuyển trạng thái đơn từ '{current_status}' sang '{target_status}'.",
        )


def derive_payment_status(payments: list[Payment], refunds: list[Refund]) -> str:
    """State-machines §7: Derived payment_status (unpaid|paid|refund_pending|refunded)."""
    if any(r.status == "done" for r in refunds):
        return "refunded"
    if any(r.status in ("pending", "approved", "processing") for r in refunds):
        return "refund_pending"
    if any(p.status == "paid" for p in payments):
        return "paid"
    return "unpaid"
