"""Regression tests for the flaws L-01..L-05, BM-02..BM-05 found in the review."""
from datetime import timedelta
import warnings

import pytest
from sqlalchemy import event

from src.booking.models import Booking
from src.common.config import Settings
from src.common.time_utils import ensure_utc, utc_now
from src.notification.models import Notification
from src.passport.models import PassportStamp
from src.payment.models import Payment, PaymentWebhookEvent, Refund
from src.scheduler.jobs import run_all_jobs
from src.tour.models import TourSession
from tests.conftest import login_admin, login_public

TOUR = "b0000000-0000-4000-8000-000000000001"


def _book(env, key):
    pub = env["public"]
    c = login_public(pub, "0901234567", "password123")
    h = {"Authorization": f"Bearer {c['access_token']}"}
    r = pub.post("/api/v1/bookings", headers={**h, "Idempotency-Key": key}, json={
        "tour_id": TOUR, "slot_id": "slot-1", "guests": 1, "visitor_name": "Test User",
        "visitor_cccd": "001201012345", "visitor_phone": "0901234567"})
    assert r.status_code == 201, r.text
    return pub, h, r.json()["booking"]


def _pay(pub, bk, status="PAID"):
    return pub.post(f"/api/v1/dev/mock-gateway/{bk['order_ref']}/complete?status={status}").json()


def _move_session(db, hours_ago):
    s = db.get(TourSession, "slot-1")
    s.start_at = utc_now() - timedelta(hours=hours_ago + 2)
    s.end_at = utc_now() - timedelta(hours=hours_ago)


def _reminder(db, bk):
    return db.query(Notification).filter(
        Notification.dedupe_key == f"booking:{bk['id']}:reminder_24h:email").first()


def test_l01_tour_edit_keeps_public_404_but_does_not_break_in_flight_payment(test_env):
    pub, _, bk = _book(test_env, "l01")
    p = login_public(pub, "0987654321", "provider123")
    r = pub.patch(f"/api/v1/provider/tours/{TOUR}", headers={"Authorization": f"Bearer {p['access_token']}"},
                  json={"title": "Sua mot loi chinh ta"})
    assert r.status_code == 200
    assert pub.get(f"/api/v1/tours/{TOUR}").status_code == 404
    assert _pay(pub, bk)["outcome"] == "confirmed"


def test_l02_paid_after_customer_cancel_is_not_blamed_on_provider(test_env):
    pub, h, bk = _book(test_env, "l02")
    pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h)
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).one().reason == "customer"


def test_l02_admin_suspended_then_reinstated_does_not_blame_customer(test_env):
    pub, _, bk = _book(test_env, "l02-susp")
    adm = test_env["admin"]
    a_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    ah = {"Authorization": f"Bearer {a_tok}"}
    assert adm.patch(f"/api/v1/admin/tours/{TOUR}/moderate", headers=ah,
                     json={"action": "suspend", "notes": "tạm khóa"}).status_code == 200
    assert adm.patch(f"/api/v1/admin/tours/{TOUR}/moderate", headers=ah,
                     json={"action": "reinstate", "notes": "mở lại"}).status_code == 200
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).one().reason == "provider_cancel"


def test_l02_customer_cancel_before_tour_deactivated_still_attributed_to_customer(test_env):
    pub, h, bk = _book(test_env, "l02-deact")
    assert pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h).status_code == 200
    p_tok = login_public(pub, "0987654321", "provider123")["access_token"]
    assert pub.post(f"/api/v1/provider/tours/{TOUR}/toggle-active",
                    headers={"Authorization": f"Bearer {p_tok}"}).status_code == 200
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).one().reason == "customer"


def test_l03_reminder_dropped_after_cancel(test_env):
    pub, h, bk = _book(test_env, "l03a")
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        assert _reminder(db, bk) is not None
    pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h)
    # Dropped immediately via outbox relay (before run_all_jobs even runs)
    with test_env["SessionLocal"]() as db:
        assert _reminder(db, bk) is None


def test_l03_reminder_follows_reschedule_immediately_including_short_notice_rearm(test_env):
    pub, h, bk = _book(test_env, "l03-resched")
    # Put slot-1 only 10h ahead so reminder_24h starts as status="sent" on confirm
    with test_env["SessionLocal"]() as db:
        s1 = db.get(TourSession, "slot-1")
        s1.start_at = utc_now() + timedelta(hours=10)
        s1.end_at = s1.start_at + timedelta(hours=2)
        far_start = utc_now() + timedelta(days=40)
        db.add(TourSession(
            id="slot-far-40d",
            tour_id=TOUR,
            date=far_start.strftime("%Y-%m-%d"),
            start_time="09:00",
            start_at=far_start,
            end_at=far_start + timedelta(hours=2),
            capacity=5,
            booked_count=0,
            status="open",
            is_locked=False,
        ))
        db.commit()
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        r_before = _reminder(db, bk)
        assert r_before is not None and r_before.status == "sent"

    res = pub.post(f"/api/v1/bookings/{bk['id']}/reschedule", headers=h, json={"new_slot_id": "slot-far-40d"})
    assert res.status_code == 200, res.text
    # Updated & re-armed immediately without waiting for run_all_jobs
    with test_env["SessionLocal"]() as db:
        r_after = _reminder(db, bk)
        expected = ensure_utc(db.get(TourSession, "slot-far-40d").start_at) - timedelta(hours=24)
        assert r_after is not None
        assert r_after.status == "pending"
        assert r_after.sent_at is None
        assert ensure_utc(r_after.send_after) == expected


def test_l03_reminder_follows_new_session_time_and_sync_is_batched_null_safe(test_env):
    pub, _, bk = _book(test_env, "l03b")
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        s = db.get(TourSession, "slot-1")
        s.start_at += timedelta(days=40)
        s.end_at += timedelta(days=40)
        uid = db.get(Booking, bk["id"]).user_id
        # Add malformed reminder without booking_id to ensure zero SAWarning & clean drop
        db.add(Notification(
            user_id=uid,
            channel="email",
            template_key="reminder_24h",
            dedupe_key="malformed:reminder_24h:null",
            payload={},
            status="pending",
            send_after=utc_now() + timedelta(days=2),
        ))
        db.commit()

        from src.notification.service import _sync_pending_reminders

        sql_count = {"n": 0}

        def _count(*_args):
            sql_count["n"] += 1

        event.listen(test_env["engine"], "before_cursor_execute", _count)
        try:
            with warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always")
                _sync_pending_reminders(db)
        finally:
            event.remove(test_env["engine"], "before_cursor_execute", _count)
        db.commit()

        assert not [w for w in caught if "NULL primary key" in str(w.message)]
        assert sql_count["n"] <= 6
        assert db.query(Notification).filter(Notification.dedupe_key == "malformed:reminder_24h:null").first() is None
        expected = ensure_utc(db.get(TourSession, "slot-1").start_at) - timedelta(hours=24)
        assert ensure_utc(_reminder(db, bk).send_after) == expected


def test_l04_checked_in_booking_completes_and_gets_stamp(test_env):
    pub, _, bk = _book(test_env, "l04")
    _pay(pub, bk)
    with test_env["SessionLocal"]() as db:
        b = db.get(Booking, bk["id"])
        b.status, b.checked_in_at = "checked_in", utc_now()
        _move_session(db, hours_ago=25)
        db.commit()
        run_all_jobs(db)
        db.expire_all()
        assert db.get(Booking, bk["id"]).status == "completed"
        stamp = db.query(PassportStamp).filter(PassportStamp.booking_id == bk["id"]).one()
        assert stamp.geo_verified is False  # BM-05: location is never checked
        assert PassportStamp.__table__.c.geo_verified.default.arg is False


def test_bm02_missing_app_env_fails_closed(monkeypatch):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("PAYMENT_GATEWAY", raising=False)
    with pytest.raises(ValueError):
        Settings(_env_file=None)


def test_l05_failed_payment_can_retry_with_new_payment_and_guards(test_env):
    pub, h, bk = _book(test_env, "l05")
    first_ref = bk["order_ref"]
    assert _pay(pub, bk, "FAILED")["outcome"] == "failed"

    # Failed payment no longer exposes its dead payment_url, and advertises retry capability
    after_fail = pub.get(f"/api/v1/bookings/{bk['id']}", headers=h).json()["booking"]
    assert after_fail["status"] == "pending"
    assert after_fail["payment_url"] is None
    assert after_fail["can_retry_payment"] is True

    # Retry creates a brand-new Payment row with a distinct order_ref & fresh payment_url
    retry_res = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h)
    assert retry_res.status_code == 201, retry_res.text
    retry_body = retry_res.json()
    assert retry_body["created"] is True
    second_ref = retry_body["order_ref"]
    assert second_ref and second_ref != first_ref
    assert retry_body["payment_url"] and second_ref in retry_body["payment_url"]
    assert retry_body["booking"]["can_retry_payment"] is False

    # Calling retry again while the new payment is still pending is idempotent (no duplicate row)
    retry_again = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h)
    assert retry_again.status_code == 200
    assert retry_again.json()["created"] is False
    assert retry_again.json()["order_ref"] == second_ref

    # Paying the NEW attempt succeeds and preserves history of the old failed attempt
    assert _pay(pub, retry_body["booking"], "PAID")["outcome"] == "confirmed"
    with test_env["SessionLocal"]() as db:
        payments = (
            db.query(Payment)
            .filter(Payment.booking_id == bk["id"])
            .order_by(Payment.created_at.asc())
            .all()
        )
        assert len(payments) == 2
        assert payments[0].order_ref == first_ref and payments[0].status == "failed"
        assert payments[1].order_ref == second_ref and payments[1].status == "paid"

    # Retrying an already confirmed booking is rejected
    assert pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h).status_code == 409

    # If the superseded first attempt later settles (gateway double-charge), queue a refund for it
    dup_charge = _pay(pub, bk, "PAID")
    assert dup_charge["outcome"] == "late_payment"
    with test_env["SessionLocal"]() as db:
        assert db.get(Booking, bk["id"]).status == "confirmed"
        refunds = db.query(Refund).filter(Refund.booking_id == bk["id"]).all()
        assert len(refunds) == 1
        assert refunds[0].status == "pending"
        assert refunds[0].amount == bk["total_amount"]


def test_l05_retry_payment_rejects_expired_hold_other_user_and_attempt_cap(test_env):
    from src.booking.service import MAX_PAYMENT_ATTEMPTS_PER_BOOKING

    pub, h, bk = _book(test_env, "l05-cap")
    other = login_public(pub, "0977112233", "password123")
    assert pub.post(
        f"/api/v1/bookings/{bk['id']}/retry-payment",
        headers={"Authorization": f"Bearer {other['access_token']}"},
    ).status_code == 403

    cur_bk = bk
    for _ in range(MAX_PAYMENT_ATTEMPTS_PER_BOOKING - 1):
        assert _pay(pub, cur_bk, "FAILED")["outcome"] == "failed"
        r = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h)
        assert r.status_code == 201, r.text
        cur_bk = r.json()["booking"]

    # After MAX_PAYMENT_ATTEMPTS_PER_BOOKING failed attempts, further retries are rate-limited
    assert _pay(pub, cur_bk, "FAILED")["outcome"] == "failed"
    assert pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h).status_code == 429

    # Expired hold cannot be retried
    _, h2, bk2 = _book(test_env, "l05-exp")
    assert _pay(pub, bk2, "FAILED")["outcome"] == "failed"
    with test_env["SessionLocal"]() as db:
        b2 = db.get(Booking, bk2["id"])
        b2.hold_expires_at = utc_now() - timedelta(minutes=1)
        db.commit()
    assert pub.post(f"/api/v1/bookings/{bk2['id']}/retry-payment", headers=h2).status_code == 409
    with test_env["SessionLocal"]() as db:
        assert db.get(Booking, bk2["id"]).status == "expired"


def test_bm03_unsigned_webhook_writes_nothing_and_enforces_limits(test_env):
    from src.booking.router import MAX_WEBHOOK_BODY_BYTES, WEBHOOK_INVALID_SIG_LIMIT

    pub = test_env["public"]
    # Oversized body is rejected with 413 before HMAC/DB work
    oversized = pub.post("/api/v1/payments/webhook", content=b"x" * (MAX_WEBHOOK_BODY_BYTES + 1))
    assert oversized.status_code == 413

    # Repeated invalid signatures write nothing to DB and hit 429 rate limit
    codes = [
        pub.post("/api/v1/payments/webhook", content=b'{"x":1}').status_code
        for _ in range(WEBHOOK_INVALID_SIG_LIMIT + 2)
    ]
    assert codes[0] == 401
    assert 429 in codes
    with test_env["SessionLocal"]() as db:
        assert db.query(PaymentWebhookEvent).count() == 0


def test_bm04_account_deletion_scrubs_visitor_data(test_env):
    _, _, bk = _book(test_env, "bm04")
    admin = test_env["admin"]
    a = login_admin(admin, "admin@disansong.vn", "Admin@123456")
    with test_env["SessionLocal"]() as db:
        uid = db.get(Booking, bk["id"]).user_id
    r = admin.post(f"/api/v1/admin/users/{uid}/action", headers={"Authorization": f"Bearer {a['access_token']}"},
                   json={"action": "delete", "reason": "test"})
    assert r.status_code == 200, r.text
    with test_env["SessionLocal"]() as db:
        b = db.get(Booking, bk["id"])
        assert (b.visitor_cccd, b.visitor_phone, b.visitor_email) == ("", "", None)
