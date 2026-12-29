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
def _checkin_token(pub, booking_id="bk-101"):
    cust = _customer(pub)
    res = pub.get(f"/api/v1/bookings/{booking_id}", headers=cust)
    assert res.status_code == 200, res.text
    tok = res.json()["booking"]["checkin_token"]
    assert tok
    return tok


def test_checkin_only_inside_window(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    qr_tok = _checkin_token(pub, "bk-101")
    far = pub.post("/api/v1/provider/checkin", headers=prov, json={"token": qr_tok})
    assert far.status_code == 409 and far.json()["code"] == "CHECKIN_WINDOW"
    _set_slot_times(test_env, "slot-1", start_delta_min=30)  # 30 min early: outside operating window
    early = pub.post("/api/v1/provider/checkin", headers=prov, json={"token": qr_tok})
    assert early.status_code == 409 and early.json()["code"] == "CHECKIN_WINDOW"
    _set_slot_times(test_env, "slot-1", start_delta_min=-30, duration_min=120)  # inside [start_at, end_at]
    assert pub.post("/api/v1/provider/checkin", headers=prov, json={"token": qr_tok}).status_code == 200


def test_checkin_rejected_after_session_end(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    qr_tok = _checkin_token(pub, "bk-101")
    _set_slot_times(test_env, "slot-1", start_delta_min=-125, duration_min=120)  # ended 5m ago
    just_ended = pub.post("/api/v1/provider/checkin", headers=prov, json={"token": qr_tok})
    assert just_ended.status_code == 409 and just_ended.json()["code"] == "CHECKIN_WINDOW"
    _set_slot_times(test_env, "slot-1", start_delta_min=-600, duration_min=120)  # ended 8h ago
    res = pub.post("/api/v1/provider/checkin", headers=prov, json={"token": qr_tok})
    assert res.status_code == 409 and res.json()["code"] == "CHECKIN_WINDOW"


def test_complete_only_inside_operating_window(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    res = pub.post("/api/v1/provider/bookings/bk-103/complete", headers=prov, json={})  # slot-2 is days ahead
    assert res.status_code == 409 and res.json()["code"] == "COMPLETE_WINDOW"
    _set_slot_times(test_env, "slot-2", start_delta_min=-130, duration_min=120)  # ended 10m ago
    after_end = pub.post("/api/v1/provider/bookings/bk-103/complete", headers=prov, json={})
    assert after_end.status_code == 409 and after_end.json()["code"] == "COMPLETE_WINDOW"
    _set_slot_times(test_env, "slot-2", start_delta_min=-30, duration_min=120)  # inside [start_at, end_at]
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
    # Upcoming slot cannot have its capacity edited (lock-only policy)
    assert pub.patch("/api/v1/provider/slots/slot-3/capacity", headers=prov, json={"delta": 50}).status_code == 409
    # Expired unbooked slot CAN have capacity edited and still clamps to tour.max_capacity (15)
    _set_slot_times(test_env, "slot-3", start_delta_min=-30)
    with test_env["SessionLocal"]() as s:
        s.get(TourSession, "slot-3").booked_count = 0
        s.commit()
    assert pub.patch("/api/v1/provider/slots/slot-3/capacity", headers=prov, json={"delta": 50}).json()["slot"]["capacity"] == 15


def test_provider_slot_lock_edit_and_reschedule_policy(test_env):
    pub, prov = test_env["public"], _provider(test_env, test_env["public"])
    from src.common.time_utils import VN_TZ

    # 1. Upcoming slot: lock/unlock allowed, capacity & reschedule blocked (409)
    created = _slot(pub, prov, date=get_vn_date_str(4), start_time="14:00", capacity=8)
    assert created.status_code == 201
    slot_id = created.json()["slot"]["id"]

    assert pub.post(f"/api/v1/provider/slots/{slot_id}/toggle-lock", headers=prov).json()["slot"]["is_locked"] is True
    assert pub.post(f"/api/v1/provider/slots/{slot_id}/toggle-lock", headers=prov).json()["slot"]["is_locked"] is False
    assert pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": 1}).status_code == 409
    assert pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(6), "start_time": "14:00"},
    ).status_code == 409

    # 2. Expired slot WITH bookings: capacity, reschedule, and toggle-lock all blocked (409)
    _set_slot_times(test_env, "slot-1", start_delta_min=-60)
    assert pub.patch("/api/v1/provider/slots/slot-1/capacity", headers=prov, json={"delta": 1}).status_code == 409
    assert pub.patch(
        "/api/v1/provider/slots/slot-1/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(7), "start_time": "10:00"},
    ).status_code == 409
    assert pub.post("/api/v1/provider/slots/slot-1/toggle-lock", headers=prov).status_code == 409

    # 3. Expired slot with ZERO bookings (even after scheduler marked status='closed'):
    #    capacity edit + reschedule (>= +1 day) allowed!
    old_start = utc_now() - timedelta(minutes=30)
    old_vn = old_start.astimezone(VN_TZ)
    with test_env["SessionLocal"]() as s:
        sl = s.get(TourSession, slot_id)
        sl.date = old_vn.strftime("%Y-%m-%d")
        sl.start_time = old_vn.strftime("%H:%M")
        sl.start_at = old_start
        sl.end_at = old_start + timedelta(minutes=120)
        sl.booked_count = 0
        sl.status = "closed"
        sl.is_locked = True
        s.commit()

    # Toggle-lock still rejected on expired slot
    assert pub.post(f"/api/v1/provider/slots/{slot_id}/toggle-lock", headers=prov).status_code == 409
    # Capacity edit works on expired unbooked slot
    cap_up = pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": 2})
    assert cap_up.status_code == 200
    assert cap_up.json()["slot"]["capacity"] == 10

    # Reschedule < +24h after original slot start is rejected (422)
    too_soon_vn = (old_start + timedelta(hours=20)).astimezone(VN_TZ)
    bad_soon = pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": too_soon_vn.strftime("%Y-%m-%d"), "start_time": too_soon_vn.strftime("%H:%M")},
    )
    assert bad_soon.status_code == 422

    # Reschedule >= +24h succeeds, updates schedule & capacity, reopens slot and clears lock
    valid_vn = (old_start + timedelta(hours=25)).astimezone(VN_TZ)
    valid_date = valid_vn.strftime("%Y-%m-%d")
    valid_time = valid_vn.strftime("%H:%M")
    ok_res = pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": valid_date, "start_time": valid_time, "capacity": 12},
    )
    assert ok_res.status_code == 200, ok_res.text
    updated = ok_res.json()["slot"]
    assert updated["date"] == valid_date
    assert updated["start_time"] == valid_time
    assert updated["capacity"] == 12
    assert updated["status"] == "open"
    assert updated["is_locked"] is False

    # Now that the rescheduled slot is upcoming again, capacity edit & reschedule are blocked, lock works
    assert pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": -1}).status_code == 409
    assert pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(9), "start_time": "10:00"},
    ).status_code == 409
    assert pub.post(f"/api/v1/provider/slots/{slot_id}/toggle-lock", headers=prov).status_code == 200

    # 4. Old expired slot (5 days ago): rescheduling to 4 days ago (+24h but still in the past) is 422
    old_5d = utc_now() - timedelta(days=5)
    old_5d_vn = old_5d.astimezone(VN_TZ)
    past_target_vn = (old_5d + timedelta(days=1)).astimezone(VN_TZ)
    with test_env["SessionLocal"]() as s:
        sl = s.get(TourSession, slot_id)
        sl.date = old_5d_vn.strftime("%Y-%m-%d")
        sl.start_time = old_5d_vn.strftime("%H:%M")
        sl.start_at = old_5d
        sl.end_at = old_5d + timedelta(minutes=120)
        sl.status = "done"
        s.commit()
    assert pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": past_target_vn.strftime("%Y-%m-%d"), "start_time": past_target_vn.strftime("%H:%M")},
    ).status_code == 422

    # Duplicate slot conflict on reschedule returns 409
    dup_slot = _slot(pub, prov, date=get_vn_date_str(8), start_time="15:00", capacity=8)
    assert dup_slot.status_code == 201
    assert pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(8), "start_time": "15:00"},
    ).status_code == 409

    # Cancelled expired slot cannot be rescheduled or capacity-edited (409)
    with test_env["SessionLocal"]() as s:
        s.get(TourSession, slot_id).status = "cancelled"
        s.commit()
    assert pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": 1}).status_code == 409
    assert pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(10), "start_time": "10:00"},
    ).status_code == 409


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
@pytest.mark.parametrize(
    "bad",
    ["000000000000", "111111111111", "999999999999", "123", "12345678901a", "1234567890123"],
)
def test_implausible_cccd_rejected_at_booking(test_env, bad):
    pub, h = test_env["public"], _customer(test_env["public"])
    res = _book(pub, h, "slot-3", f"c-{bad}", cccd=bad)
    assert res.status_code == 422, res.text
    assert "CCCD" in res.json()["message"]


@pytest.mark.parametrize("good", ["123456789012", "101095012345", "001201012345"])
def test_valid_12_digit_cccd_accepted_at_booking(test_env, good):
    pub, h = test_env["public"], _customer(test_env["public"])
    res = _book(pub, h, "slot-3", f"c-ok-{good}", cccd=good)
    assert res.status_code == 201, res.text


def test_valid_cccd_accepted_and_register_rejects_bad_cccd(test_env):
    from src.common.rate_limit import reset_rate_limiter

    reset_rate_limiter()
    pub = test_env["public"]

    # Customer registration accepts any valid 12-digit CCCD (including formatted)
    for phone, raw_cccd, expected_cccd in [
        ("0933000001", "123456789012", "123456789012"),
        ("0933000002", "101095012345", "101095012345"),
        ("0933000003", "046-095-012345", "046095012345"),
        ("0933000004", None, None),
        ("0933000005", "   ", None),
    ]:
        ok = pub.post(
            "/api/v1/auth/register",
            json={
                "role": "customer",
                "name": "Khach Moi",
                "phone": phone,
                "password": "password123",
                "cccd": raw_cccd,
            },
        )
        assert ok.status_code == 201, ok.text
        assert ok.json()["user"]["cccd"] == expected_cccd

    # Provider registration accepts optional valid 12-digit CCCD and also works without it
    prov_with = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "provider",
            "name": "Xuong Gom Test",
            "phone": "0933000006",
            "password": "password123",
            "cccd": "099988877766",
            "craft": "Gốm",
            "address": "Thon 1, Bat Trang, Ha Noi",
        },
    )
    assert prov_with.status_code == 201, prov_with.text
    assert prov_with.json()["user"]["cccd"] == "099988877766"

    prov_without = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "provider",
            "name": "Xuong Det Test",
            "phone": "0933000007",
            "password": "password123",
            "craft": "Dệt",
            "address": "Thon 2, Van Phuc, Ha Noi",
        },
    )
    assert prov_without.status_code == 201, prov_without.text
    assert prov_without.json()["user"]["cccd"] is None

    # Whitespace-only email falls back cleanly instead of returning 422
    ws_email = pub.post(
        "/api/v1/auth/register",
        json={
            "name": "Khach Email Trong",
            "phone": "0933000008",
            "password": "password123",
            "email": "   ",
        },
    )
    assert ws_email.status_code == 201, ws_email.text
    assert ws_email.json()["user"]["email"] == "0933000008@users.disansong.vn"

    # Bad CCCDs return specific Vietnamese 422 message
    for bad_cccd in ("000000000000", "111111111111", "12345"):
        res = pub.post(
            "/api/v1/auth/register",
            json={
                "name": "Khach Sai CCCD",
                "phone": "0933000010",
                "password": "password123",
                "cccd": bad_cccd,
            },
        )
        assert res.status_code == 422, res.text
        assert "12 chữ số" in res.json()["message"]
        assert res.json()["message"] != "Dữ liệu đầu vào không hợp lệ."

    # Whitespace-only name, short password, and invalid email return specific Vietnamese 422 messages
    bad_name = pub.post(
        "/api/v1/auth/register",
        json={"name": "   ", "phone": "0933000011", "password": "password123"},
    )
    assert bad_name.status_code == 422, bad_name.text
    assert bad_name.json()["message"] != "Dữ liệu đầu vào không hợp lệ."

    bad_pw = pub.post(
        "/api/v1/auth/register",
        json={"name": "Khach MK Ngan", "phone": "0933000012", "password": "short"},
    )
    assert bad_pw.status_code == 422, bad_pw.text
    assert "8 ký tự" in bad_pw.json()["message"]

    bad_email = pub.post(
        "/api/v1/auth/register",
        json={
            "name": "Khach Email Sai",
            "phone": "0933000013",
            "password": "password123",
            "email": "not-an-email",
        },
    )
    assert bad_email.status_code == 422, bad_email.text
    assert "Email không hợp lệ" in bad_email.json()["message"]
