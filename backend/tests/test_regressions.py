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
