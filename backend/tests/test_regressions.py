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
    tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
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


def test_demo_pay_owner_idempotent_staging_and_guards(test_env, monkeypatch):
    from src.booking import router as booking_router
    from src.common.config import Settings

    pub = test_env["public"]
    h_owner = _customer(pub)
    h_other = _h(login_public(pub, "thuha@example.vn", "password123")["access_token"])

    res = _book(pub, h_owner, "slot-3", "demo-pay-1")
    assert res.status_code == 201, res.text
    bid = res.json()["booking"]["id"]

    # Another customer cannot demo-pay someone else's booking
    r_other = pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=h_other)
    assert r_other.status_code == 403
    assert r_other.json()["code"] == "NOT_OWNER"

    # Staging with mock gateway allows demo-pay
    staging_mock = Settings(
        _env_file=None,
        APP_ENV="staging",
        PAYMENT_GATEWAY="mock",
        JWT_SECRET_KEY="a" * 32,
        ADMIN_JWT_SECRET_KEY="b" * 32,
        REFUND_PREVIEW_SECRET="c" * 32,
        MOCK_GATEWAY_SECRET="d" * 32,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM="test-pem",
    )
    monkeypatch.setattr(booking_router, "get_settings", lambda: staging_mock)
    # Also ensure payment adapter uses mock in this test context
    from src.payment import adapter as pay_adapter

    monkeypatch.setattr(pay_adapter, "get_settings", lambda: staging_mock)
    r_pay = pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=h_owner)
    assert r_pay.status_code == 200, r_pay.text
    body = r_pay.json()
    assert body["outcome"] == "confirmed"
    assert body["booking"]["status"] == "confirmed"
    assert body["booking"]["checkin_token"]

    # Idempotent on repeat call
    r_repeat = pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=h_owner)
    assert r_repeat.status_code == 200, r_repeat.text
    assert r_repeat.json()["outcome"] == "confirmed"
    assert r_repeat.json()["booking"]["status"] == "confirmed"

    # Blocked when PAYMENT_GATEWAY != mock
    staging_momo = staging_mock.model_copy(update={"PAYMENT_GATEWAY": "momo"})
    monkeypatch.setattr(booking_router, "get_settings", lambda: staging_momo)
    assert pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=h_owner).status_code == 404

    # Blocked when APP_ENV == production
    prod_like = staging_mock.model_copy(update={"APP_ENV": "production", "PAYMENT_GATEWAY": "momo"})
    monkeypatch.setattr(booking_router, "get_settings", lambda: prod_like)
    assert pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=h_owner).status_code == 404
