import uuid
from typing import Any

from sqlalchemy import delete, insert, update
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


_FAST_BATCH_TOPICS = frozenset({"booking.expired", "booking.cancelled", "booking.refunded"})


def _relay_fast_batch(db: Session, events: list[OutboxEvent]) -> bool:
    """Process expired/cancelled/refunded booking outbox events in O(1) bulk SQL queries."""
    from src.notification.models import Notification

    now = utc_now()
    fast_ids = [ev.id for ev in events]
    try:
        with db.begin_nested():
            already_processed = {
                row[0]
                for row in db.query(ProcessedEvent.event_id)
                .filter(
                    ProcessedEvent.consumer == "notification_consumer",
                    ProcessedEvent.event_id.in_(fast_ids),
                )
                .all()
            }
            unprocessed = [ev for ev in events if ev.id not in already_processed]
            if unprocessed:
                reminder_keys: set[str] = set()
                notif_candidates: list[dict[str, Any]] = []
                processed_rows = [
                    {
                        "consumer": "notification_consumer",
                        "event_id": ev.id,
                        "processed_at": now,
                    }
                    for ev in unprocessed
                ]
                seen_dedupe: set[str] = set()
                for ev in unprocessed:
                    payload = ev.payload if isinstance(ev.payload, dict) else {}
                    user_id = payload.get("user_id")
                    booking_id = payload.get("booking_id")
                    if not (user_id and booking_id):
                        continue
                    reminder_keys.add(f"booking:{booking_id}:reminder_24h:email")
                    dedupe_key = f"booking:{booking_id}:{ev.topic}:in_app"
                    if dedupe_key not in seen_dedupe:
                        seen_dedupe.add(dedupe_key)
                        notif_candidates.append(
                            {
                                "id": str(uuid.uuid4()),
                                "user_id": user_id,
                                "channel": "in_app",
                                "template_key": ev.topic.replace(".", "_"),
                                "dedupe_key": dedupe_key,
                                "payload": {
                                    "booking_id": booking_id,
                                    "booking_code": payload.get("booking_code"),
                                },
                                "status": "sent",
                                "send_after": None,
                                "sent_at": now,
                                "created_at": now,
                            }
                        )

                if reminder_keys:
                    db.execute(
                        delete(Notification)
                        .where(
                            Notification.dedupe_key.in_(list(reminder_keys)),
                            Notification.status == "pending",
                        )
                        .execution_options(synchronize_session=False)
                    )
                if notif_candidates:
                    existing_dedupe = {
                        row[0]
                        for row in db.query(Notification.dedupe_key)
                        .filter(Notification.dedupe_key.in_(list(seen_dedupe)))
                        .all()
                    }
                    to_insert = [
                        row
                        for row in notif_candidates
                        if row["dedupe_key"] not in existing_dedupe
                    ]
                    if to_insert:
                        db.execute(insert(Notification).values(to_insert))

                db.execute(insert(ProcessedEvent).values(processed_rows))

            db.execute(
                update(OutboxEvent)
                .where(OutboxEvent.id.in_(fast_ids))
                .values(published_at=now)
                .execution_options(synchronize_session=False)
            )
            for ev in events:
                ev.published_at = now
        return True
    except Exception:
        return False


def relay_pending_events(db: Session, limit: int = 100) -> int:
    """Poll unpublished outbox_events and dispatch idempotently to local consumers."""
    from src.notification import service as notif_service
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
    if not events:
        return 0

    use_fast_batch = bool(
        getattr(notif_service.handle_outbox_notification_event, "_is_default_outbox_handler", False)
    )
    fast_events: list[OutboxEvent] = []
    standard_events: list[OutboxEvent] = []
    for ev in events:
        if use_fast_batch and ev.topic in _FAST_BATCH_TOPICS:
            fast_events.append(ev)
        else:
            standard_events.append(ev)

    relayed = 0
    if fast_events:
        if _relay_fast_batch(db, fast_events):
            relayed += len(fast_events)
        else:
            standard_events.extend(fast_events)

    for ev in standard_events:
        try:
            with db.begin_nested():
                if _mark_processed(db, "notification_consumer", ev.id):
                    notif_service.handle_outbox_notification_event(db, ev.topic, ev.payload)

                if ev.topic == "booking.completed":
                    if _mark_processed(db, "passport_consumer", ev.id):
                        handle_booking_completed_event(db, ev.payload)

                ev.published_at = utc_now()
            relayed += 1
        except Exception as exc:
            ev.retry_count += 1
            ev.last_error = str(exc)[:500]
    db.flush()
    return relayed
