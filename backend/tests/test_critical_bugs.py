from datetime import timedelta

from src.booking.models import Booking
from src.common.time_utils import get_vn_date_str, parse_vn_slot_datetime, utc_now
from src.payment.models import Refund
from src.scheduler.jobs import sweep_expired_holds
from src.tour.models import Tour, TourSession
from tests.conftest import (
    login_admin,
    login_public,
)


def test_bug1_customer_and_provider_cannot_confirm_payment_only_super_admin_or_webhook(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]

    cust = login_public(pub, "0901234567", "password123")
    headers_cust = {"Authorization": f"Bearer {cust['access_token']}"}

    # Customer creates booking
    res = pub.post(
        "/api/v1/bookings",
        headers={**headers_cust, "Idempotency-Key": "bug1-key-1"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-1",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201
    bk = res.json()["booking"]
    assert bk["status"] == "pending"
    assert bk["checkin_token"] is None  # No QR issued before payment!

    # Customer cannot hit confirm-payment on public API (no such route) or admin API (403)
    assert pub.post(f"/api/v1/bookings/{bk['id']}/confirm-payment", headers=headers_cust).status_code in (404, 405)
    assert adm.post(f"/api/v1/admin/bookings/{bk['id']}/confirm-payment", headers=headers_cust).status_code in (401, 403)

    # Provider also cannot hit confirm-payment on admin API (401/403)
    prov = login_public(pub, "0987654321", "provider123")
    res_prov = adm.post(
        f"/api/v1/admin/bookings/{bk['id']}/confirm-payment",
        headers={
            "Authorization": f"Bearer {prov['access_token']}",
        },
    )
    assert res_prov.status_code in (401, 403)

    # Super Admin confirms payment -> confirmed
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    res_sa = adm.post(
        f"/api/v1/admin/bookings/{bk['id']}/confirm-payment",
        headers={
            "Authorization": f"Bearer {sa['access_token']}",
        },
        json={"note": "Đã đối soát chuyển khoản VietQR"},
    )
    assert res_sa.status_code == 200
    assert res_sa.json()["booking"]["status"] == "confirmed"

    # Now customer fetches detail and gets signed ES256 checkin_token
    detail = pub.get(f"/api/v1/bookings/{bk['id']}", headers=headers_cust)
    assert detail.status_code == 200
    assert detail.json()["booking"]["checkin_token"] is not None


def test_bug2_checkin_and_complete_strict_provider_ownership_and_single_use_qr(test_env):
    pub = test_env["public"]

    cust = login_public(pub, "0901234567", "password123")
    prov1 = login_public(pub, "0987654321", "provider123")  # Owns bk-101
    prov2 = login_public(pub, "0912345678", "provider123")  # Khung cửi Vạn Phúc (NOT owner!)

    # 1. Unauthenticated / Customer denied
    assert pub.post("/api/v1/provider/checkin", json={"code": "DSS-849201"}).status_code == 401
    assert (
        pub.post(
            "/api/v1/provider/checkin",
            headers={"Authorization": f"Bearer {cust['access_token']}"},
            json={"code": "DSS-849201"},
        ).status_code
        == 403
    )
    assert (
        pub.post(
            "/api/v1/provider/bookings/bk-101/complete",
            headers={"Authorization": f"Bearer {cust['access_token']}"},
        ).status_code
        == 403
    )

    # 2. Customer reads signed ES256 QR token for confirmed bk-101;
    #    booking code fallback still enforces validation, ownership, and operating window
    bk_detail = pub.get(
        "/api/v1/bookings/bk-101",
        headers={"Authorization": f"Bearer {cust['access_token']}"},
    ).json()["booking"]
    qr_token = bk_detail["checkin_token"]
    assert qr_token

    empty_res = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
        json={},
    )
    assert empty_res.status_code == 422
    assert empty_res.json()["code"] == "VALIDATION_ERROR"

    bad_code_res = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
        json={"code": "BADCODE"},
    )
    assert bad_code_res.status_code == 422
    assert bad_code_res.json()["code"] == "VALIDATION_ERROR"

    other_code_res = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov2['access_token']}"},
        json={"code": "DSS-849201"},
    )
    assert other_code_res.status_code == 403
    assert other_code_res.json()["code"] == "NOT_OWNER"

    early_code_res = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
        json={"code": "DSS-849201"},
    )
    assert early_code_res.status_code == 409
    assert early_code_res.json()["code"] == "CHECKIN_WINDOW"

    # 3. Other provider gets 403 NOT_OWNER even with customer's QR token
    other_res = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov2['access_token']}"},
        json={"token": qr_token},
    )
    assert other_res.status_code == 403
    assert other_res.json()["code"] == "NOT_OWNER"

    # 4. Cannot complete before check-in (BAD_STATE)
    bad_comp = pub.post(
        "/api/v1/provider/bookings/bk-101/complete",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
    )
    assert bad_comp.status_code == 409
    assert bad_comp.json()["code"] == "BAD_STATE"

    # P0 windows: the session must be in progress for check-in/complete (seed slot is days ahead)
    with test_env["SessionLocal"]() as s:
        slot = s.get(TourSession, "slot-1")
        slot.start_at = utc_now() - timedelta(minutes=30)
        slot.end_at = slot.start_at + timedelta(minutes=120)
        s.commit()

    # 5. Owner provider checks in using signed QR token -> success
    ok_checkin = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
        json={"token": qr_token},
    )
    assert ok_checkin.status_code == 200
    assert ok_checkin.json()["booking"]["status"] == "checked_in"

    # 6. Replay same QR token -> 409 TOKEN_REUSED
    replay = pub.post(
        "/api/v1/provider/checkin",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
        json={"token": qr_token},
    )
    assert replay.status_code == 409
    assert replay.json()["code"] == "TOKEN_REUSED"

    # 7. Owner provider completes booking -> completed + stamp created
    ok_comp = pub.post(
        "/api/v1/provider/bookings/bk-101/complete",
        headers={"Authorization": f"Bearer {prov1['access_token']}"},
    )
    assert ok_comp.status_code == 200
    assert ok_comp.json()["booking"]["status"] == "completed"


def test_bug3_hold_expiry_sweeper_releases_seats_and_late_payment_creates_refund(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    headers_cust = {"Authorization": f"Bearer {cust['access_token']}"}

    with SessionLocal() as db:
        before_booked = db.query(TourSession).filter(TourSession.id == "slot-3").one().booked_count

    res = pub.post(
        "/api/v1/bookings",
        headers={**headers_cust, "Idempotency-Key": "bug3-hold-test"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-3",
            "guests": 3,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201
    bk = res.json()["booking"]
    order_ref = bk["order_ref"]

    # Force hold expiration in DB
    with SessionLocal() as db:
        row = db.query(Booking).filter(Booking.id == bk["id"]).one()
        assert db.query(TourSession).filter(TourSession.id == "slot-3").one().booked_count == before_booked + 3
        row.hold_expires_at = utc_now() - timedelta(minutes=1)
        db.commit()

    # Sweeper expires booking & releases 3 seats
    with SessionLocal() as db:
        expired_cnt = sweep_expired_holds(db)
        db.commit()
        assert expired_cnt >= 1
        assert db.query(Booking).filter(Booking.id == bk["id"]).one().status == "expired"
        assert db.query(TourSession).filter(TourSession.id == "slot-3").one().booked_count == before_booked

    # Late payment arrives after expiry -> creates pending late_payment refund, does NOT re-take seats!
    wh = pub.post(f"/api/v1/dev/mock-gateway/{order_ref}/complete?status=PAID")
    assert wh.status_code == 200
    assert wh.json()["outcome"] == "late_payment"

    with SessionLocal() as db:
        assert db.query(TourSession).filter(TourSession.id == "slot-3").one().booked_count == before_booked
        ref = db.query(Refund).filter(Refund.booking_id == bk["id"], Refund.reason == "late_payment").first()
        assert ref is not None
        assert ref.status == "pending"
        assert ref.amount == bk["total_amount"]


def test_bug4_vn_timezone_and_prd_tiered_refund_policy(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    headers_cust = {"Authorization": f"Bearer {cust['access_token']}"}

    # Verify VN UTC+7 conversion (09:00 VN == 02:00 UTC)
    vn_dt = parse_vn_slot_datetime("2026-12-20", "09:00")
    assert vn_dt.hour == 2

    # Create 3 slots relative to REAL utc_now: +72h (100% refund), +36h (50%), +6h (0%)
    with SessionLocal() as db:
        tour = db.query(Tour).filter(Tour.id == "b0000000-0000-4000-8000-000000000001").one()
        now = utc_now()
        s72 = TourSession(
            id="slot-72h",
            tour_id=tour.id,
            date=get_vn_date_str(3),
            start_time="15:00",
            start_at=now + timedelta(hours=72),
            end_at=now + timedelta(hours=74),
            capacity=10,
            booked_count=0,
            status="open",
        )
        s36 = TourSession(
            id="slot-36h",
            tour_id=tour.id,
            date=get_vn_date_str(2),
            start_time="10:00",
            start_at=now + timedelta(hours=36),
            end_at=now + timedelta(hours=38),
            capacity=10,
            booked_count=0,
            status="open",
        )
        s6 = TourSession(
            id="slot-6h",
            tour_id=tour.id,
            date=get_vn_date_str(0),
            start_time="23:00",
            start_at=now + timedelta(hours=6),
            end_at=now + timedelta(hours=8),
            capacity=10,
            booked_count=0,
            status="open",
        )
        db.add_all([s72, s36, s6])
        db.commit()

    expected = [("slot-72h", 100), ("slot-36h", 50), ("slot-6h", 0)]
    for idx, (slot_id, pct) in enumerate(expected):
        bk = pub.post(
            "/api/v1/bookings",
            headers={**headers_cust, "Idempotency-Key": f"bug4-{idx}"},
            json={
                "tour_id": "b0000000-0000-4000-8000-000000000001",
                "slot_id": slot_id,
                "guests": 1,
                "visitor_name": "Nguyễn Minh Anh",
                "visitor_cccd": "001201012345",
                "visitor_phone": "0901234567",
            },
        ).json()["booking"]
        pub.post(f"/api/v1/dev/mock-gateway/{bk['order_ref']}/complete?status=PAID")
        cancel = pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=headers_cust)
        assert cancel.status_code == 200
        assert cancel.json()["refund_percent"] == pct
        assert cancel.json()["refund_amount"] == round(bk["total_amount"] * pct / 100)
