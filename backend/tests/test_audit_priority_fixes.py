"""Regression tests for priority-ordered audit fixes and business decisions."""

import json
import uuid
from datetime import timedelta

from src.auth.models import User
from src.auth.service import normalize_phone
from src.booking.models import Booking
from src.booking.webhook import handle_payment_webhook
from src.common.time_utils import get_vn_date_str, utc_now
from src.passport.models import PassportStamp
from src.passport.service import compute_passport_summary
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment, Refund
from src.payment.service import _is_large_refund
from src.scheduler.jobs import cleanup_stale_unpaid_bookings
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_admin, login_public

PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
TOUR_1 = "b0000000-0000-4000-8000-000000000001"  # Gốm (post-craft)
TOUR_3 = "b0000000-0000-4000-8000-000000000003"  # Tò he (take-home)
CCCD = "001201012345"


def _h(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


_SLOT_SEQ = 0


def _create_slot(SessionLocal, *, tour_id: str = TOUR_1, hours_ahead: float = 72, capacity: int = 10) -> str:
    global _SLOT_SEQ
    _SLOT_SEQ += 1
    now = utc_now()
    sid = f"slot-aud-{uuid.uuid4().hex[:8]}"
    day_off = 10 + (_SLOT_SEQ // 24)
    hh = (_SLOT_SEQ % 24)
    start_time = f"{hh:02d}:{(15 + _SLOT_SEQ) % 60:02d}"
    with SessionLocal() as db:
        db.add(
            TourSession(
                id=sid,
                tour_id=tour_id,
                date=get_vn_date_str(day_off),
                start_time=start_time,
                start_at=now + timedelta(hours=hours_ahead),
                end_at=now + timedelta(hours=hours_ahead + 2),
                capacity=capacity,
                booked_count=0,
                status="open",
            )
        )
        db.commit()
    return sid


def _book(pub, headers, *, tour_id: str = TOUR_1, slot_id: str, guests: int = 1):
    res = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": f"aud-{uuid.uuid4().hex[:10]}"},
        json={
            "tour_id": tour_id,
            "slot_id": slot_id,
            "guests": guests,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": CCCD,
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["booking"]


def _send_signed_webhook(db, order_ref: str, amount: int, status: str = "PAID"):
    payload = {
        "order_ref": order_ref,
        "transaction_code": f"TXN-{uuid.uuid4().hex[:8].upper()}",
        "amount": amount,
        "currency": "VND",
        "status": status,
        "event_type": f"payment.{status.lower()}",
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    sig = get_payment_adapter().sign_webhook_bytes(raw)
    return handle_payment_webhook(db, signature=sig, raw_body=raw)


def test_cleanup_24h_floor_protects_recent_expired_booking_for_late_webhook(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    slot_id = _create_slot(SessionLocal)
    bk = _book(pub, h_cust, slot_id=slot_id)

    with SessionLocal() as db:
        row = db.get(Booking, bk["id"])
        row.status = "expired"
        row.hold_expires_at = utc_now() - timedelta(minutes=10)
        row.updated_at = utc_now() - timedelta(minutes=10)
        db.commit()

        # Even if caller passes older_than_hours=0, 24h floor protects recent booking
        res = cleanup_stale_unpaid_bookings(db, older_than_hours=0)
        db.commit()
        assert res["cleaned_bookings"] == 0
        assert db.get(Booking, bk["id"]) is not None

        # Late PAID webhook arrives and cleanly queues a refund
        wh = _send_signed_webhook(db, bk["order_ref"], bk["total_amount"], "PAID")
        assert wh["outcome"] == "late_payment"
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).count() == 1


def test_failed_payment_not_resurrected_and_demo_pay_still_works(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    # 1. Normal demo-pay still works cleanly on pending hold
    slot_ok = _create_slot(SessionLocal)
    bk_ok = _book(pub, h_cust, slot_id=slot_ok)
    demo_ok = pub.post(f"/api/v1/bookings/{bk_ok['id']}/demo-pay", headers=h_cust)
    assert demo_ok.status_code == 200, demo_ok.text
    assert demo_ok.json()["outcome"] == "confirmed"

    # 2. Failed payment cannot be resurrected by demo-pay or webhook confirm
    slot_fail = _create_slot(SessionLocal)
    bk_fail = _book(pub, h_cust, slot_id=slot_fail)
    with SessionLocal() as db:
        pay = db.query(Payment).filter(Payment.booking_id == bk_fail["id"]).one()
        pay.status = "failed"
        pay.transaction_code = "ORIG-FAIL-TXN"
        db.commit()
        old_order_ref = pay.order_ref

    demo_blocked = pub.post(f"/api/v1/bookings/{bk_fail['id']}/demo-pay", headers=h_cust)
    assert demo_blocked.status_code == 409

    # Admin confirm creates a fresh manual_admin Payment row instead of overwriting the failed Payment
    adm_conf = adm.post(
        f"/api/v1/admin/bookings/{bk_fail['id']}/confirm-payment",
        headers=h_adm,
        json={"note": "Đối soát chuyển khoản tay"},
    )
    assert adm_conf.status_code == 200, adm_conf.text
    with SessionLocal() as db:
        orig_pay = db.query(Payment).filter(Payment.order_ref == old_order_ref).one()
        assert orig_pay.status == "failed"
        assert orig_pay.transaction_code == "ORIG-FAIL-TXN"
        manual_pay = (
            db.query(Payment)
            .filter(Payment.booking_id == bk_fail["id"], Payment.gateway == "manual_admin")
            .one()
        )
        assert manual_pay.status == "paid"

    # 3. Late PAID on a failed payment while booking is still pending queues refund instead of confirming
    slot_pend = _create_slot(SessionLocal)
    bk_pend = _book(pub, h_cust, slot_id=slot_pend)
    with SessionLocal() as db:
        pay = db.query(Payment).filter(Payment.booking_id == bk_pend["id"]).one()
        pay.status = "failed"
        db.commit()
        wh = _send_signed_webhook(db, pay.order_ref, bk_pend["total_amount"], "PAID")
        assert wh["outcome"] == "late_payment"
        assert db.get(Booking, bk_pend["id"]).status == "pending"
        assert db.query(Refund).filter(Refund.booking_id == bk_pend["id"]).count() == 1


def test_webhook_and_demo_pay_reject_cancelled_or_started_slot(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])

    slot_id = _create_slot(SessionLocal)
    bk = _book(pub, h_cust, slot_id=slot_id)
    with SessionLocal() as db:
        s = db.get(TourSession, slot_id)
        s.status = "cancelled"
        db.commit()

    assert pub.post(f"/api/v1/bookings/{bk['id']}/demo-pay", headers=h_cust).status_code == 409
    with SessionLocal() as db:
        wh = _send_signed_webhook(db, bk["order_ref"], bk["total_amount"], "PAID")
        assert wh["outcome"] == "late_payment"
        assert db.get(Booking, bk["id"]).status == "expired"
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).count() == 1


def test_checkin_method_post_craft_and_state_guards(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]
    h_cust = _h(login_public(pub, "0901234567", "password123")["access_token"])
    h_prov1 = _h(login_public(pub, "0987654321", "provider123")["access_token"])

    # Confirm Gốm booking (post-craft required) and check-in via QR token
    slot_gom = _create_slot(SessionLocal, tour_id=TOUR_1, hours_ahead=-0.5)
    with SessionLocal() as db:
        s = db.get(TourSession, slot_gom)
        s.start_at = utc_now() + timedelta(minutes=5)
        db.commit()
    bk_gom = _book(pub, h_cust, tour_id=TOUR_1, slot_id=slot_gom)
    pub.post(f"/api/v1/bookings/{bk_gom['id']}/demo-pay", headers=h_cust)
    qr_tok = pub.get(f"/api/v1/bookings/{bk_gom['id']}", headers=h_cust).json()["booking"]["checkin_token"]
    with SessionLocal() as db:
        s = db.get(TourSession, slot_gom)
        s.start_at = utc_now() - timedelta(minutes=20)
        s.end_at = utc_now() + timedelta(minutes=100)
        db.commit()

    chk_qr = pub.post("/api/v1/provider/checkin", headers=h_prov1, json={"token": qr_tok})
    assert chk_qr.status_code == 200, chk_qr.text
    assert chk_qr.json()["booking"]["checkin_method"] == "qr"
    assert chk_qr.json()["booking"]["craft_status"] == "crafting"

    # Confirm Tò he booking (take-home, no post-craft) and check-in via code_fallback
    with SessionLocal() as db:
        t3_prov_id = db.get(Tour, TOUR_3).provider_id
        t3_owner_phone = db.get(User, db.get(Provider, t3_prov_id).user_id).phone
    h_prov2 = _h(login_public(pub, t3_owner_phone, "provider123")["access_token"])
    slot_tohe = _create_slot(SessionLocal, tour_id=TOUR_3, hours_ahead=1)
    bk_tohe = _book(pub, h_cust, tour_id=TOUR_3, slot_id=slot_tohe)
    pub.post(f"/api/v1/bookings/{bk_tohe['id']}/demo-pay", headers=h_cust)
    with SessionLocal() as db:
        s = db.get(TourSession, slot_tohe)
        s.start_at = utc_now() - timedelta(minutes=15)
        s.end_at = utc_now() + timedelta(minutes=75)
        db.commit()

    chk_code = pub.post("/api/v1/provider/checkin", headers=h_prov2, json={"code": bk_tohe["code"]})
    assert chk_code.status_code == 200, chk_code.text
    assert chk_code.json()["booking"]["checkin_method"] == "code_fallback"
    assert chk_code.json()["booking"]["craft_status"] == "none"

    # Cancelled session blocks complete
    with SessionLocal() as db:
        db.get(TourSession, slot_tohe).status = "cancelled"
        db.commit()
    assert (
        pub.post(f"/api/v1/provider/bookings/{bk_tohe['id']}/complete", headers=h_prov2).status_code
        == 409
    )

    # Suspended tour blocks complete on already checked-in booking
    with SessionLocal() as db:
        db.get(Tour, TOUR_1).status = "suspended"
        db.commit()
    assert (
        pub.post(f"/api/v1/provider/bookings/{bk_gom['id']}/complete", headers=h_prov1).status_code
        == 409
    )


def test_passport_used_vouchers_tour_duration_partial_gd_and_misc_guards(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    cust = login_public(pub, "0901234567", "password123")
    uid = cust["user"]["id"]
    h_cust = _h(cust["access_token"])
    h_prov = _h(login_public(pub, "0987654321", "provider123")["access_token"])
    h_adm = _h(login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"])

    # 1. Used voucher excluded from unlocked_vouchers and listed in used_vouchers
    with SessionLocal() as db:
        crafts = ["Gốm", "Dệt", "Nón lá", "Sơn mài", "Tò he"]
        for i, craft in enumerate(crafts):
            bid = f"bk-pp-aud-{i}"
            db.add(
                Booking(
                    id=bid,
                    code=f"DSS-PPA{i:03d}",
                    user_id=uid,
                    session_id="slot-1",
                    tour_id=TOUR_1,
                    provider_id=PROVIDER_1,
                    visitor_name="Test",
                    visitor_cccd=CCCD,
                    visitor_phone="0901234567",
                    status="completed",
                    guest_count=1,
                    total_price=200000,
                    voucher_code="DISAN10" if i == 0 else None,
                    idempotency_key=f"pp-aud-{i}",
                    request_hash="h",
                    hold_expires_at=utc_now(),
                )
            )
            db.flush()
            db.add(
                PassportStamp(
                    user_id=uid,
                    provider_id=PROVIDER_1,
                    tour_id=TOUR_1,
                    booking_id=bid,
                    title=f"Stamp {i}",
                    village="V",
                    craft=craft,
                )
            )
        db.commit()
        summary = compute_passport_summary(db, uid)
        assert "DISAN10" in summary["used_vouchers"]
        assert "DISAN10" not in summary["unlocked_vouchers"]
        assert "DISAN15" in summary["unlocked_vouchers"]
        assert _is_large_refund(db, 1_000_000) is True  # exact threshold equality

    # 2. normalize_phone strips redundant 0 after +84
    assert normalize_phone("+840912345678") == "0912345678"
    assert normalize_phone("840912345678") == "0912345678"

    # 3. /bookings/me and /provider/bookings include total
    me_res = pub.get("/api/v1/bookings/me", headers=h_cust).json()
    prov_res = pub.get("/api/v1/provider/bookings", headers=h_prov).json()
    assert isinstance(me_res["total"], int) and me_res["total"] >= len(me_res["bookings"])
    assert isinstance(prov_res["total"], int) and prov_res["total"] >= len(prov_res["bookings"])

    # 4. Partial group_discount update keeps omitted field & duration_minutes syncs future open slot end_at
    slot_dur = _create_slot(SessionLocal, tour_id=TOUR_1, hours_ahead=96)
    draft_res = pub.post(
        "/api/v1/provider/tours",
        headers=h_prov,
        json={
            "title": "Tour Draft Duration",
            "craft": "Gốm",
            "duration_minutes": 120,
            "price_per_person": 200000,
            "max_capacity": 10,
            "description": "Kiểm thử cập nhật thời lượng và ưu đãi nhóm.",
            "group_discount_min_guests": 4,
            "group_discount_percent": 10,
            "submit_for_review": False,
        },
    )
    assert draft_res.status_code == 201, draft_res.text
    draft_id = draft_res.json()["tour"]["id"]
    upd_gd = pub.patch(
        f"/api/v1/provider/tours/{draft_id}",
        headers=h_prov,
        json={"group_discount_percent": 15},
    )
    assert upd_gd.status_code == 200, upd_gd.text
    assert upd_gd.json()["tour"]["group_discount_min_guests"] == 4
    assert upd_gd.json()["tour"]["group_discount_percent"] == 15

    # Duration sync on future open slot via apply_tour_changes
    from src.tour.service import apply_tour_changes

    with SessionLocal() as db:
        t = db.get(Tour, TOUR_1)
        s_before = db.get(TourSession, slot_dur)
        apply_tour_changes(db, t, {"duration_minutes": 180})
        db.commit()
        from src.common.time_utils import ensure_utc

        s_after = db.get(TourSession, slot_dur)
        assert (ensure_utc(s_after.end_at) - ensure_utc(s_after.start_at)) == timedelta(minutes=180)
        assert s_before is not None

    # 5. toggle_slot_locked blocks suspended tour & Admin cannot publish tour of unapproved provider
    with SessionLocal() as db:
        db.get(Tour, TOUR_1).status = "suspended"
        db.commit()
    assert (
        pub.post(f"/api/v1/provider/slots/{slot_dur}/toggle-lock", headers=h_prov).status_code
        == 409
    )

    with SessionLocal() as db:
        db.get(Provider, PROVIDER_1).verification_status = "pending"
        db.commit()
    pub_unapproved = adm.patch(
        f"/api/v1/admin/tours/{draft_id}/moderate",
        headers=h_adm,
        json={"action": "publish"},
    )
    assert pub_unapproved.status_code == 409
