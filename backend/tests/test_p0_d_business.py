"""P0 slice D: voucher once/user, check-in/complete windows, cancel/reschedule, slot validation, CCCD, stamps."""
from datetime import timedelta

import pytest

from src.auth.models import User
from src.booking.models import Booking
from src.common.time_utils import get_vn_date_str, utc_now
from src.passport.models import PassportStamp
from src.passport.service import handle_booking_completed_event
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
CCCD = "001201012345"


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


def _customer(pub):
    return _h(login_public(pub, "0901234567", "password123")["access_token"])


def _provider(test_env, pub):
    with test_env["SessionLocal"]() as s:
        phone = s.get(User, s.get(Provider, PROVIDER_1).user_id).phone
    return _h(login_public(pub, phone, "provider123")["access_token"])


def _book(pub, h, slot, key, voucher=None, cccd=CCCD):
    return pub.post(
        "/api/v1/bookings",
        headers={**h, "Idempotency-Key": key},
        json={
            "tour_id": TOUR_1, "slot_id": slot, "guests": 1,
            "visitor_name": "Nguyễn Minh Anh", "visitor_cccd": cccd,
            "visitor_phone": "0901234567", "voucher_code": voucher,
        },
    )


def _set_slot_times(test_env, slot_id, start_delta_min, duration_min=120):
    with test_env["SessionLocal"]() as s:
        slot = s.get(TourSession, slot_id)
        slot.start_at = utc_now() + timedelta(minutes=start_delta_min)
        slot.end_at = slot.start_at + timedelta(minutes=duration_min)
        s.commit()


def _booking_code(test_env, booking_id):
    with test_env["SessionLocal"]() as s:
        return s.get(Booking, booking_id).code


# ---------------- voucher: once per user ----------------
def test_disan_voucher_is_single_use_per_user_and_freed_on_cancel(test_env):
    pub, h = test_env["public"], _customer(test_env["public"])
    first = _book(pub, h, "slot-3", "v-1", voucher="DISAN10")
    assert first.status_code == 201, first.text
    assert first.json()["booking"]["voucher_code"] == "DISAN10"
    second = _book(pub, h, "slot-4", "v-2", voucher="DISAN10")
    assert second.status_code == 409 and second.json()["code"] == "VOUCHER_ALREADY_USED"
    # idempotent replay of the first request must still work
    assert _book(pub, h, "slot-3", "v-1", voucher="DISAN10").status_code in (200, 201)
    # cancelling the unpaid first booking frees the voucher
    assert pub.post(f"/api/v1/bookings/{first.json()['booking']['id']}/cancel", headers=h).status_code == 200
    assert _book(pub, h, "slot-4", "v-3", voucher="DISAN10").status_code == 201


# ---------------- check-in / complete windows ----------------
def test_checkin_only_inside_window(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    code = _booking_code(test_env, "bk-101")
    far = pub.post("/api/v1/provider/checkin", headers=prov, json={"code": code})
    assert far.status_code == 409 and far.json()["code"] == "CHECKIN_WINDOW"
    _set_slot_times(test_env, "slot-1", start_delta_min=30)  # starts in 30 min: inside the 60-min early window
    assert pub.post("/api/v1/provider/checkin", headers=prov, json={"code": code}).status_code == 200


def test_checkin_rejected_long_after_session_end(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    _set_slot_times(test_env, "slot-1", start_delta_min=-600, duration_min=120)  # ended 8h ago
    res = pub.post("/api/v1/provider/checkin", headers=prov, json={"code": _booking_code(test_env, "bk-101")})
    assert res.status_code == 409 and res.json()["code"] == "CHECKIN_WINDOW"


def test_complete_not_allowed_before_session_start(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    res = pub.post("/api/v1/provider/bookings/bk-103/complete", headers=prov, json={})  # slot-2 is days ahead
    assert res.status_code == 409 and res.json()["code"] == "COMPLETE_WINDOW"
    _set_slot_times(test_env, "slot-2", start_delta_min=-30)
    assert pub.post("/api/v1/provider/bookings/bk-103/complete", headers=prov, json={}).status_code == 200


# ---------------- stamp / geo gate ----------------
def test_stamp_only_for_checked_in_completed_booking(test_env):
    with test_env["SessionLocal"]() as s:
        b = s.get(Booking, "bk-101")  # confirmed, never checked in
        before = s.query(PassportStamp).filter(PassportStamp.booking_id == b.id).count()
        handle_booking_completed_event(
            s, {"booking_id": b.id, "user_id": b.user_id, "provider_id": b.provider_id, "tour_id": b.tour_id}
        )
        assert s.query(PassportStamp).filter(PassportStamp.booking_id == b.id).count() == before == 0


# ---------------- cancel / reschedule ----------------
def test_cannot_cancel_or_reschedule_after_session_started(test_env):
    pub, h = test_env["public"], _customer(test_env["public"])
    _set_slot_times(test_env, "slot-1", start_delta_min=-10)
    assert pub.post("/api/v1/bookings/bk-101/cancel", headers=h).status_code == 409
    res = pub.post("/api/v1/bookings/bk-101/reschedule", headers=h, json={"new_slot_id": "slot-3"})
    assert res.status_code == 409


def test_cannot_reschedule_into_a_slot_that_already_started(test_env):
    pub, h = test_env["public"], _customer(test_env["public"])
    _set_slot_times(test_env, "slot-4", start_delta_min=-5)  # still status=open until the job runs
    res = pub.post("/api/v1/bookings/bk-101/reschedule", headers=h, json={"new_slot_id": "slot-4"})
    assert res.status_code in (409, 422)
    with test_env["SessionLocal"]() as s:
        assert s.get(Booking, "bk-101").session_id == "slot-1"


def test_expired_hold_cannot_be_rescheduled(test_env):
    pub, h = test_env["public"], _customer(test_env["public"])
    bid = _book(pub, h, "slot-3", "r-1").json()["booking"]["id"]
    with test_env["SessionLocal"]() as s:
        s.get(Booking, bid).hold_expires_at = utc_now() - timedelta(minutes=1)
        s.commit()
    assert pub.post(f"/api/v1/bookings/{bid}/reschedule", headers=h, json={"new_slot_id": "slot-4"}).status_code == 409


# ---------------- slot / date validation ----------------
def _slot(pub, prov, **over):
    body = {"tour_id": TOUR_1, "date": get_vn_date_str(5), "start_time": "10:00", "capacity": 10, **over}
    return pub.post("/api/v1/provider/slots", headers=prov, json=body)


def test_slot_capacity_cannot_exceed_tour_max(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    assert _slot(pub, prov, capacity=16).status_code == 422  # tour max_capacity is 15
    assert _slot(pub, prov, capacity=15).status_code == 201
    rec = pub.post("/api/v1/provider/slots/recurring", headers=prov, json={
        "tour_id": TOUR_1, "start_date": get_vn_date_str(20), "end_date": get_vn_date_str(27),
        "weekdays": [0, 1, 2, 3, 4, 5, 6], "start_time": "08:00", "capacity": 16})
    assert rec.status_code == 422
    with test_env["SessionLocal"]() as s:
        assert s.get(Tour, TOUR_1).max_capacity == 15
    assert pub.patch("/api/v1/provider/slots/slot-3/capacity", headers=prov, json={"delta": 50}).json()["slot"]["capacity"] == 15


@pytest.mark.parametrize(
    "over",
    [
        {"date": "2026-02-31"},          # impossible calendar date (was a 500)
        {"start_time": "25:99"},          # impossible clock time
        {"date": "2020-01-01"},           # in the past
    ],
)
def test_invalid_or_past_slot_datetime_is_422(test_env, over):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    assert _slot(pub, prov, **over).status_code == 422


def test_duplicate_slot_is_409(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    assert _slot(pub, prov).status_code == 201
    assert _slot(pub, prov).status_code == 409


# ---------------- CCCD ----------------
@pytest.mark.parametrize("bad", ["000000000000", "999999999999", "001999999999", "123"])
def test_implausible_cccd_rejected_at_booking(test_env, bad):
    pub, h = test_env["public"], _customer(test_env["public"])
    assert _book(pub, h, "slot-3", f"c-{bad}", cccd=bad).status_code in (422,)


def test_valid_cccd_accepted_and_register_rejects_bad_cccd(test_env):
    pub, h = test_env["public"], _customer(test_env["public"])
    assert _book(pub, h, "slot-3", "c-ok").status_code == 201
    res = pub.post("/api/v1/auth/register", json={"name": "Khach Moi", "phone": "0933000001", "password": "password123", "cccd": "000000000000"})
    assert res.status_code == 422
