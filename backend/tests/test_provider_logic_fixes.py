"""Regression tests for completed slot rescheduling, snapshot guards, and provider stamp/craft aggregates."""

from datetime import timedelta

from src.auth.models import User
from src.booking.models import Booking
from src.common.time_utils import VN_TZ, get_vn_date_str, utc_now
from src.passport.models import PassportStamp
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
CCCD = "001201012345"


def _h(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


def _provider(test_env, pub) -> dict[str, str]:
    with test_env["SessionLocal"]() as db:
        phone = db.get(User, db.get(Provider, PROVIDER_1).user_id).phone
    return _h(login_public(pub, phone, "provider123")["access_token"])


def _customer(pub, phone: str = "0901234567") -> dict[str, str]:
    return _h(login_public(pub, phone, "password123")["access_token"])


def _create_slot(pub, prov, *, date: str, start_time: str = "10:00", capacity: int = 6) -> str:
    res = pub.post(
        "/api/v1/provider/slots",
        headers=prov,
        json={"tour_id": TOUR_1, "date": date, "start_time": start_time, "capacity": capacity},
    )
    assert res.status_code == 201, res.text
    return res.json()["slot"]["id"]


def _book(pub, h, slot_id: str, idem: str, guests: int = 1):
    res = pub.post(
        "/api/v1/bookings",
        headers={**h, "Idempotency-Key": idem},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": guests,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["booking"]


def test_in_progress_booked_slot_blocked_from_edit_and_reschedule(test_env):
    pub = test_env["public"]
    prov = _provider(test_env, pub)
    cust = _customer(pub)

    slot_id = _create_slot(pub, prov, date=get_vn_date_str(3), start_time="10:00", capacity=6)
    bk = _book(pub, cust, slot_id, "inprog-bk-1", guests=2)

    now = utc_now()
    start_at = now - timedelta(minutes=30)
    end_at = now + timedelta(minutes=90)
    start_vn = start_at.astimezone(VN_TZ)
    with test_env["SessionLocal"]() as db:
        slot = db.get(TourSession, slot_id)
        slot.date = start_vn.strftime("%Y-%m-%d")
        slot.start_time = start_vn.strftime("%H:%M")
        slot.start_at = start_at
        slot.end_at = end_at
        slot.status = "closed"
        b = db.get(Booking, bk["id"])
        b.status = "confirmed"
        b.slot_date = slot.date
        b.slot_start_time = slot.start_time
        b.slot_start_at = start_at
        b.slot_end_at = end_at
        db.commit()

    assert pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": 1}).status_code == 409
    assert (
        pub.patch(
            f"/api/v1/provider/slots/{slot_id}/reschedule",
            headers=prov,
            json={"date": get_vn_date_str(5), "start_time": "10:00"},
        ).status_code
        == 409
    )
    assert pub.post(f"/api/v1/provider/slots/{slot_id}/toggle-lock", headers=prov).status_code == 409


def test_completed_booked_slot_allows_capacity_edit_clamped_and_reschedule_resets_bookings(test_env):
    pub = test_env["public"]
    prov = _provider(test_env, pub)
    cust = _customer(pub)

    slot_id = _create_slot(pub, prov, date=get_vn_date_str(3), start_time="09:00", capacity=6)
    bk = _book(pub, cust, slot_id, "comp-bk-1", guests=2)

    now = utc_now()
    old_start = now - timedelta(hours=4)
    old_end = now - timedelta(hours=2)
    old_vn = old_start.astimezone(VN_TZ)
    with test_env["SessionLocal"]() as db:
        tour_max = db.get(Tour, TOUR_1).max_capacity
        slot = db.get(TourSession, slot_id)
        slot.date = old_vn.strftime("%Y-%m-%d")
        slot.start_time = old_vn.strftime("%H:%M")
        slot.start_at = old_start
        slot.end_at = old_end
        slot.status = "done"
        b = db.get(Booking, bk["id"])
        b.status = "confirmed"
        b.slot_date = slot.date
        b.slot_start_time = slot.start_time
        b.slot_start_at = old_start
        b.slot_end_at = old_end
        db.commit()

    # Capacity clamps safely to [booked_count, tour.max_capacity] so ck_sessions_no_oversell holds
    low_res = pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": -999})
    assert low_res.status_code == 200, low_res.text
    assert low_res.json()["slot"]["capacity"] == 2

    high_res = pub.patch(f"/api/v1/provider/slots/{slot_id}/capacity", headers=prov, json={"delta": 999})
    assert high_res.status_code == 200, high_res.text
    assert high_res.json()["slot"]["capacity"] == tour_max

    # Reschedule >= +24h resets booked_count=0, status='open', is_locked=False, allows capacity=1
    new_date = get_vn_date_str(4)
    new_time = "15:30"
    resched = pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": new_date, "start_time": new_time, "capacity": 1},
    )
    assert resched.status_code == 200, resched.text
    updated = resched.json()["slot"]
    assert updated["date"] == new_date
    assert updated["start_time"] == new_time
    assert updated["capacity"] == 1
    assert updated["booked_count"] == 0
    assert updated["status"] == "open"
    assert updated["is_locked"] is False


def test_rescheduled_completed_slot_preserves_booking_snapshot_and_blocks_post_end_complete(test_env):
    pub = test_env["public"]
    prov = _provider(test_env, pub)
    cust1 = _customer(pub, "0901234567")
    cust2 = _customer(pub, "0977112233")

    slot_id = _create_slot(pub, prov, date=get_vn_date_str(3), start_time="08:30", capacity=8)
    bk1 = _book(pub, cust1, slot_id, "snap-comp-1", guests=1)
    bk2 = _book(pub, cust2, slot_id, "snap-comp-2", guests=1)

    now = utc_now()
    old_start = now - timedelta(hours=4)
    old_end = now - timedelta(hours=2)
    old_vn = old_start.astimezone(VN_TZ)
    orig_date = old_vn.strftime("%Y-%m-%d")
    orig_time = old_vn.strftime("%H:%M")

    with test_env["SessionLocal"]() as db:
        slot = db.get(TourSession, slot_id)
        slot.date = orig_date
        slot.start_time = orig_time
        slot.start_at = old_start
        slot.end_at = old_end
        slot.status = "closed"

        b1 = db.get(Booking, bk1["id"])
        b1.status = "checked_in"
        b1.checked_in_at = old_start + timedelta(minutes=5)
        b1.slot_date = orig_date
        b1.slot_start_time = orig_time
        b1.slot_start_at = old_start
        b1.slot_end_at = old_end

        b2 = db.get(Booking, bk2["id"])
        b2.status = "confirmed"
        b2.slot_date = orig_date
        b2.slot_start_time = orig_time
        b2.slot_start_at = old_start
        b2.slot_end_at = old_end
        db.commit()

    future_slot_id = _create_slot(pub, prov, date=get_vn_date_str(6), start_time="09:00", capacity=6)
    resched = pub.patch(
        f"/api/v1/provider/slots/{slot_id}/reschedule",
        headers=prov,
        json={"date": get_vn_date_str(8), "start_time": "14:00", "capacity": 6},
    )
    assert resched.status_code == 200, resched.text
    assert resched.json()["slot"]["booked_count"] == 0

    # Both historical bookings preserve original snapshot date/time on /provider/bookings
    prov_bks = pub.get("/api/v1/provider/bookings", headers=prov).json()["bookings"]
    by_id = {x["id"]: x for x in prov_bks}
    assert by_id[bk1["id"]]["slot_date"] == orig_date
    assert by_id[bk1["id"]]["slot_start_time"] == orig_time
    assert by_id[bk2["id"]]["slot_date"] == orig_date
    assert by_id[bk2["id"]]["slot_start_time"] == orig_time

    # Post-end booking from the completed cycle cannot be stamped manually outside its operating window
    comp = pub.post(f"/api/v1/provider/bookings/{bk1['id']}/complete", headers=prov, json={})
    assert comp.status_code == 409, comp.text
    assert comp.json()["code"] == "COMPLETE_WINDOW"

    # Historical confirmed guest from the ended cycle cannot cancel or reschedule against the new slot
    assert pub.post(f"/api/v1/bookings/{bk2['id']}/cancel", headers=cust2).status_code == 409
    assert (
        pub.post(
            f"/api/v1/bookings/{bk2['id']}/reschedule",
            headers=cust2,
            json={"new_slot_id": future_slot_id},
        ).status_code
        == 409
    )

    with test_env["SessionLocal"]() as db:
        assert db.get(TourSession, slot_id).booked_count == 0


def test_provider_stamp_and_craft_progress_aggregates_endpoints(test_env):
    pub = test_env["public"]
    prov = _provider(test_env, pub)
    cust = _customer(pub, "0901234567")

    # Add a second completed booking + stamp for the same visitor at PROVIDER_1 so distinct != total
    slot_id = _create_slot(pub, prov, date=get_vn_date_str(4), start_time="16:00", capacity=6)
    bk = _book(pub, cust, slot_id, "agg-bk-1", guests=1)

    with test_env["SessionLocal"]() as db:
        b = db.get(Booking, bk["id"])
        b.status = "completed"
        b.craft_status = "ready_pickup"
        b.checked_in_at = utc_now() - timedelta(hours=2)
        b.completed_at = utc_now() - timedelta(hours=1)
        db.add(
            PassportStamp(
                user_id=b.user_id,
                provider_id=PROVIDER_1,
                tour_id=TOUR_1,
                booking_id=b.id,
                title="Ấn Demo",
                village="Xưởng Demo",
                craft="Gốm",
                geo_verified=False,
            )
        )
        db.commit()

        active_user_stamps = (
            db.query(PassportStamp)
            .join(User, User.id == PassportStamp.user_id)
            .filter(PassportStamp.provider_id == PROVIDER_1, User.deleted_at.is_(None))
            .all()
        )
        expected_total = len(active_user_stamps)
        expected_distinct = len({s.user_id for s in active_user_stamps})
        assert expected_total > expected_distinct

        expected_craft = {
            "none": 0,
            "crafting": 0,
            "ready_pickup": 0,
            "shipped": 0,
            "delivered": 0,
        }
        for row in (
            db.query(Booking)
            .filter(Booking.provider_id == PROVIDER_1, Booking.status.in_(["checked_in", "completed"]))
            .all()
        ):
            expected_craft[row.craft_status or "none"] += 1

    # Private /provider/me includes both stamp stats and craft_status_counts
    me_res = pub.get("/api/v1/provider/me", headers=prov)
    assert me_res.status_code == 200, me_res.text
    me_prov = me_res.json()["provider"]
    assert me_prov["total_stamps_issued"] == expected_total
    assert me_prov["stamped_visitors_count"] == expected_distinct
    assert me_prov["craft_status_counts"] == expected_craft

    # Public provider detail & catalog include stamp stats but NOT private craft_status_counts
    pub_detail = pub.get(f"/api/v1/providers/{PROVIDER_1}?fresh=1")
    assert pub_detail.status_code == 200, pub_detail.text
    pd_prov = pub_detail.json()["provider"]
    assert pd_prov["total_stamps_issued"] == expected_total
    assert pd_prov["stamped_visitors_count"] == expected_distinct
    assert "craft_status_counts" not in pd_prov

    catalog = pub.get("/api/v1/catalog?fresh=1")
    assert catalog.status_code == 200, catalog.text
    cat_prov = next(p for p in catalog.json()["providers"] if p["id"] == PROVIDER_1)
    assert cat_prov["total_stamps_issued"] == expected_total
    assert cat_prov["stamped_visitors_count"] == expected_distinct
    assert "craft_status_counts" not in cat_prov
