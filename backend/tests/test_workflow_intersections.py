"""Tests for the 6 workflow intersection business rules (Section 7 decisions)."""

from datetime import timedelta

from sqlalchemy import text

from src.auth.models import User
from src.booking.models import Booking
from src.common.time_utils import get_vn_date_str, parse_vn_slot_datetime, utc_now
from src.payment.models import Payment, Refund
from src.scheduler.jobs import run_all_jobs
from src.tour.models import Provider, Tour, TourRevision, TourSession
from tests.conftest import login_admin, login_public

PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
TOUR_1 = "b0000000-0000-4000-8000-000000000001"
CCCD = "001201012345"


def _h(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


def _book(pub, headers, slot_id: str, key: str, guests: int = 1):
    res = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": key},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": guests,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    return res


def _pay(pub, order_ref: str, status: str = "PAID"):
    return pub.post(f"/api/v1/dev/mock-gateway/{order_ref}/complete?status={status}")


# ---------------------------------------------------------------------------
# Decision 1: Admin lock Provider -> auto-cancel & 100% Refund future/in-grace bookings
# ---------------------------------------------------------------------------
def test_admin_lock_provider_cancels_future_and_ingrace_bookings_with_full_refund(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])
    now = utc_now()

    with SessionLocal() as db:
        prov = db.get(Provider, PROVIDER_1)
        prov_user_id = prov.user_id

        # Create 2 extra slots: future slot & just-ended slot inside 60m check-in grace
        slot_fut = TourSession(
            id="slot-lock-future",
            tour_id=TOUR_1,
            date=get_vn_date_str(4),
            start_time="09:00",
            start_at=now + timedelta(days=4),
            end_at=now + timedelta(days=4, hours=2),
            capacity=10,
            booked_count=0,
            status="open",
        )
        slot_grace = TourSession(
            id="slot-lock-grace",
            tour_id=TOUR_1,
            date=get_vn_date_str(0),
            start_time="07:00",
            start_at=now + timedelta(hours=3),
            end_at=now + timedelta(hours=5),
            capacity=10,
            booked_count=0,
            status="open",
        )
        slot_checked = TourSession(
            id="slot-lock-checked",
            tour_id=TOUR_1,
            date=get_vn_date_str(0),
            start_time="06:00",
            start_at=now + timedelta(hours=1),
            end_at=now + timedelta(hours=3),
            capacity=10,
            booked_count=0,
            status="open",
        )
        db.add_all([slot_fut, slot_grace, slot_checked])
        db.commit()

    # Pending hold, future confirmed, in-grace confirmed, and checked-in booking
    bk_pend = _book(pub, h_cust, "slot-lock-future", "lock-pend-1", guests=2).json()["booking"]
    bk_conf = _book(pub, h_cust, "slot-lock-future", "lock-conf-1", guests=2).json()["booking"]
    assert _pay(pub, bk_conf["order_ref"]).json()["outcome"] == "confirmed"

    bk_grace = _book(pub, h_cust, "slot-lock-grace", "lock-grace-1", guests=1).json()["booking"]
    assert _pay(pub, bk_grace["order_ref"]).json()["outcome"] == "confirmed"

    bk_chk = _book(pub, h_cust, "slot-lock-checked", "lock-chk-1", guests=1).json()["booking"]
    assert _pay(pub, bk_chk["order_ref"]).json()["outcome"] == "confirmed"

    # Shift grace slot so end_at was 20 minutes ago (still within 60-minute check-in grace)
    # and mark bk_chk as already checked_in
    with SessionLocal() as db:
        sg = db.get(TourSession, "slot-lock-grace")
        sg.start_at = now - timedelta(hours=2, minutes=20)
        sg.end_at = now - timedelta(minutes=20)
        sg.status = "closed"
        chk = db.get(Booking, bk_chk["id"])
        chk.status = "checked_in"
        chk.checked_in_at = now - timedelta(minutes=30)
        db.commit()

    # Admin locks the Provider user
    lock_res = adm.post(
        f"/api/v1/admin/users/{prov_user_id}/action",
        headers=h_adm,
        json={"action": "lock", "reason": "Tạm khóa xác minh vi phạm"},
    )
    assert lock_res.status_code == 200, lock_res.text

    with SessionLocal() as db:
        assert db.get(User, prov_user_id).status == "locked"
        assert db.get(Provider, PROVIDER_1).is_active is False

        # Pending hold cancelled & payment failed
        bp = db.get(Booking, bk_pend["id"])
        assert bp.status == "cancelled"
        assert bp.cancelled_reason == "provider_locked"
        assert db.query(Payment).filter(Payment.booking_id == bp.id).first().status == "failed"

        # Future confirmed & in-grace confirmed both cancelled + 100% pending Refund
        for bid in (bk_conf["id"], bk_grace["id"]):
            bk = db.get(Booking, bid)
            assert bk.status == "cancelled"
            assert bk.cancelled_reason == "provider_locked"
            assert bk.refund_amount == bk.total_price
            ref = db.query(Refund).filter(Refund.booking_id == bid).first()
            assert ref is not None
            assert ref.status == "pending"
            assert ref.reason == "provider_cancel"
            assert ref.amount == bk.total_price

        # Seats released on future slot & slot remains open (reversible lock)
        sf = db.get(TourSession, "slot-lock-future")
        assert sf.booked_count == 0
        assert sf.status == "open"
        assert sf.is_locked is False

        # Tour remains published (hidden only via provider.is_active=False)
        assert db.get(Tour, TOUR_1).status == "published"

        # Checked-in booking is untouched
        assert db.get(Booking, bk_chk["id"]).status == "checked_in"

        # Scheduler run must NOT mark any cancelled booking as no_show
        run_all_jobs(db)
        assert db.get(Booking, bk_conf["id"]).status == "cancelled"
        assert db.get(Booking, bk_grace["id"]).status == "cancelled"

    # Unlocking restores provider cleanly
    unlock_res = adm.post(
        f"/api/v1/admin/users/{prov_user_id}/action",
        headers=h_adm,
        json={"action": "unlock", "reason": "Đã xác minh xong"},
    )
    assert unlock_res.status_code == 200, unlock_res.text
    with SessionLocal() as db:
        assert db.get(Provider, PROVIDER_1).is_active is True
        assert db.get(Tour, TOUR_1).status == "published"


# ---------------------------------------------------------------------------
# Decision 2: Provider hides tour (is_active = false) -> hidden from new guests,
#             still allows 15m hold confirm/retry/admin-confirm & existing reschedule
# ---------------------------------------------------------------------------
def test_provider_hide_tour_allows_hold_payment_retry_admin_confirm_and_reschedule(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_cust2 = _h(login_public(pub, "0977112233", "password123")["access_token"])
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])
    now = utc_now()

    with SessionLocal() as db:
        db.add_all(
            [
                TourSession(
                    id="slot-hide-a",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(5),
                    start_time="09:00",
                    start_at=now + timedelta(days=5),
                    end_at=now + timedelta(days=5, hours=2),
                    capacity=10,
                    booked_count=0,
                    status="open",
                ),
                TourSession(
                    id="slot-hide-b",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(6),
                    start_time="14:00",
                    start_at=now + timedelta(days=6),
                    end_at=now + timedelta(days=6, hours=2),
                    capacity=10,
                    booked_count=0,
                    status="open",
                ),
            ]
        )
        db.commit()

    # Before hiding: 1 confirmed booking, 1 pending hold for webhook, 1 pending hold with failed payment for retry,
    # and 1 pending hold for admin manual confirm (created by customer 2 to stay under 3-hold limit)
    bk_conf = _book(pub, h_cust, "slot-hide-a", "hide-conf-1").json()["booking"]
    assert _pay(pub, bk_conf["order_ref"]).json()["outcome"] == "confirmed"

    bk_hold = _book(pub, h_cust, "slot-hide-a", "hide-hold-1").json()["booking"]
    bk_retry = _book(pub, h_cust, "slot-hide-a", "hide-retry-1").json()["booking"]
    assert _pay(pub, bk_retry["order_ref"], status="FAILED").json()["outcome"] == "failed"

    bk_admin_conf = _book(pub, h_cust2, "slot-hide-a", "hide-adm-1").json()["booking"]

    # Provider toggles tour inactive (is_active = False)
    tog = pub.post(f"/api/v1/provider/tours/{TOUR_1}/toggle-active", headers=h_prov)
    assert tog.status_code == 200 and tog.json()["tour"]["is_active"] is False

    # 1. Hidden from new customers: catalog, tour detail, and create_booking all block/hide
    cat = pub.get("/api/v1/catalog?fresh=true").json()
    assert all(t["id"] != TOUR_1 for t in cat["tours"])
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 404
    assert _book(pub, h_cust2, "slot-hide-a", "hide-new-blocked").status_code == 409

    # 2. Existing 15m hold confirms cleanly via webhook (NOT late_payment)
    wh_res = _pay(pub, bk_hold["order_ref"])
    assert wh_res.status_code == 200
    assert wh_res.json()["outcome"] == "confirmed"
    with SessionLocal() as db:
        assert db.get(Booking, bk_hold["id"]).status == "confirmed"

    # 3. Existing 15m hold can retry failed payment and then confirm
    retry_res = pub.post(f"/api/v1/bookings/{bk_retry['id']}/retry-payment", headers=h_cust)
    assert retry_res.status_code == 201, retry_res.text
    assert _pay(pub, retry_res.json()["order_ref"]).json()["outcome"] == "confirmed"

    # 4. Admin can manually confirm active hold on hidden tour
    adm_conf = adm.post(
        f"/api/v1/admin/bookings/{bk_admin_conf['id']}/confirm-payment",
        headers=h_adm,
        json={"note": "Xác nhận chuyển khoản cho đơn hold trước khi ẩn"},
    )
    assert adm_conf.status_code == 200, adm_conf.text
    assert adm_conf.json()["booking"]["status"] == "confirmed"

    # 5. Customer can discover eligible slots for rescheduling via authenticated endpoint
    assert pub.get(f"/api/v1/bookings/{bk_conf['id']}/reschedule-slots", headers=h_cust2).status_code == 403
    slots_res = pub.get(f"/api/v1/bookings/{bk_conf['id']}/reschedule-slots", headers=h_cust)
    assert slots_res.status_code == 200, slots_res.text
    slot_ids = [s["id"] for s in slots_res.json()["slots"]]
    assert "slot-hide-b" in slot_ids
    assert "slot-hide-a" not in slot_ids

    # 6. Existing confirmed booking can reschedule to another open slot of the hidden tour
    resched = pub.post(
        f"/api/v1/bookings/{bk_conf['id']}/reschedule",
        headers=h_cust,
        json={"new_slot_id": "slot-hide-b"},
    )
    assert resched.status_code == 200, resched.text
    assert resched.json()["booking"]["slot_id"] == "slot-hide-b"


# ---------------------------------------------------------------------------
# Decision 3: Admin suspend Tour -> auto-cancel & 100% Refund confirmed bookings
#             + block provider check-in on suspended tour
# ---------------------------------------------------------------------------
def test_admin_suspend_tour_cancels_confirmed_with_refund_and_blocks_checkin(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])
    now = utc_now()

    with SessionLocal() as db:
        db.add_all(
            [
                TourSession(
                    id="slot-susp-fut",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(3),
                    start_time="09:00",
                    start_at=now + timedelta(days=3),
                    end_at=now + timedelta(days=3, hours=2),
                    capacity=10,
                    booked_count=0,
                    status="open",
                ),
                TourSession(
                    id="slot-susp-now",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(0),
                    start_time="09:00",
                    start_at=now + timedelta(hours=2),
                    end_at=now + timedelta(hours=4),
                    capacity=10,
                    booked_count=0,
                    status="open",
                ),
            ]
        )
        db.commit()

    bk_pend = _book(pub, h_cust, "slot-susp-fut", "susp-p-1").json()["booking"]
    bk_conf = _book(pub, h_cust, "slot-susp-fut", "susp-c-1").json()["booking"]
    assert _pay(pub, bk_conf["order_ref"]).json()["outcome"] == "confirmed"

    bk_legacy = _book(pub, h_cust, "slot-susp-now", "susp-leg-1").json()["booking"]
    assert _pay(pub, bk_legacy["order_ref"]).json()["outcome"] == "confirmed"

    # Suspend the tour
    susp = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "suspend", "notes": "Tạm dừng kiểm tra an toàn"},
    )
    assert susp.status_code == 200, susp.text

    with SessionLocal() as db:
        bp = db.get(Booking, bk_pend["id"])
        assert bp.status == "cancelled" and bp.cancelled_reason == "tour_suspended"

        bc = db.get(Booking, bk_conf["id"])
        assert bc.status == "cancelled"
        assert bc.cancelled_reason == "tour_suspended"
        assert bc.refund_amount == bc.total_price
        ref = db.query(Refund).filter(Refund.booking_id == bc.id).first()
        assert ref is not None
        assert ref.status == "pending"
        assert ref.reason == "provider_cancel"
        assert ref.amount == bc.total_price

        # Future session stays open (not cancelled) so reinstate can reuse schedule
        sf = db.get(TourSession, "slot-susp-fut")
        assert sf.booked_count == 0
        assert sf.status == "open"

        # Defense-in-depth: even if a confirmed booking somehow exists on a suspended tour
        # inside check-in window, provider_checkin must block it with 409 BAD_STATE.
        bl = db.get(Booking, bk_legacy["id"])
        bl.status = "confirmed"
        sn = db.get(TourSession, "slot-susp-now")
        sn.start_at = now - timedelta(minutes=5)
        sn.end_at = now + timedelta(hours=2)
        db.commit()

    legacy_qr = pub.get(
        f"/api/v1/bookings/{bk_legacy['id']}", headers=h_cust
    ).json()["booking"]["checkin_token"]
    assert legacy_qr
    chk = pub.post(
        "/api/v1/provider/checkin",
        headers=h_prov,
        json={"token": legacy_qr},
    )
    assert chk.status_code == 409, chk.text


# ---------------------------------------------------------------------------
# Decision 4: Booking slot snapshot columns preserved when expired slot rescheduled
# ---------------------------------------------------------------------------
def test_booking_slot_snapshot_preserved_on_expired_slot_reschedule_and_updated_on_user_reschedule(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    eng = test_env["engine"]

    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    orig_date = get_vn_date_str(2)
    orig_time = "09:30"
    orig_start = parse_vn_slot_datetime(orig_date, orig_time)
    orig_end = orig_start + timedelta(hours=2)

    target_date = get_vn_date_str(7)
    target_time = "15:00"
    target_start = parse_vn_slot_datetime(target_date, target_time)
    target_end = target_start + timedelta(hours=2)

    with SessionLocal() as db:
        db.add_all(
            [
                TourSession(
                    id="slot-snap-1",
                    tour_id=TOUR_1,
                    date=orig_date,
                    start_time=orig_time,
                    start_at=orig_start,
                    end_at=orig_end,
                    capacity=8,
                    booked_count=0,
                    status="open",
                ),
                TourSession(
                    id="slot-snap-2",
                    tour_id=TOUR_1,
                    date=target_date,
                    start_time=target_time,
                    start_at=target_start,
                    end_at=target_end,
                    capacity=8,
                    booked_count=0,
                    status="open",
                ),
            ]
        )
        db.commit()

    # 1. Booking created & cancelled on slot-snap-1 captures snapshot
    bk_cancelled = _book(pub, h_cust, "slot-snap-1", "snap-can-1").json()["booking"]
    assert bk_cancelled["slot_date"] == orig_date
    assert bk_cancelled["slot_start_time"] == orig_time
    assert pub.post(f"/api/v1/bookings/{bk_cancelled['id']}/cancel", headers=h_cust).status_code == 200

    # 2. Booking created & rescheduled by customer updates snapshot to slot-snap-2
    bk_moved = _book(pub, h_cust, "slot-snap-1", "snap-mov-1").json()["booking"]
    assert _pay(pub, bk_moved["order_ref"]).json()["outcome"] == "confirmed"
    mv = pub.post(
        f"/api/v1/bookings/{bk_moved['id']}/reschedule",
        headers=h_cust,
        json={"new_slot_id": "slot-snap-2"},
    )
    assert mv.status_code == 200, mv.text
    assert mv.json()["booking"]["slot_date"] == target_date
    assert mv.json()["booking"]["slot_start_time"] == target_time

    # 3. Expire slot-snap-1 (now has 0 active bookings) and reschedule it +5 days ahead
    past_start = utc_now() - timedelta(hours=3)
    with SessionLocal() as db:
        s1 = db.get(TourSession, "slot-snap-1")
        s1.start_at = past_start
        s1.end_at = past_start + timedelta(hours=2)
        s1.status = "closed"
        db.commit()

    new_date = get_vn_date_str(9)
    new_time = "16:30"
    resched_slot = pub.patch(
        "/api/v1/provider/slots/slot-snap-1/reschedule",
        headers=h_prov,
        json={"date": new_date, "start_time": new_time, "capacity": 8},
    )
    assert resched_slot.status_code == 200, resched_slot.text

    # Historical cancelled booking STILL reports the ORIGINAL date/time across customer, provider & admin APIs
    cust_detail = pub.get(f"/api/v1/bookings/{bk_cancelled['id']}", headers=h_cust).json()["booking"]
    assert cust_detail["slot_date"] == orig_date
    assert cust_detail["slot_start_time"] == orig_time

    prov_rows = pub.get("/api/v1/provider/bookings", headers=h_prov).json()["bookings"]
    prov_item = next(x for x in prov_rows if x["id"] == bk_cancelled["id"])
    assert prov_item["slot_date"] == orig_date
    assert prov_item["slot_start_time"] == orig_time

    adm_rows = adm.get("/api/v1/admin/bookings", headers=h_adm).json()["data"]
    adm_item = next(x for x in adm_rows if x["id"] == bk_cancelled["id"])
    assert adm_item["slot_date"] == orig_date
    assert adm_item["slot_start_time"] == orig_time

    # 4. ensure_booking_schema backfills NULL snapshot columns from tour_sessions
    from src.booking.models import ensure_booking_schema, reset_booking_schema_cache

    with SessionLocal() as db:
        db.execute(
            text(
                "UPDATE bookings SET slot_date = NULL, slot_start_time = NULL, "
                "slot_start_at = NULL, slot_end_at = NULL WHERE id = :bid"
            ),
            {"bid": bk_moved["id"]},
        )
        db.commit()

    reset_booking_schema_cache()
    ensure_booking_schema(eng)

    with SessionLocal() as db:
        refreshed = db.get(Booking, bk_moved["id"])
        assert refreshed.slot_date == target_date
        assert refreshed.slot_start_time == target_time


# ---------------------------------------------------------------------------
# Decision 5: verify_provider_action blocks reject after approved, keeps approve/commission
# ---------------------------------------------------------------------------
def test_verify_provider_blocks_reject_after_approved_but_allows_commission_and_pending_reject(test_env):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    # Already-approved Provider 1 CANNOT be rejected
    rej_approved = adm.patch(
        f"/api/v1/admin/providers/{PROVIDER_1}/verify",
        headers=h_adm,
        json={"action": "reject", "notes": "Không đạt tiêu chuẩn"},
    )
    assert rej_approved.status_code == 409, rej_approved.text
    with SessionLocal() as db:
        assert db.get(Provider, PROVIDER_1).verification_status == "approved"

    # Already-approved Provider 1 CAN still update commission_rate via approve
    upd_comm = adm.patch(
        f"/api/v1/admin/providers/{PROVIDER_1}/verify",
        headers=h_adm,
        json={"action": "approve", "commission_rate": 18, "notes": "Điều chỉnh chiết khấu"},
    )
    assert upd_comm.status_code == 200, upd_comm.text
    assert upd_comm.json()["provider"]["commission_rate"] == 18

    # Pending provider CAN be rejected, then approved, and then reject is locked
    with SessionLocal() as db:
        pending_prov = db.query(Provider).filter(Provider.verification_status == "pending").first()
        assert pending_prov is not None
        pending_id = pending_prov.id

    r1 = adm.patch(
        f"/api/v1/admin/providers/{pending_id}/verify",
        headers=h_adm,
        json={"action": "reject", "notes": "Thiếu giấy phép"},
    )
    assert r1.status_code == 200, r1.text
    assert r1.json()["provider"]["verification_status"] == "rejected"

    r2 = adm.patch(
        f"/api/v1/admin/providers/{pending_id}/verify",
        headers=h_adm,
        json={"action": "approve", "commission_rate": 12},
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["provider"]["verification_status"] == "approved"

    r3 = adm.patch(
        f"/api/v1/admin/providers/{pending_id}/verify",
        headers=h_adm,
        json={"action": "reject", "notes": "Thử từ chối lại"},
    )
    assert r3.status_code == 409, r3.text


# ---------------------------------------------------------------------------
# Decision 6: Block TourRevision lowering max_capacity below open future slots
#             + sync customer.status == "active", provider approved & slot.start_at > now
#             in admin_confirm_booking_payment
# ---------------------------------------------------------------------------
def test_tour_revision_blocks_max_capacity_below_open_slot_and_admin_confirm_syncs_guards(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])
    now = utc_now()

    with SessionLocal() as db:
        # Ensure TOUR_1 has a known open future slot with capacity=12 and a past expired slot with capacity=15
        db.query(TourSession).filter(TourSession.tour_id == TOUR_1, TourSession.start_at > now).update(
            {"capacity": 10}, synchronize_session=False
        )
        db.add_all(
            [
                TourSession(
                    id="slot-cap-open-12",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(8),
                    start_time="10:00",
                    start_at=now + timedelta(days=8),
                    end_at=now + timedelta(days=8, hours=2),
                    capacity=12,
                    booked_count=0,
                    status="open",
                ),
                TourSession(
                    id="slot-cap-past-15",
                    tour_id=TOUR_1,
                    date=get_vn_date_str(-2),
                    start_time="10:00",
                    start_at=now - timedelta(days=2),
                    end_at=now - timedelta(days=2) + timedelta(hours=2),
                    capacity=15,
                    booked_count=0,
                    status="done",
                ),
            ]
        )
        db.commit()

    # 6A-1. Provider submitting edit lowering max_capacity below open slot (12) is blocked
    bad_edit = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=h_prov,
        json={"max_capacity": 8},
    )
    assert bad_edit.status_code == 409, bad_edit.text

    # 6A-2. Even if a pending TourRevision with max_capacity=8 already exists in DB,
    # Admin approving it is blocked with 409 BAD_STATE
    with SessionLocal() as db:
        tour = db.get(Tour, TOUR_1)
        tour.status = "pending_review"
        db.add(
            TourRevision(
                tour_id=TOUR_1,
                provider_id=PROVIDER_1,
                payload={"max_capacity": 8},
                status="pending",
                previous_status="published",
            )
        )
        db.commit()

    bad_approve = adm.post(
        f"/api/v1/admin/tours/{TOUR_1}/revision",
        headers=h_adm,
        json={"action": "approve"},
    )
    assert bad_approve.status_code == 409, bad_approve.text
    with SessionLocal() as db:
        assert db.get(Tour, TOUR_1).max_capacity == 15

    # Reject that invalid revision, then lowering max_capacity to 12 (== open slot cap, < past slot cap 15) succeeds
    assert adm.post(
        f"/api/v1/admin/tours/{TOUR_1}/revision",
        headers=h_adm,
        json={"action": "reject", "notes": "Không hợp lệ"},
    ).status_code == 200
    ok_edit = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=h_prov,
        json={"max_capacity": 12},
    )
    assert ok_edit.status_code == 200, ok_edit.text
    ok_approve = adm.post(
        f"/api/v1/admin/tours/{TOUR_1}/revision",
        headers=h_adm,
        json={"action": "approve"},
    )
    assert ok_approve.status_code == 200, ok_approve.text
    assert ok_approve.json()["tour"]["max_capacity"] == 12

    # 6B. admin_confirm_booking_payment boundary guards
    bk_locked_cust = _book(pub, h_cust, "slot-cap-open-12", "adm-guard-cust").json()["booking"]
    bk_started_slot = _book(pub, h_cust, "slot-cap-open-12", "adm-guard-slot").json()["booking"]

    # Case 1: Customer locked -> 409 BAD_STATE
    with SessionLocal() as db:
        cust = db.query(User).filter(User.phone == "0901234567").first()
        cust.status = "locked"
        db.commit()

    r_locked = adm.post(
        f"/api/v1/admin/bookings/{bk_locked_cust['id']}/confirm-payment",
        headers=h_adm,
        json={"note": "Thử xác nhận khi khách bị khóa"},
    )
    assert r_locked.status_code == 409, r_locked.text

    # Restore customer, now test Case 2: Slot already started (start_at <= now < end_at) -> 409 BAD_STATE
    with SessionLocal() as db:
        cust = db.query(User).filter(User.phone == "0901234567").first()
        cust.status = "active"
        sl = db.get(TourSession, "slot-cap-open-12")
        sl.start_at = utc_now() - timedelta(minutes=10)
        sl.end_at = utc_now() + timedelta(hours=1, minutes=50)
        db.commit()

    r_started = adm.post(
        f"/api/v1/admin/bookings/{bk_started_slot['id']}/confirm-payment",
        headers=h_adm,
        json={"note": "Thử xác nhận khi suất đã bắt đầu"},
    )
    assert r_started.status_code == 409, r_started.text
