"""Safe tour deletion cascade and auto-purge helper for rejected tours."""

from datetime import timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from src.ai.models import TourEmbedding
from src.audit.service import write_audit_log
from src.booking.models import Booking
from src.common.models import get_config_value
from src.common.time_utils import ensure_utc, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.passport.models import PassportStamp, Review
from src.payment.models import Payment, Refund

from .models import Tour, TourRevision, TourSession, Wishlist, ensure_tour_schema
from .service import release_seats


def _cancel_active_bookings_for_sessions(
    db: Session,
    active_bookings: list[Booking],
    sessions: list[TourSession],
    *,
    actor_id: str | None,
    refund_notes: str,
    cancelled_reason: str,
    include_confirmed: bool = True,
    lock_sessions: bool = False,
) -> int:
    now = utc_now()
    checkin_grace = timedelta(minutes=int(get_config_value(db, "checkin_grace_minutes", 60)))
    cancelled_bookings = 0
    session_map = {s.id: s for s in sessions}

    for bk in active_bookings:
        sess = session_map.get(bk.session_id)
        rescheduled_forward = (
            sess is not None
            and bk.slot_start_at is not None
            and ensure_utc(sess.start_at) > ensure_utc(bk.slot_start_at)
        )
        eff_end = (
            bk.slot_end_at
            if (rescheduled_forward or sess is None) and bk.slot_end_at is not None
            else (sess.end_at if sess is not None else None)
        )
        on_live_cycle = sess is not None and not rescheduled_forward
        if bk.status == "pending":
            claim = db.execute(
                update(Booking)
                .where(Booking.id == bk.id, Booking.status == "pending")
                .values(
                    status="cancelled",
                    cancelled_reason=cancelled_reason,
                    cancelled_by=actor_id,
                    cancelled_at=now,
                    updated_at=now,
                )
                .execution_options(synchronize_session=False)
            )
            if claim.rowcount != 1:
                continue
            db.refresh(bk)
            if on_live_cycle:
                release_seats(db, bk.session_id, bk.guest_count)
            pending_pay = (
                db.query(Payment)
                .filter(Payment.booking_id == bk.id, Payment.status == "pending")
                .first()
            )
            if pending_pay:
                pending_pay.status = "failed"
            cancelled_bookings += 1
        elif (
            include_confirmed
            and bk.status == "confirmed"
            and (eff_end is None or ensure_utc(eff_end) + checkin_grace >= now)
        ):
            claim = db.execute(
                update(Booking)
                .where(Booking.id == bk.id, Booking.status == "confirmed")
                .values(
                    status="cancelled",
                    cancelled_reason=cancelled_reason,
                    cancelled_by=actor_id,
                    cancelled_at=now,
                    refund_amount=bk.total_price,
                    updated_at=now,
                )
                .execution_options(synchronize_session=False)
            )
            if claim.rowcount != 1:
                continue
            db.refresh(bk)
            if on_live_cycle:
                release_seats(db, bk.session_id, bk.guest_count)
            paid_pay = (
                db.query(Payment)
                .filter(Payment.booking_id == bk.id, Payment.status == "paid")
                .first()
            )
            existing_ref = (
                db.query(Refund)
                .filter(Refund.booking_id == bk.id, Refund.status != "rejected")
                .first()
            )
            if not existing_ref and bk.total_price > 0:
                db.add(
                    Refund(
                        booking_id=bk.id,
                        payment_id=paid_pay.id if paid_pay else None,
                        amount=bk.total_price,
                        reason="provider_cancel",
                        status="pending",
                        requested_by=None,
                        notes=refund_notes,
                    )
                )
            enqueue_event(
                db,
                topic="booking.cancelled",
                payload={
                    "booking_id": bk.id,
                    "booking_code": bk.code,
                    "user_id": bk.user_id,
                },
            )
            cancelled_bookings += 1

    if lock_sessions:
        for sess in sessions:
            if sess.status in ("open", "full") or ensure_utc(sess.start_at) > now:
                sess.is_locked = True
                if sess.status in ("open", "full"):
                    sess.status = "cancelled"

    if cancelled_bookings > 0:
        relay_pending_events(db)
    db.flush()
    return cancelled_bookings


def cancel_tour_active_bookings(
    db: Session,
    tour: Tour,
    *,
    actor_id: str | None,
    reason: str,
    cancelled_reason: str,
    include_confirmed: bool = True,
    lock_sessions: bool = False,
) -> int:
    """Cancel active bookings on a deactivated tour, refunding future/in-grace confirmed bookings when enabled."""
    sessions = db.query(TourSession).filter(TourSession.tour_id == tour.id).all()
    statuses = ["pending", "confirmed"] if include_confirmed else ["pending"]
    active_bookings = (
        db.query(Booking)
        .filter(
            Booking.tour_id == tour.id,
            Booking.status.in_(statuses),
        )
        .all()
    )
    return _cancel_active_bookings_for_sessions(
        db,
        active_bookings,
        sessions,
        actor_id=actor_id,
        refund_notes=f"Tour '{tour.title}': {reason}",
        cancelled_reason=cancelled_reason,
        include_confirmed=include_confirmed,
        lock_sessions=lock_sessions,
    )


def cancel_provider_active_bookings(
    db: Session,
    provider_id: str,
    *,
    actor_id: str | None,
    reason: str,
    cancelled_reason: str,
    lock_sessions: bool = False,
) -> int:
    """Cancel all pending and future/in-grace confirmed bookings for a locked/deleted provider with 100% refunds."""
    sessions = (
        db.query(TourSession)
        .join(Tour, Tour.id == TourSession.tour_id)
        .filter(Tour.provider_id == provider_id)
        .all()
    )
    active_bookings = (
        db.query(Booking)
        .filter(
            Booking.provider_id == provider_id,
            Booking.status.in_(["pending", "confirmed"]),
        )
        .all()
    )
    return _cancel_active_bookings_for_sessions(
        db,
        active_bookings,
        sessions,
        actor_id=actor_id,
        refund_notes=reason,
        cancelled_reason=cancelled_reason,
        include_confirmed=True,
        lock_sessions=lock_sessions,
    )


def delete_tour_cascade(
    db: Session,
    tour: Tour,
    *,
    actor_id: str | None,
    reason: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    """Cancel active bookings (refunding future paid ones), clean side tables, and hard/soft delete tour."""
    now = utc_now()
    old_status = tour.status
    old_title = tour.title
    provider_id = tour.provider_id

    cancelled_bookings = cancel_tour_active_bookings(
        db,
        tour,
        actor_id=actor_id,
        reason=f"Tour đã bị xóa: {reason}",
        cancelled_reason="tour_deleted",
        include_confirmed=True,
        lock_sessions=False,
    )
    sessions = db.query(TourSession).filter(TourSession.tour_id == tour.id).all()

    db.query(TourEmbedding).filter(TourEmbedding.tour_id == tour.id).delete()
    db.query(Wishlist).filter(Wishlist.tour_id == tour.id).delete()
    db.query(TourRevision).filter(TourRevision.tour_id == tour.id).delete()

    has_history = (
        db.query(Booking.id).filter(Booking.tour_id == tour.id).first() is not None
        or db.query(Review.id).filter(Review.tour_id == tour.id).first() is not None
        or db.query(PassportStamp.id).filter(PassportStamp.tour_id == tour.id).first() is not None
    )

    if not has_history:
        db.query(TourSession).filter(TourSession.tour_id == tour.id).delete()
        db.delete(tour)
        hard_deleted = True
    else:
        for sess in sessions:
            if sess.status in ("open", "full") or ensure_utc(sess.start_at) > now:
                sess.is_locked = True
                if sess.status in ("open", "full"):
                    sess.status = "cancelled"
        tour.status = "deleted"
        tour.is_active = False
        tour.auto_delete_at = None
        tour.deleted_at = now
        hard_deleted = False

    write_audit_log(
        db,
        actor_id=actor_id,
        action="DELETE",
        entity_type="tour",
        entity_id=tour.id,
        old_value={
            "title": old_title,
            "status": old_status,
            "provider_id": provider_id,
        },
        new_value={
            "hard_deleted": hard_deleted,
            "reason": reason,
            "cancelled_bookings": cancelled_bookings,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.flush()
    return {
        "tour_id": tour.id,
        "hard_deleted": hard_deleted,
        "cancelled_bookings": cancelled_bookings,
    }


def purge_expired_rejected_tours(db: Session) -> int:
    """Purge all rejected tours whose 10-second auto_delete_at deadline has elapsed."""
    ensure_tour_schema(db.get_bind())
    now = utc_now()
    expired = (
        db.query(Tour)
        .filter(
            Tour.status == "rejected",
            Tour.auto_delete_at.is_not(None),
            Tour.auto_delete_at <= now,
        )
        .all()
    )
    if not expired:
        return 0
    count = 0
    for tour in expired:
        delete_tour_cascade(
            db,
            tour,
            actor_id=None,
            reason="Tự động xóa sau 10 giây do bị từ chối kiểm duyệt.",
        )
        count += 1
    db.commit()
    return count
