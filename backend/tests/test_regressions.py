"""Regression tests for bugs found in the Dec-2026 review (started-slot booking, late FAILED webhook, config validation)."""
from datetime import timedelta

from src.auth.models import User
from src.booking.models import Booking
from src.common.time_utils import utc_now
from src.payment.models import Payment
from src.tour.models import Provider, TourSession
from tests.conftest import login_admin, login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
CCCD = "001201012345"


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


def _customer(pub):
    return _h(login_public(pub, "0901234567", "password123")["access_token"])


def _book(pub, h, slot, key):
    return pub.post(
        "/api/v1/bookings",
        headers={**h, "Idempotency-Key": key},
        json={
            "tour_id": TOUR_1, "slot_id": slot, "guests": 1,
            "visitor_name": "Nguyễn Minh Anh", "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )


def test_cannot_book_a_slot_that_has_already_started(test_env):
    """Slot still 'open' (scheduler has not closed it yet) but start_at is in the past."""
    pub = test_env["public"]
    with test_env["SessionLocal"]() as s:
        slot = s.get(TourSession, "slot-3")
        slot.start_at = utc_now() - timedelta(minutes=10)
        slot.end_at = slot.start_at + timedelta(hours=2)
        assert slot.status == "open"
        s.commit()
    res = _book(pub, _customer(pub), "slot-3", "past-1")
    assert res.status_code == 409, res.text


def test_failed_webhook_after_paid_does_not_unpay_a_confirmed_booking(test_env):
    pub = test_env["public"]
    h = _customer(pub)
    res = _book(pub, h, "slot-3", "wh-1")
    assert res.status_code == 201, res.text
    order_ref = res.json()["booking"]["order_ref"]
    bid = res.json()["booking"]["id"]
    ok = pub.post(f"/api/v1/dev/mock-gateway/{order_ref}/complete?status=PAID")
    assert ok.status_code == 200, ok.text
    pub.post(f"/api/v1/dev/mock-gateway/{order_ref}/complete?status=FAILED")
    with test_env["SessionLocal"]() as s:
        assert s.get(Booking, bid).status == "confirmed"
        pay = s.query(Payment).filter(Payment.booking_id == bid).one()
        assert pay.status == "paid"


def test_invalid_system_config_values_are_rejected(test_env):
    adm = test_env["admin"]
    tok = login_admin(adm, "superadmin1@disansong.vn", "Admin@123456")["access_token"]
    h = _h(tok)
    for key, bad in [
        ("booking_hold_minutes", "abc"),
        ("booking_hold_minutes", 0),
        ("booking_max_pending_holds_per_user", -1),
        ("refund_large_threshold_vnd", "lots"),
        ("default_commission_rate", 150),
    ]:
        r = adm.patch("/api/v1/admin/config", headers=h, json={"key": key, "value": bad, "reason": "test"})
        assert r.status_code == 422, (key, bad, r.status_code, r.text)
    ok = adm.patch("/api/v1/admin/config", headers=h, json={"key": "booking_hold_minutes", "value": 20, "reason": "test"})
    assert ok.status_code == 200, ok.text
