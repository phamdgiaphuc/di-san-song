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


def test_create_tour_anti_spam_idempotency_and_duplicate_window(test_env):
    from src.tour.models import Tour

    pub = test_env["public"]
    prov_tok = login_public(pub, "0987654321", "provider123")["access_token"]
    h_prov = _h(prov_tok)
    payload = {
        "title": "Tour Chống Spam Trùng Lặp",
        "craft": "Gốm",
        "duration_minutes": 90,
        "price_per_person": 250000,
        "max_capacity": 10,
        "description": "Mô tả trải nghiệm chống spam click tạo nhiều tour.",
        "highlights": ["Thực hành trực tiếp"],
        "submit_for_review": True,
    }

    # 1. Same Idempotency-Key returns 200 replay with the exact same tour id
    r1 = pub.post("/api/v1/provider/tours", headers={**h_prov, "Idempotency-Key": "tour-idem-abc"}, json=payload)
    assert r1.status_code == 201, r1.text
    tid1 = r1.json()["tour"]["id"]
    assert r1.json()["idempotent_replay"] is False

    r2 = pub.post("/api/v1/provider/tours", headers={**h_prov, "Idempotency-Key": "tour-idem-abc"}, json=payload)
    assert r2.status_code == 200, r2.text
    assert r2.json()["tour"]["id"] == tid1
    assert r2.json()["idempotent_replay"] is True

    # 2. Rapid duplicate POST without Idempotency-Key within 15s also replays the existing tour
    r3 = pub.post("/api/v1/provider/tours", headers=h_prov, json=payload)
    assert r3.status_code == 200, r3.text
    assert r3.json()["tour"]["id"] == tid1
    assert r3.json()["idempotent_replay"] is True

    with test_env["SessionLocal"]() as s:
        cnt = s.query(Tour).filter(Tour.title == payload["title"]).count()
        assert cnt == 1


def test_tour_update_moderate_approve_reject_and_no_change_422(test_env):
    from src.tour.models import Tour

    pub, adm = test_env["public"], test_env["admin"]
    prov_tok = login_public(pub, "0987654321", "provider123")["access_token"]
    h_prov = _h(prov_tok)
    adm_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    h_adm = _h(adm_tok)

    with test_env["SessionLocal"]() as s:
        t = s.get(Tour, TOUR_1)
        orig_title = t.title
        orig_price = t.price_per_person

    # Unchanged edit on published tour returns 422
    r_same = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=h_prov,
        json={"title": orig_title, "price_per_person": orig_price},
    )
    assert r_same.status_code == 422, r_same.text

    # Editing published tour hides it from User views and blocks new bookings
    r_edit = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=h_prov,
        json={"title": "Tour Đang Sửa Chờ Duyệt", "price_per_person": orig_price + 20000},
    )
    assert r_edit.status_code == 200, r_edit.text
    assert r_edit.json()["tour"]["status"] == "pending_review"
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 404
    assert _book(pub, _customer(pub), "slot-3", "book-while-pending-rev").status_code == 409

    # Rejecting via PATCH /moderate restores original info & published status (does NOT delete)
    r_rej = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "reject", "notes": "Chưa đủ thông tin"},
    )
    assert r_rej.status_code == 200, r_rej.text
    assert r_rej.json()["tour"]["status"] == "published"
    assert r_rej.json()["tour"]["title"] == orig_title
    assert r_rej.json()["tour"]["price_per_person"] == orig_price
    assert r_rej.json()["tour"]["auto_delete_at"] is None
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 200

    # Edit again and approve via PATCH /moderate -> applies new info and republishes
    assert (
        pub.patch(
            f"/api/v1/provider/tours/{TOUR_1}",
            headers=h_prov,
            json={"title": "Tour Đã Duyệt Mới", "price_per_person": orig_price + 30000},
        ).status_code
        == 200
    )
    r_pub = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "publish"},
    )
    assert r_pub.status_code == 200, r_pub.text
    live = pub.get(f"/api/v1/tours/{TOUR_1}").json()["tour"]
    assert live["status"] == "published"
    assert live["title"] == "Tour Đã Duyệt Mới"
    assert live["price_per_person"] == orig_price + 30000


def test_admin_delete_tour_rejected_auto_purge_and_subjective_title_confirm(test_env):
    from src.payment.models import Refund
    from src.tour.deletion import purge_expired_rejected_tours
    from src.tour.models import Tour

    pub, adm = test_env["public"], test_env["admin"]
    prov_tok = login_public(pub, "0987654321", "provider123")["access_token"]
    h_prov = _h(prov_tok)
    adm_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    h_adm = _h(adm_tok)

    # 1. Create a new pending_review tour, reject it -> auto_delete_at ~10s
    c1 = pub.post(
        "/api/v1/provider/tours",
        headers=h_prov,
        json={
            "title": "Tour Bị Từ Chối Tự Xóa",
            "craft": "Gốm",
            "duration_minutes": 60,
            "price_per_person": 150000,
            "max_capacity": 8,
            "description": "Tour sẽ bị từ chối và tự động xóa sau 10 giây.",
            "submit_for_review": True,
        },
    )
    assert c1.status_code == 201, c1.text
    rej_tid = c1.json()["tour"]["id"]

    r_rej = adm.patch(
        f"/api/v1/admin/tours/{rej_tid}/moderate",
        headers=h_adm,
        json={"action": "reject", "notes": "Không đạt yêu cầu"},
    )
    assert r_rej.status_code == 200, r_rej.text
    assert r_rej.json()["tour"]["status"] == "rejected"
    assert r_rej.json()["tour"]["auto_delete_at"] is not None

    # Before 10s elapses, purge does not remove it
    with test_env["SessionLocal"]() as s:
        assert purge_expired_rejected_tours(s) == 0
        assert s.get(Tour, rej_tid) is not None

    # Simulate deadline elapsed -> admin_list_tours triggers purge automatically
    with test_env["SessionLocal"]() as s:
        s.get(Tour, rej_tid).auto_delete_at = utc_now() - timedelta(seconds=1)
        s.commit()
    admin_tours = adm.get("/api/v1/admin/tours", headers=h_adm).json()["data"]
    assert all(t["id"] != rej_tid for t in admin_tours)
    with test_env["SessionLocal"]() as s:
        assert s.get(Tour, rej_tid) is None

    # 2. Manual delete on rejected tour succeeds WITHOUT confirm_title
    c2 = pub.post(
        "/api/v1/provider/tours",
        headers=h_prov,
        json={
            "title": "Tour Bị Từ Chối Xóa Ngay",
            "craft": "Gốm",
            "duration_minutes": 60,
            "price_per_person": 160000,
            "max_capacity": 8,
            "description": "Tour bị từ chối và xóa thủ công ngay.",
            "submit_for_review": True,
        },
    )
    rej_tid2 = c2.json()["tour"]["id"]
    adm.patch(
        f"/api/v1/admin/tours/{rej_tid2}/moderate",
        headers=h_adm,
        json={"action": "reject", "notes": "Sai thông tin"},
    )
    r_del_rej = adm.post(f"/api/v1/admin/tours/{rej_tid2}/delete", headers=h_adm, json={})
    assert r_del_rej.status_code == 200, r_del_rej.text
    assert r_del_rej.json()["hard_deleted"] is True

    # 3. Subjective delete on published TOUR_1 requires EXACT title match
    with test_env["SessionLocal"]() as s:
        orig_title = s.get(Tour, TOUR_1).title

    r_bad_confirm = adm.post(
        f"/api/v1/admin/tours/{TOUR_1}/delete",
        headers=h_adm,
        json={"confirm_title": "sai ten tour"},
    )
    assert r_bad_confirm.status_code == 422, r_bad_confirm.text

    r_ok_del = adm.post(
        f"/api/v1/admin/tours/{TOUR_1}/delete",
        headers=h_adm,
        json={"confirm_title": orig_title, "reason": "Quyết định chủ quan của Admin"},
    )
    assert r_ok_del.status_code == 200, r_ok_del.text
    assert r_ok_del.json()["hard_deleted"] is False  # has booking/review history -> soft deleted

    # Hidden from User, Provider, and Admin; future confirmed bk-101 cancelled + refund created
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 404
    assert all(t["id"] != TOUR_1 for t in pub.get("/api/v1/provider/me", headers=h_prov).json()["tours"])
    assert all(t["id"] != TOUR_1 for t in adm.get("/api/v1/admin/tours", headers=h_adm).json()["data"])
    with test_env["SessionLocal"]() as s:
        bk101 = s.get(Booking, "bk-101")
        assert bk101.status == "cancelled"
        assert bk101.cancelled_reason == "tour_deleted"
        assert s.query(Refund).filter(Refund.booking_id == "bk-101", Refund.status == "pending").first() is not None

    # Audit log hash chain remains intact
    chain = adm.post("/api/v1/admin/audit-logs/verify-chain", headers=h_adm).json()
    assert chain["ok"] is True


def test_booking_payment_status_cashflow_consistency_and_refund_lifecycle(test_env):
    from src.common.time_utils import get_vn_date_str
    from src.payment.models import Refund

    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _customer(pub)
    adm_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    h_adm = _h(adm_tok)

    def _mk_slot(sid: str, hours_from_now: float):
        now = utc_now()
        with SessionLocal() as s:
            s.add(
                TourSession(
                    id=sid,
                    tour_id=TOUR_1,
                    date=get_vn_date_str(max(1, int(hours_from_now // 24) + 1)),
                    start_time=f"{int(hours_from_now) % 24:02d}:00",
                    start_at=now + timedelta(hours=hours_from_now),
                    end_at=now + timedelta(hours=hours_from_now + 2),
                    capacity=10,
                    booked_count=0,
                    status="open",
                )
            )
            s.commit()

    def _book_paid(sid: str, idem: str):
        r = _book(pub, h_cust, sid, idem)
        assert r.status_code == 201, r.text
        bk = r.json()["booking"]
        w = pub.post(f"/api/v1/dev/mock-gateway/{bk['order_ref']}/complete?status=PAID")
        assert w.status_code == 200, w.text
        return pub.get(f"/api/v1/bookings/{bk['id']}", headers=h_cust).json()["booking"]

    _mk_slot("slot-cf-near", 10)
    _mk_slot("slot-cf-mid", 30)
    _mk_slot("slot-cf-far", 72)

    # A) Paid booking cancelled <24h => cancelled + non_refundable + retained == total_price + no Refund
    bk_near = _book_paid("slot-cf-near", "cf-near-1")
    can_near = pub.post(f"/api/v1/bookings/{bk_near['id']}/cancel", headers=h_cust)
    assert can_near.status_code == 200, can_near.text
    b_near_after = can_near.json()["booking"]
    assert b_near_after["status"] == "cancelled"
    assert b_near_after["payment_status"] == "non_refundable"
    assert b_near_after["refund_amount"] == 0
    assert b_near_after["retained_amount"] == bk_near["total_amount"]
    with SessionLocal() as s:
        assert s.query(Refund).filter(Refund.booking_id == bk_near["id"]).count() == 0

    # B) Paid booking cancelled 24-48h (50%) => refund_pending -> done => refunded + partially_refunded
    bk_mid = _book_paid("slot-cf-mid", "cf-mid-1")
    can_mid = pub.post(f"/api/v1/bookings/{bk_mid['id']}/cancel", headers=h_cust)
    assert can_mid.status_code == 200, can_mid.text
    b_mid_pend = can_mid.json()["booking"]
    assert b_mid_pend["status"] == "cancelled"
    assert b_mid_pend["payment_status"] == "refund_pending"
    expected_ref = round(bk_mid["total_amount"] * 50 / 100)
    assert b_mid_pend["refund_amount"] == expected_ref
    assert b_mid_pend["retained_amount"] == bk_mid["total_amount"] - expected_ref

    with SessionLocal() as s:
        ref_mid_id = s.query(Refund).filter(Refund.booking_id == bk_mid["id"]).one().id
    adm.patch(f"/api/v1/admin/refunds/{ref_mid_id}", headers=h_adm, json={"action": "approve"})
    adm.post("/api/v1/admin/refunds/process-approved", headers=h_adm)
    b_mid_done = pub.get(f"/api/v1/bookings/{bk_mid['id']}", headers=h_cust).json()["booking"]
    assert b_mid_done["status"] == "refunded"
    assert b_mid_done["payment_status"] == "partially_refunded"
    assert b_mid_done["retained_amount"] == bk_mid["total_amount"] - expected_ref

    # C) Admin rejecting a pending refund => refund_rejected + clears booking.refund_amount
    bk_far = _book_paid("slot-cf-far", "cf-far-1")
    can_far = pub.post(f"/api/v1/bookings/{bk_far['id']}/cancel", headers=h_cust)
    assert can_far.status_code == 200
    with SessionLocal() as s:
        ref_far_id = s.query(Refund).filter(Refund.booking_id == bk_far["id"]).one().id
    rej_res = adm.patch(
        f"/api/v1/admin/refunds/{ref_far_id}",
        headers=h_adm,
        json={"action": "reject", "notes": "Không hợp lệ"},
    )
    assert rej_res.status_code == 200
    b_far_after = pub.get(f"/api/v1/bookings/{bk_far['id']}", headers=h_cust).json()["booking"]
    assert b_far_after["payment_status"] == "refund_rejected"
    assert b_far_after["refund_amount"] == 0
    assert b_far_after["retained_amount"] == bk_far["total_amount"]

    # D) Late payment on expired booking sets refund_amount & refund_pending
    r_late = _book(pub, h_cust, "slot-cf-far", "cf-late-1")
    assert r_late.status_code == 201
    bk_late = r_late.json()["booking"]
    wh_late = pub.post(
        f"/api/v1/dev/mock-gateway/{bk_late['order_ref']}/complete?status=PAID&simulate_late=true"
    )
    assert wh_late.status_code == 200
    b_late_after = pub.get(f"/api/v1/bookings/{bk_late['id']}", headers=h_cust).json()["booking"]
    assert b_late_after["status"] == "expired"
    assert b_late_after["payment_status"] == "refund_pending"
    assert b_late_after["refund_amount"] == bk_late["total_amount"]
    assert b_late_after["retained_amount"] == 0

    # E) Admin analytics overview matches sum of booking retained amounts
    ov = adm.get("/api/v1/admin/analytics/overview", headers=h_adm).json()["overview"]
    adm_bks = adm.get("/api/v1/admin/bookings", headers=h_adm).json()["data"]
    sum_retained = sum(int(x["retained_amount"] or 0) for x in adm_bks)
    assert ov["total_gmv"] == sum_retained
    assert ov["paid_bookings"] == sum(1 for x in adm_bks if int(x["retained_amount"] or 0) > 0)


def test_tour_suspend_archive_cascades_and_booking_metadata_when_hidden(test_env):
    from src.common.time_utils import get_vn_date_str
    from src.payment.models import Refund
    from src.tour.models import Tour

    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _customer(pub)
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    # Create a near (<24h) slot for suspension refund waiver check
    now = utc_now()
    with SessionLocal() as s:
        s.add(
            TourSession(
                id="slot-susp-near",
                tour_id=TOUR_1,
                date=get_vn_date_str(1),
                start_time="08:00",
                start_at=now + timedelta(hours=8),
                end_at=now + timedelta(hours=10),
                capacity=10,
                booked_count=0,
                status="open",
            )
        )
        s.commit()

    # Create 1 pending hold + 1 confirmed <24h booking
    bk_conf = _book(pub, h_cust, "slot-susp-near", "susp-conf-1").json()["booking"]
    pub.post(f"/api/v1/dev/mock-gateway/{bk_conf['order_ref']}/complete?status=PAID")
    bk_pend = _book(pub, h_cust, "slot-3", "susp-pend-1").json()["booking"]

    # When tour enters pending_review after edit, booking still serializes tour_title & slot metadata
    pub.patch(f"/api/v1/provider/tours/{TOUR_1}", headers=h_prov, json={"price_per_person": 275000})
    detail_hidden = pub.get(f"/api/v1/bookings/{bk_conf['id']}", headers=h_cust).json()["booking"]
    assert detail_hidden["tour_title"]
    assert detail_hidden["tour_status"] == "pending_review"
    assert detail_hidden["slot_date"]
    assert detail_hidden["slot_start_time"] == "08:00"
    assert detail_hidden["effective_refund_percent"] == 0  # <24h while tour only pending_review

    # Restore to published, then suspend -> pending hold cancelled, confirmed booking stays with 100% waiver
    adm.post(f"/api/v1/admin/tours/{TOUR_1}/revision", headers=h_adm, json={"action": "reject", "notes": "giu ban cu"})
    susp = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "suspend", "notes": "Tam kiem tra an toan"},
    )
    assert susp.status_code == 200, susp.text
    with SessionLocal() as s:
        assert s.get(Booking, bk_pend["id"]).status == "cancelled"
        assert s.get(Booking, bk_pend["id"]).cancelled_reason == "tour_suspended"
    detail_susp = pub.get(f"/api/v1/bookings/{bk_conf['id']}", headers=h_cust).json()["booking"]
    assert detail_susp["effective_refund_percent"] == 100

    # Customer cancelling confirmed booking while tour is suspended receives 100% refund
    can_susp = pub.post(f"/api/v1/bookings/{bk_conf['id']}/cancel", headers=h_cust)
    assert can_susp.status_code == 200
    assert can_susp.json()["refund_percent"] == 100
    assert can_susp.json()["refund_amount"] == bk_conf["total_amount"]

    # Archive tour cancels future confirmed bk-101 & creates pending refund + rejects pending revisions
    arch = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "archive", "notes": "Ngung hoat dong"},
    )
    assert arch.status_code == 200, arch.text
    with SessionLocal() as s:
        assert s.get(Tour, TOUR_1).status == "archived"
        bk101 = s.get(Booking, "bk-101")
        assert bk101.status == "cancelled"
        assert bk101.cancelled_reason == "tour_archived"
        assert s.query(Refund).filter(Refund.booking_id == "bk-101", Refund.status == "pending").first() is not None


def test_project_wide_validation_errors_are_clear_vietnamese_and_trim_safe(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _customer(pub)
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    # 1. Admin login trims valid email & rejects invalid email with specific Vietnamese 422
    adm_trim = adm.post(
        "/api/v1/admin/login",
        json={"email": "  admin@disansong.vn  ", "password": "Admin@123456"},
    )
    assert adm_trim.status_code == 200, adm_trim.text
    h_adm = _h(adm_trim.json()["access_token"])  # Single active admin session
    adm_bad = adm.post(
        "/api/v1/admin/login",
        json={"email": "not-an-email", "password": "Admin@123456"},
    )
    assert adm_bad.status_code == 422
    assert "Email quản trị" in adm_bad.json()["message"]

    # 2. Booking: whitespace-only name rejected, whitespace email normalized to None, invalid email rejected, guests > 50 allowed
    bad_bname = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "val-bname"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "   ",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    assert bad_bname.status_code == 422
    assert "Họ và tên" in bad_bname.json()["message"]

    bad_bemail = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "val-bemail"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Khach Hop Le",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
            "visitor_email": "bad-email",
        },
    )
    assert bad_bemail.status_code == 422
    assert "Email" in bad_bemail.json()["message"]

    ws_bemail = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "val-wsemail"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Khach Email Trong",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
            "visitor_email": "   ",
        },
    )
    assert ws_bemail.status_code == 201, ws_bemail.text
    assert ws_bemail.json()["booking"]["visitor_email"] is None

    # Raise tour/slot capacity to 60 and verify guests > 50 succeeds
    from src.common.time_utils import get_vn_date_str
    from src.tour.models import Tour

    with SessionLocal() as s:
        t = s.get(Tour, TOUR_1)
        t.max_capacity = 60
        s.add(
            TourSession(
                id="slot-big-60",
                tour_id=TOUR_1,
                date=get_vn_date_str(12),
                start_time="15:00",
                start_at=utc_now() + timedelta(days=12),
                end_at=utc_now() + timedelta(days=12, hours=2),
                capacity=60,
                booked_count=0,
                status="open",
            )
        )
        s.commit()
    big_bk = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "val-guests-55"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-big-60",
            "guests": 55,
            "visitor_name": "Doan Lon",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    assert big_bk.status_code == 201, big_bk.text
    assert big_bk.json()["booking"]["guests"] == 55

    # Raw Pydantic type error returns field-aware Vietnamese message
    raw_type_err = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "val-type-err"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": "abc",
            "visitor_name": "Khach",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    assert raw_type_err.status_code == 422
    assert "Số lượng khách" in raw_type_err.json()["message"]

    # 3. Tour create & update reject whitespace / out-of-range fields with Vietnamese 422
    base_tour = {
        "title": "Tour Gom Hop Le",
        "craft": "Gốm",
        "duration_minutes": 120,
        "price_per_person": 250000,
        "max_capacity": 12,
        "description": "Mo ta chi tiet hop le cho tour gom.",
    }
    for bad_over, expected_kw in [
        ({"title": "   "}, "Tên trải nghiệm"),
        ({"description": "   "}, "Mô tả"),
        ({"duration_minutes": 900}, "720"),
        ({"max_capacity": 120}, "100"),
        ({"price_per_person": 0}, "lớn hơn 0"),
    ]:
        r = pub.post("/api/v1/provider/tours", headers=h_prov, json={**base_tour, **bad_over})
        assert r.status_code == 422, r.text
        assert expected_kw in r.json()["message"]

    r_upd = pub.patch(f"/api/v1/provider/tours/{TOUR_1}", headers=h_prov, json={"title": "   "})
    assert r_upd.status_code == 422
    assert "Tên trải nghiệm" in r_upd.json()["message"]

    # 4. Slots reject invalid weekdays and capacity <= 0
    for bad_weekdays in ([], [7]):
        r_rec = pub.post(
            "/api/v1/provider/slots/recurring",
            headers=h_prov,
            json={
                "tour_id": TOUR_1,
                "start_date": get_vn_date_str(15),
                "end_date": get_vn_date_str(20),
                "weekdays": bad_weekdays,
                "start_time": "09:00",
                "capacity": 10,
            },
        )
        assert r_rec.status_code == 422, r_rec.text
        assert "thứ" in r_rec.json()["message"].lower()

    r_cap0 = pub.post(
        "/api/v1/provider/slots",
        headers=h_prov,
        json={"tour_id": TOUR_1, "date": get_vn_date_str(15), "start_time": "09:00", "capacity": 0},
    )
    assert r_cap0.status_code == 422
    assert "Sức chứa" in r_cap0.json()["message"]

    # 5. Reviews & provider reply reject empty/whitespace text with Vietnamese 422
    r_rev = pub.post("/api/v1/reviews", headers=h_cust, json={"booking_id": "bk-103", "rating": 5, "comment": "   "})
    assert r_rev.status_code == 422
    assert "đánh giá" in r_rev.json()["message"].lower()

    r_rep = pub.post("/api/v1/provider/reviews/rev-1/reply", headers=h_prov, json={"reply": "   "})
    assert r_rep.status_code == 422
    assert "phản hồi" in r_rep.json()["message"].lower()

    # 6. Admin endpoints reject bad commission_rate, refund policies, and whitespace config reason
    with SessionLocal() as s:
        prov_id = s.query(Provider).first().id
    r_comm = adm.patch(
        f"/api/v1/admin/providers/{prov_id}/verify",
        headers=h_adm,
        json={"action": "approve", "commission_rate": 80},
    )
    assert r_comm.status_code == 422
    assert "chiết khấu" in r_comm.json()["message"].lower()

    r_pol_neg = adm.put(
        "/api/v1/admin/refund-policies",
        headers=h_adm,
        json={"policies": [{"hours_before": -5, "refund_percent": 50}]},
    )
    assert r_pol_neg.status_code == 422
    assert "không được âm" in r_pol_neg.json()["message"].lower()

    r_pol_pct = adm.put(
        "/api/v1/admin/refund-policies",
        headers=h_adm,
        json={"policies": [{"hours_before": 24, "refund_percent": 150}]},
    )
    assert r_pol_pct.status_code == 422
    assert "0%" in r_pol_pct.json()["message"]

    r_cfg_reason = adm.patch(
        "/api/v1/admin/config",
        headers=h_adm,
        json={"key": "booking_hold_minutes", "value": 15, "reason": "   "},
    )
    assert r_cfg_reason.status_code == 422
    assert "lý do" in r_cfg_reason.json()["message"].lower()
