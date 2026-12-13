from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from src.common.time_utils import utc_now

from .models import Notification


def _create_if_absent(
    db: Session,
    *,
    user_id: str,
    channel: str,
    template_key: str,
    dedupe_key: str,
    payload: dict[str, Any],
    send_after: datetime | None = None,
) -> None:
    if db.query(Notification).filter(Notification.dedupe_key == dedupe_key).first():
        return
    now = utc_now()
    is_immediate = send_after is None or send_after <= now
    db.add(
        Notification(
            user_id=user_id,
            channel=channel,
            template_key=template_key,
            dedupe_key=dedupe_key,
            payload=payload,
            status="sent" if is_immediate else "pending",
            send_after=send_after,
            sent_at=now if is_immediate else None,
            created_at=now,
        )
    )


def handle_outbox_notification_event(
    db: Session, topic: str, payload: dict[str, Any]
) -> None:
    user_id = payload.get("user_id")
    booking_id = payload.get("booking_id")
    if not user_id:
        return

    if topic == "booking.confirmed" and booking_id:
        _create_if_absent(
            db,
            user_id=user_id,
            channel="in_app",
            template_key="booking_confirmed",
            dedupe_key=f"booking:{booking_id}:confirmed:in_app",
            payload={"booking_id": booking_id, "booking_code": payload.get("booking_code")},
        )
        session_start_iso = payload.get("session_start_at")
        if session_start_iso:
            try:
                start_dt = datetime.fromisoformat(session_start_iso)
                reminder_at = start_dt - timedelta(hours=24)
                _create_if_absent(
                    db,
                    user_id=user_id,
                    channel="email",
                    template_key="reminder_24h",
                    dedupe_key=f"booking:{booking_id}:reminder_24h:email",
                    payload={"booking_id": booking_id, "booking_code": payload.get("booking_code")},
                    send_after=reminder_at,
                )
            except ValueError:
                pass
    elif topic in {"booking.expired", "booking.cancelled", "booking.refunded", "booking.completed"} and booking_id:
        _create_if_absent(
            db,
            user_id=user_id,
            channel="in_app",
            template_key=topic.replace(".", "_"),
            dedupe_key=f"booking:{booking_id}:{topic}:in_app",
            payload={"booking_id": booking_id, "booking_code": payload.get("booking_code")},
        )


def dispatch_due_notifications(db: Session) -> int:
    now = utc_now()
    due = (
        db.query(Notification)
        .filter(
            Notification.status == "pending",
            Notification.send_after.isnot(None),
            Notification.send_after <= now,
        )
        .all()
    )
    for row in due:
        row.status = "sent"
        row.sent_at = now
    if due:
        db.flush()
    return len(due)
