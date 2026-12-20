import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from src.ai.search import refresh_tour_embeddings
from src.booking.models import Booking
from src.booking.state_machine import assert_booking_transition
from src.common.models import get_config_value
from src.common.time_utils import ensure_utc, utc_now
from src.notification.service import dispatch_due_notifications
from src.outbox.service import enqueue_event, relay_pending_events
from src.payment.models import Payment
from src.passport.service import refresh_rankings_if_stale
from src.payment.service import finalize_completed_refunds, process_approved_refunds
from src.tour.deletion import purge_expired_rejected_tours
from src.tour.models import TourSession
from src.tour.service import release_seats

logger = logging.getLogger(__name__)


def sweep_expired_holds(db: Session) -> int:
    """Fix Bug #3: Atomically expire pending bookings past hold_expires_at and release seats."""
    now = utc_now()
    candidates = (
        db.query(Booking)
        .filter(Booking.status == "pending", Booking.hold_expires_at < now)
        .all()
    )
    expired_count = 0
    for b in candidates:
        assert_booking_transition(b.status, "expired")
        claim = db.execute(
            update(Booking)
            .where(
                Booking.id == b.id,
                Booking.status == "pending",
                Booking.hold_expires_at < now,
            )
            .values(status="expired", updated_at=now)
            .execution_options(synchronize_session=False)
        )
        if claim.rowcount != 1:
            continue
        db.refresh(b)
        release_seats(db, b.session_id, b.guest_count)

        pending_pay = (
            db.query(Payment)
            .filter(Payment.booking_id == b.id, Payment.status == "pending")
            .first()
        )
        if pending_pay:
            pending_pay.status = "failed"

        enqueue_event(
            db,
            topic="booking.expired",
            payload={"booking_id": b.id, "booking_code": b.code, "user_id": b.user_id},
        )
        expired_count += 1
    if expired_count:
        db.flush()
    return expired_count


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

    # Mark confirmed bookings not checked in after session end_at + checkin_grace as no_show
    ended_sessions = (
        db.query(TourSession)
        .filter(TourSession.end_at < now, TourSession.status != "cancelled")
        .all()
    )
    for sess in ended_sessions:
        if ensure_utc(sess.end_at) + checkin_grace >= now:
            continue
        unattended = (
            db.query(Booking)
            .filter(Booking.session_id == sess.id, Booking.status == "confirmed")
            .all()
        )
        for b in unattended:
            claim = db.execute(
                update(Booking)
                .where(Booking.id == b.id, Booking.status == "confirmed")
                .values(status="no_show", updated_at=now)
                .execution_options(synchronize_session=False)
            )
            if claim.rowcount == 1:
                db.refresh(b)
                no_show_cnt += 1

        if sess.status == "closed":
            active_left = (
                db.query(Booking)
                .filter(
                    Booking.session_id == sess.id,
                    Booking.status.in_(["pending", "confirmed", "checked_in"]),
                )
                .count()
            )
            if active_left == 0:
                sess.status = "done"
                done_cnt += 1

    db.flush()
    return {"closed": closed_cnt, "no_show": no_show_cnt, "done": done_cnt}


def run_all_jobs(db: Session) -> dict[str, Any]:
    purged_rejected = purge_expired_rejected_tours(db)
    expired = sweep_expired_holds(db)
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
        "sessions_closed": lifecycle["closed"],
        "bookings_no_show": lifecycle["no_show"],
        "sessions_done": lifecycle["done"],
        "refunds_processed": len(completed_refunds),
        "rankings_refreshed": rankings_refreshed,
        "outbox_relayed": relayed,
        "notifications_sent": dispatched,
        "tour_embeddings_refreshed": embeddings_refreshed,
    }
