import logging
import threading
import uuid
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import timedelta
from typing import Any

from sqlalchemy import case, delete, exists, insert, select, text, update
from sqlalchemy.orm import Session

from src.ai.search import refresh_tour_embeddings
from src.audit.service import write_audit_log
from src.booking.models import Booking
from src.booking.state_machine import assert_booking_transition
from src.common.models import get_config_value
from src.common.telemetry import get_correlation_id
from src.common.time_utils import ensure_utc, utc_now
from src.notification.service import dispatch_due_notifications
from src.outbox.models import OutboxEvent
from src.outbox.service import enqueue_event, relay_pending_events
from src.passport.models import PassportStamp, Review
from src.passport.service import refresh_rankings_if_stale
from src.payment.models import Payment, Refund
from src.payment.service import finalize_completed_refunds, process_approved_refunds
from src.tour.deletion import purge_expired_rejected_tours
from src.tour.models import TourSession
from src.tour.service import _expire_cached_session, release_seats

logger = logging.getLogger(__name__)
MIN_UNPAID_BOOKING_CLEANUP_HOURS = 24
JOBS_ADVISORY_LOCK_KEY = 918273645
_JOBS_THREAD_LOCK = threading.Lock()


@contextmanager
def try_advisory_job_lock(
    eng: Any, *, lock_key: int = JOBS_ADVISORY_LOCK_KEY
) -> Iterator[bool]:
    """Acquire an in-process lock plus a dedicated Postgres advisory lock connection.

    Holding pg_try_advisory_xact_lock on a dedicated connection's transaction keeps the lock alive
    across intermediate db.commit() calls on the caller's work session, while auto-releasing safely
    on PgBouncer transaction pooling when the context exits.
    """
    if not _JOBS_THREAD_LOCK.acquire(blocking=False):
        yield False
        return
    try:
        if eng is not None and eng.dialect.name == "postgresql":
            with eng.connect() as lock_conn:
                with lock_conn.begin():
                    try:
                        lock_conn.exec_driver_sql(
                            "SET LOCAL idle_in_transaction_session_timeout = '300s'"
                        )
                    except Exception:
                        pass
                    acquired = lock_conn.execute(
                        text("SELECT pg_try_advisory_xact_lock(:k)"),
                        {"k": lock_key},
                    ).scalar()
                    if not acquired:
                        yield False
                        return
                    yield True
                    return
        yield True
    finally:
        _JOBS_THREAD_LOCK.release()


def expire_booking_if_past_hold(db: Session, booking: Booking) -> bool:
    """Atomically expire a single pending booking if its hold_expires_at has passed."""
    now = utc_now()
    if booking.status != "pending" or ensure_utc(booking.hold_expires_at) > now:
        return False
    assert_booking_transition(booking.status, "expired")
    claim = db.execute(
        update(Booking)
        .where(
            Booking.id == booking.id,
            Booking.status == "pending",
            Booking.hold_expires_at <= now,
        )
        .values(status="expired", updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        db.refresh(booking)
        return False
    db.refresh(booking)
    release_seats(db, booking.session_id, booking.guest_count)

    pending_payments = (
        db.query(Payment)
        .filter(Payment.booking_id == booking.id, Payment.status == "pending")
        .all()
    )
    for pay in pending_payments:
        pay.status = "failed"

    enqueue_event(
        db,
        topic="booking.expired",
        payload={"booking_id": booking.id, "booking_code": booking.code, "user_id": booking.user_id},
    )
    db.flush()
    return True


def expire_bookings_in_list(db: Session, bookings: list[Booking]) -> int:
    """Expire only overdue pending bookings already fetched for a user/provider read path.

    Avoids full-table scans and writes on normal reads when no fetched hold is overdue.
    """
    if not bookings:
        return 0
    now = utc_now()
    expired_count = 0
    for b in bookings:
        if b.status == "pending" and ensure_utc(b.hold_expires_at) <= now:
            if expire_booking_if_past_hold(db, b):
                expired_count += 1
    if expired_count:
        db.flush()
    return expired_count


def sweep_expired_holds(db: Session, *, batch_size: int = 200) -> int:
    """Atomically expire pending bookings past hold_expires_at in bounded set-based SQL batches."""
    now = utc_now()
    limit = max(1, int(batch_size))
    cand_stmt = (
        select(Booking.id)
        .where(Booking.status == "pending", Booking.hold_expires_at <= now)
        .order_by(Booking.hold_expires_at.asc())
        .limit(limit)
    )
    if db.get_bind().dialect.name == "postgresql":
        cand_stmt = cand_stmt.with_for_update(skip_locked=True)
    cand_ids = [row[0] for row in db.execute(cand_stmt).all()]
    if not cand_ids:
        return 0

    claimed_rows = db.execute(
        update(Booking)
        .where(
            Booking.id.in_(cand_ids),
            Booking.status == "pending",
            Booking.hold_expires_at <= now,
        )
        .values(status="expired", updated_at=now)
        .returning(
            Booking.id,
            Booking.session_id,
            Booking.guest_count,
            Booking.code,
            Booking.user_id,
        )
        .execution_options(synchronize_session=False)
    ).all()
    if not claimed_rows:
        return 0

    claimed_ids: list[str] = []
    seats_by_session: dict[str, int] = defaultdict(int)
    for bid, sid, guests, _bcode, _uid in claimed_rows:
        claimed_ids.append(bid)
        key = db.identity_key(Booking, (bid,))
        cached = db.identity_map.get(key)
        if cached is not None:
            db.expire(cached)
        if sid and guests and guests > 0:
            seats_by_session[sid] += int(guests)

    if seats_by_session:
        rel_expr = case(seats_by_session, value=TourSession.id, else_=0)
        new_booked = case(
            (TourSession.booked_count > rel_expr, TourSession.booked_count - rel_expr),
            else_=0,
        )
        db.execute(
            update(TourSession)
            .where(TourSession.id.in_(list(seats_by_session.keys())))
            .values(
                booked_count=new_booked,
                status=case(
                    (
                        (TourSession.status == "full") & (new_booked < TourSession.capacity),
                        "open",
                    ),
                    else_=TourSession.status,
                ),
                updated_at=now,
            )
            .execution_options(synchronize_session=False, skip_catalog_invalidation=True)
        )
        for sid in seats_by_session:
            _expire_cached_session(db, sid)

    db.execute(
        update(Payment)
        .where(Payment.booking_id.in_(claimed_ids), Payment.status == "pending")
        .values(status="failed", updated_at=now)
        .execution_options(synchronize_session=False)
    )

    corr_id = get_correlation_id()
    outbox_rows = [
        {
            "id": str(uuid.uuid4()),
            "topic": "booking.expired",
            "payload": {"booking_id": bid, "booking_code": bcode, "user_id": uid},
            "correlation_id": corr_id,
            "retry_count": 0,
            "created_at": now,
        }
        for bid, _sid, _guests, bcode, uid in claimed_rows
    ]
    db.execute(insert(OutboxEvent).values(outbox_rows))
    db.flush()
    return len(claimed_rows)


def cleanup_stale_unpaid_bookings(
    db: Session,
    *,
    older_than_hours: int | None = None,
    actor_id: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    batch_size: int = 200,
) -> dict[str, Any]:
    """Automatically purge abandoned unpaid expired/cancelled bookings with zero financial/audit records.

    Strictly preserves ANY booking that was paid, has a refund (including late_payment),
    has a review, or has a passport stamp. Uses set-based SQL to avoid N+1 & CCCD decryption.
    """
    retention_hours = (
        max(
            MIN_UNPAID_BOOKING_CLEANUP_HOURS,
            int(get_config_value(db, "unpaid_booking_cleanup_hours", MIN_UNPAID_BOOKING_CLEANUP_HOURS)),
        )
        if older_than_hours is None
        else max(MIN_UNPAID_BOOKING_CLEANUP_HOURS, int(older_than_hours))
    )
    cutoff = utc_now() - timedelta(hours=retention_hours)
    rows = db.execute(
        select(Booking.id, Booking.code)
        .where(
            Booking.status.in_(["expired", "cancelled"]),
            Booking.paid_at.is_(None),
            Booking.refund_amount == 0,
            Booking.updated_at <= cutoff,
            Booking.hold_expires_at <= cutoff,
            ~exists(
                select(1).where(
                    Payment.booking_id == Booking.id,
                    Payment.status.in_(["paid", "refunded", "partially_refunded"]),
                )
            ),
            ~exists(select(1).where(Refund.booking_id == Booking.id)),
            ~exists(select(1).where(Review.booking_id == Booking.id)),
            ~exists(select(1).where(PassportStamp.booking_id == Booking.id)),
        )
        .order_by(Booking.updated_at.asc())
        .limit(max(1, int(batch_size)))
    ).all()

    cleaned_codes: list[str] = []
    if rows:
        del_ids = [row[0] for row in rows]
        cleaned_codes = [row[1] for row in rows]
        db.execute(
            delete(Payment)
            .where(Payment.booking_id.in_(del_ids))
            .execution_options(synchronize_session=False)
        )
        db.execute(
            delete(Booking)
            .where(Booking.id.in_(del_ids))
            .execution_options(synchronize_session=False)
        )
        for bid in del_ids:
            key = db.identity_key(Booking, (bid,))
            cached = db.identity_map.get(key)
            if cached is not None:
                db.expunge(cached)

    if cleaned_codes:
        write_audit_log(
            db,
            actor_id=actor_id,
            action="ADMIN_CLEANUP_UNPAID_BOOKINGS" if actor_id else "AUTO_CLEANUP_UNPAID_BOOKINGS",
            entity_type="booking",
            new_value={
                "cleaned_count": len(cleaned_codes),
                "older_than_hours": retention_hours,
                "booking_codes": cleaned_codes[:50],
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        db.flush()

    return {
        "cleaned_bookings": len(cleaned_codes),
        "cleaned_codes": cleaned_codes,
        "retention_hours": retention_hours,
    }


def update_session_lifecycle(db: Session) -> dict[str, int]:
    """Close started sessions, mark no_show after end_at + checkin_grace, mark done when settled."""
    now = utc_now()
    checkin_grace = timedelta(minutes=int(get_config_value(db, "checkin_grace_minutes", 60)))
    closed_cnt = 0
    no_show_cnt = 0
    done_cnt = 0

    to_close = (
        db.query(TourSession)
        .filter(TourSession.status.in_(["open", "full"]), TourSession.start_at <= now)
        .all()
    )
    for sess in to_close:
        sess.status = "closed"
        closed_cnt += 1

    # Mark confirmed bookings not checked in after session end_at + checkin_grace as no_show,
    # excluding already-done historical sessions and using O(1) batched SQL queries.
    ended_sessions = (
        db.query(TourSession)
        .filter(
            TourSession.end_at < now,
            TourSession.status.notin_(["cancelled", "done"]),
        )
        .all()
    )
    eligible_sessions = [
        sess for sess in ended_sessions if ensure_utc(sess.end_at) + checkin_grace < now
    ]
    cutoff = now - timedelta(hours=24)
    if eligible_sessions:
        eligible_ids = [sess.id for sess in eligible_sessions]
        claim = db.execute(
            update(Booking)
            .where(
                Booking.session_id.in_(eligible_ids),
                Booking.status == "confirmed",
            )
            .values(status="no_show", updated_at=now)
            .execution_options(synchronize_session="fetch")
        )
        no_show_cnt = int(claim.rowcount or 0)

        # A provider who forgets to press "complete" must not leave the guest without a stamp.
        overdue_ids = [s.id for s in eligible_sessions if ensure_utc(s.end_at) < cutoff]
        if overdue_ids:
            for booking in (
                db.query(Booking)
                .filter(Booking.session_id.in_(overdue_ids), Booking.status == "checked_in")
                .all()
            ):
                claimed = db.execute(
                    update(Booking)
                    .where(Booking.id == booking.id, Booking.status == "checked_in")
                    .values(status="completed", completed_at=now, updated_at=now)
                    .execution_options(synchronize_session="fetch")
                )
                if claimed.rowcount == 1:
                    enqueue_event(
                        db,
                        topic="booking.completed",
                        payload={
                            "booking_id": booking.id,
                            "booking_code": booking.code,
                            "user_id": booking.user_id,
                            "provider_id": booking.provider_id,
                            "tour_id": booking.tour_id,
                        },
                    )

        closed_eligible = [sess for sess in eligible_sessions if sess.status == "closed"]
        if closed_eligible:
            closed_ids = [sess.id for sess in closed_eligible]
            sessions_with_active = {
                row[0]
                for row in db.query(Booking.session_id)
                .filter(
                    Booking.session_id.in_(closed_ids),
                    Booking.status.in_(["pending", "confirmed", "checked_in"]),
                )
                .distinct()
                .all()
            }
            for sess in closed_eligible:
                if sess.id not in sessions_with_active:
                    sess.status = "done"
                    done_cnt += 1

    # Also settle historical bookings via snapshot slot_end_at (e.g. after their TourSession was rescheduled).
    snap_no_show = db.execute(
        update(Booking)
        .where(
            Booking.status == "confirmed",
            Booking.slot_end_at.is_not(None),
            Booking.slot_end_at < now - checkin_grace,
        )
        .values(status="no_show", updated_at=now)
        .execution_options(synchronize_session="fetch")
    )
    no_show_cnt += int(snap_no_show.rowcount or 0)

    for booking in (
        db.query(Booking)
        .filter(
            Booking.status == "checked_in",
            Booking.slot_end_at.is_not(None),
            Booking.slot_end_at < cutoff,
        )
        .all()
    ):
        claimed = db.execute(
            update(Booking)
            .where(Booking.id == booking.id, Booking.status == "checked_in")
            .values(status="completed", completed_at=now, updated_at=now)
            .execution_options(synchronize_session="fetch")
        )
        if claimed.rowcount == 1:
            enqueue_event(
                db,
                topic="booking.completed",
                payload={
                    "booking_id": booking.id,
                    "booking_code": booking.code,
                    "user_id": booking.user_id,
                    "provider_id": booking.provider_id,
                    "tour_id": booking.tour_id,
                },
            )

    db.flush()
    return {"closed": closed_cnt, "no_show": no_show_cnt, "done": done_cnt}


def run_all_jobs(db: Session) -> dict[str, Any]:
    purged_rejected = purge_expired_rejected_tours(db)
    expired = sweep_expired_holds(db)
    cleanup_res = cleanup_stale_unpaid_bookings(db)
    lifecycle = update_session_lifecycle(db)
    completed_refunds = process_approved_refunds(db)
    if completed_refunds:
        finalize_completed_refunds(db, completed_refunds)
    rankings_refreshed = refresh_rankings_if_stale(db)
    relayed = relay_pending_events(db)
    dispatched = dispatch_due_notifications(db)
    db.commit()
    try:
        embeddings_refreshed = refresh_tour_embeddings(db, limit=50)
    except Exception as exc:
        logger.warning("tour embeddings refresh failed: %s", exc)
        db.rollback()
        embeddings_refreshed = 0
    return {
        "rejected_tours_purged": purged_rejected,
        "expired_holds": expired,
        "unpaid_bookings_cleaned": cleanup_res["cleaned_bookings"],
        "sessions_closed": lifecycle["closed"],
        "bookings_no_show": lifecycle["no_show"],
        "sessions_done": lifecycle["done"],
        "refunds_processed": len(completed_refunds),
        "rankings_refreshed": rankings_refreshed,
        "outbox_relayed": relayed,
        "notifications_sent": dispatched,
        "tour_embeddings_refreshed": embeddings_refreshed,
    }
