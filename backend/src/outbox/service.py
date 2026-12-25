from typing import Any

from sqlalchemy.orm import Session

from src.common.telemetry import get_correlation_id
from src.common.time_utils import utc_now

from .models import OutboxEvent, ProcessedEvent


def enqueue_event(
    db: Session,
    *,
    topic: str,
    payload: dict[str, Any],
    correlation_id: str | None = None,
) -> OutboxEvent:
    """Write an event to outbox_events inside the active transaction.
    Payloads carry IDs and business facts only — never tokens, secrets, or clear PII.
    """
    event = OutboxEvent(
        topic=topic,
        payload=payload,
        correlation_id=correlation_id if correlation_id is not None else get_correlation_id(),
        created_at=utc_now(),
    )
    db.add(event)
    db.flush()
    return event


def _mark_processed(db: Session, consumer: str, event_id: str) -> bool:
    """Idempotency guard: returns True if not yet processed, False if duplicate."""
    exists = (
        db.query(ProcessedEvent)
        .filter(ProcessedEvent.consumer == consumer, ProcessedEvent.event_id == event_id)
        .first()
    )
    if exists is not None:
        return False
    db.add(
        ProcessedEvent(
            consumer=consumer,
            event_id=event_id,
            processed_at=utc_now(),
        )
    )
    return True


MAX_OUTBOX_RETRIES = 10


def relay_pending_events(db: Session, limit: int = 100) -> int:
    """Poll unpublished outbox_events and dispatch idempotently to local consumers."""
    from src.notification.service import handle_outbox_notification_event
    from src.passport.service import handle_booking_completed_event

    q = (
        db.query(OutboxEvent)
        .filter(
            OutboxEvent.published_at.is_(None),
            OutboxEvent.retry_count < MAX_OUTBOX_RETRIES,
        )
        .order_by(OutboxEvent.created_at.asc())
        .limit(limit)
    )
    if db.get_bind().dialect.name == "postgresql":
        q = q.with_for_update(skip_locked=True)
    events = q.all()
    relayed = 0
    for ev in events:
        try:
            with db.begin_nested():
                if _mark_processed(db, "notification_consumer", ev.id):
                    handle_outbox_notification_event(db, ev.topic, ev.payload)

                if ev.topic == "booking.completed":
                    if _mark_processed(db, "passport_consumer", ev.id):
                        handle_booking_completed_event(db, ev.payload)

                ev.published_at = utc_now()
            relayed += 1
        except Exception as exc:
            ev.retry_count += 1
            ev.last_error = str(exc)[:500]
    if events:
        db.flush()
    return relayed
