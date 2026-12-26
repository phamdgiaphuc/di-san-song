from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from src.booking.models import Booking
from src.common.time_utils import ensure_utc, utc_now
from src.tour.models import TourSession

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
        cancel_booking_reminders(db, booking_id)
        _create_if_absent(
            db,
            user_id=user_id,
            channel="in_app",
            template_key=topic.replace(".", "_"),
            dedupe_key=f"booking:{booking_id}:{topic}:in_app",
            payload={"booking_id": booking_id, "booking_code": payload.get("booking_code")},
        )


handle_outbox_notification_event._is_default_outbox_handler = True  # type: ignore[attr-defined]


def cancel_booking_reminders(db: Session, booking_id: str) -> None:
    """Immediately drop pending 24h reminders when a booking is no longer active."""
    (
        db.query(Notification)
        .filter(
            Notification.dedupe_key == f"booking:{booking_id}:reminder_24h:email",
            Notification.status == "pending",
        )
        .delete(synchronize_session=False)
    )


def sync_booking_reminder(
    db: Session,
    *,
    booking_id: str,
    user_id: str,
    booking_code: str,
    new_start_at: datetime,
) -> None:
    """Update or re-arm the 24h reminder immediately when a confirmed booking is rescheduled."""
    dedupe_key = f"booking:{booking_id}:reminder_24h:email"
    reminder_at = ensure_utc(new_start_at) - timedelta(hours=24)
    now = utc_now()
    row = db.query(Notification).filter(Notification.dedupe_key == dedupe_key).first()
    if row is None:
        _create_if_absent(
            db,
            user_id=user_id,
            channel="email",
            template_key="reminder_24h",
            dedupe_key=dedupe_key,
            payload={"booking_id": booking_id, "booking_code": booking_code},
            send_after=reminder_at,
        )
        return
    if row.status == "pending":
        row.send_after = reminder_at
    elif row.status == "sent" and reminder_at > now:
        # Booked <24h before old slot (marked sent right away), then moved further out.
        row.status = "pending"
        row.sent_at = None
        row.send_after = reminder_at


def _sync_pending_reminders(db: Session) -> None:
    """Drop reminders of bookings no longer confirmed; follow current session time in O(1) queries."""
    pending_rows = (
        db.query(Notification)
        .filter(Notification.status == "pending", Notification.template_key == "reminder_24h")
        .all()
    )
    if not pending_rows:
        return

    booking_ids = {
        bid
        for row in pending_rows
        if isinstance(row.payload, dict) and (bid := row.payload.get("booking_id"))
    }
    bookings_by_id = (
        {
            b.id: b
            for b in db.query(Booking).filter(Booking.id.in_(booking_ids)).all()
        }
        if booking_ids
        else {}
    )
    session_ids = {
        b.session_id
        for b in bookings_by_id.values()
        if b.status == "confirmed" and b.session_id
    }
    sessions_by_id = (
        {
            s.id: s
            for s in db.query(TourSession).filter(TourSession.id.in_(session_ids)).all()
        }
        if session_ids
        else {}
    )

    now = utc_now()
    for row in pending_rows:
        bid = row.payload.get("booking_id") if isinstance(row.payload, dict) else None
        booking = bookings_by_id.get(bid) if bid else None
        session = (
            sessions_by_id.get(booking.session_id)
            if booking and booking.status == "confirmed"
            else None
        )
        if session is None:
            db.delete(row)
        else:
            if (
                booking.slot_start_at is not None
                and ensure_utc(booking.slot_start_at) <= now
                and ensure_utc(session.start_at) > ensure_utc(booking.slot_start_at)
            ):
                db.delete(row)
                continue
            new_send_after = ensure_utc(session.start_at) - timedelta(hours=24)
            if row.send_after is None or ensure_utc(row.send_after) != new_send_after:
                row.send_after = new_send_after
    db.flush()


def dispatch_due_notifications(db: Session) -> int:
    now = utc_now()
    _sync_pending_reminders(db)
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
