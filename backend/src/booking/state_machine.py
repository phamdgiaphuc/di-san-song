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


def compute_booking_retained_amount(
    booking_status: str,
    total_price: int,
    booking_refund_amount: int,
    payments: list[Payment],
    refunds: list[Refund],
) -> tuple[int, int]:
    """Return (captured_amount, retained_amount) consistent across admin, provider, and user views."""
    captured = sum(
        int(p.amount or 0)
        for p in payments
        if p.status in ("paid", "partially_refunded", "refunded")
    )
    if captured == 0 and booking_status in ("confirmed", "checked_in", "completed", "no_show"):
        captured = max(0, int(total_price or 0))

    non_rejected_refunds = sum(
        int(r.amount or 0) for r in refunds if r.status != "rejected"
    )
    if (
        non_rejected_refunds == 0
        and booking_status == "refunded"
        and int(booking_refund_amount or 0) > 0
    ):
        non_rejected_refunds = int(booking_refund_amount)

    if (
        booking_status
        in ("confirmed", "checked_in", "completed", "no_show", "cancelled", "refunded", "expired")
        and captured > 0
    ):
        retained = max(0, captured - non_rejected_refunds)
    else:
        retained = 0
    return captured, retained


def derive_payment_status(
    payments: list[Payment],
    refunds: list[Refund],
    *,
    booking_status: str | None = None,
) -> str:
    """Derived payment_status: unpaid|paid|non_refundable|refund_pending|partially_refunded|refunded|refund_failed|refund_rejected."""
    captured = sum(
        int(p.amount or 0)
        for p in payments
        if p.status in ("paid", "partially_refunded", "refunded")
    )
    total_done = sum(int(r.amount or 0) for r in refunds if r.status == "done")

    if any(r.status in ("pending", "approved", "processing") for r in refunds):
        return "refund_pending"
    if total_done > 0:
        if captured > 0 and total_done < captured:
            return "partially_refunded"
        return "refunded"
    if any(r.status == "failed" for r in refunds):
        return "refund_failed"
    if any(r.status == "rejected" for r in refunds) and captured > 0:
        return "refund_rejected"
    if captured > 0:
        if booking_status == "cancelled":
            return "non_refundable"
        return "paid"
    return "unpaid"
