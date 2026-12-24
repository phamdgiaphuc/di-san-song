"""Regression tests covering all 15 security & business-logic audit findings."""

import json
import uuid
from datetime import timedelta

import jwt
import pytest

from src.auth.models import AuthSession, OtpCode, User
from src.booking.models import Booking
from src.common.config import Settings, get_settings
from src.common.errors import AppError
from src.common.time_utils import utc_now
from src.passport.models import WeeklyRanking
from src.payment.adapter import MockPaymentAdapter, get_payment_adapter
from src.payment.models import Payment, Refund
from src.payment.service import finalize_completed_refunds, process_approved_refunds
from src.scheduler.jobs import update_session_lifecycle
from src.tour.models import Provider, Tour, TourSession
from src.tour.service import release_seats
from tests.conftest import login_admin, login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _sign_webhook(payload: dict | bytes) -> tuple[bytes, str]:
    raw = payload if isinstance(payload, bytes) else json.dumps(payload, separators=(",", ":")).encode("utf-8")
    sig = MockPaymentAdapter().sign_webhook_bytes(raw)
    return raw, sig


def _create_slot(db, *, tour_id: str, hours_from_now: float, capacity: int = 10, booked: int = 0, status: str = "open") -> TourSession:
    start_at = utc_now() + timedelta(hours=hours_from_now)
    end_at = start_at + timedelta(hours=2)
    slot = TourSession(
        id=f"slot-audit-{uuid.uuid4().hex[:8]}",
        tour_id=tour_id,
        date=start_at.strftime("%Y-%m-%d"),
        start_time=f"{start_at.hour:02d}:{start_at.minute:02d}",
        start_at=start_at,
        end_at=end_at,
        capacity=capacity,
        booked_count=booked,
        status=status,
        is_locked=False,
    )
    db.add(slot)
    db.commit()
    db.refresh(slot)
    return slot


def _book_and_pay(pub, cust_headers, *, slot_id: str, guests: int = 1, idem: str | None = None) -> dict:
    res = pub.post(
        "/api/v1/bookings",
        headers={**cust_headers, "Idempotency-Key": idem or f"idem-{uuid.uuid4().hex[:10]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": guests,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "visitor_email": "customer@disansong.vn",
        },
    )
    assert res.status_code == 201, res.text
    bk = res.json()["booking"]
    pay_res = pub.post(f"/api/v1/dev/mock-gateway/{bk['order_ref']}/complete?status=PAID")
    assert pay_res.status_code == 200, pay_res.text
    detail = pub.get(f"/api/v1/bookings/{bk['id']}", headers=cust_headers)
    assert detail.status_code == 200
    return detail.json()["booking"]


def test_webhook_rejects_malformed_unknown_status_currency_and_already_refunded(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    with SessionLocal() as db:
        slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=72)

    bk_res = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "wh-audit-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot.id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert bk_res.status_code == 201
    bk = bk_res.json()["booking"]

    # 1. Malformed JSON with valid HMAC -> 401 (never 500)
    raw_bad, sig_bad = _sign_webhook(b"{not-valid-json")
    r_bad = pub.post("/api/v1/payments/webhook", content=raw_bad, headers={"X-Webhook-Signature": sig_bad})
    assert r_bad.status_code == 401

    # 2. Unknown status (PENDING / CANCELLED) -> outcome="rejected", booking remains pending
    raw_unk, sig_unk = _sign_webhook({
        "order_ref": bk["order_ref"],
        "transaction_code": "TXN-UNK-1",
        "amount": bk["total_amount"],
        "currency": "VND",
        "status": "PENDING",
    })
    r_unk = pub.post("/api/v1/payments/webhook", content=raw_unk, headers={"X-Webhook-Signature": sig_unk})
    assert r_unk.status_code == 200
    assert r_unk.json()["outcome"] == "rejected"

    # 3. Currency mismatch (USD vs VND) -> outcome="rejected"
    raw_cur, sig_cur = _sign_webhook({
        "order_ref": bk["order_ref"],
        "transaction_code": "TXN-USD-1",
        "amount": bk["total_amount"],
        "currency": "USD",
        "status": "PAID",
    })
    r_cur = pub.post("/api/v1/payments/webhook", content=raw_cur, headers={"X-Webhook-Signature": sig_cur})
    assert r_cur.status_code == 200
    assert r_cur.json()["outcome"] == "rejected"

    # 4. Already refunded booking -> duplicate, must not overwrite payment or add refund
    with SessionLocal() as db:
        row = db.get(Booking, bk["id"])
        row.status = "refunded"
        pay = db.query(Payment).filter(Payment.booking_id == bk["id"]).one()
        pay.status = "refunded"
        db.commit()

    raw_dup, sig_dup = _sign_webhook({
        "order_ref": bk["order_ref"],
        "transaction_code": "TXN-AFTER-REFUND-1",
        "amount": bk["total_amount"],
        "currency": "VND",
        "status": "PAID",
    })
    r_dup = pub.post("/api/v1/payments/webhook", content=raw_dup, headers={"X-Webhook-Signature": sig_dup})
    assert r_dup.status_code == 200
    assert r_dup.json()["outcome"] == "duplicate"
    with SessionLocal() as db:
        assert db.query(Payment).filter(Payment.booking_id == bk["id"]).one().status == "refunded"
        assert db.query(Refund).filter(Refund.booking_id == bk["id"]).count() == 0


def test_payment_adapter_fails_closed_for_unimplemented_gateway(monkeypatch):
    from src.payment import adapter as adapter_mod

    monkeypatch.setattr(
        adapter_mod,
        "get_settings",
        lambda: Settings(_env_file=None, APP_ENV="dev", PAYMENT_GATEWAY="momo"),
    )
    with pytest.raises(AppError) as exc_info:
        get_payment_adapter()
    assert exc_info.value.status_code == 503
    assert exc_info.value.code == "PAYMENT_GATEWAY_NOT_IMPLEMENTED"


def test_reschedule_cancel_bypass_blocked_max_reschedules_and_old_qr_rejected(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    prov = login_public(pub, "0987654321", "provider123")
    h_prov = _auth(prov["access_token"])

    with SessionLocal() as db:
        slot_near = _create_slot(db, tour_id=TOUR_1, hours_from_now=10)   # <24h => 0% refund
        slot_mid = _create_slot(db, tour_id=TOUR_1, hours_from_now=36)    # 24-48h => 50% refund
        slot_far1 = _create_slot(db, tour_id=TOUR_1, hours_from_now=72)   # >=48h => 100% refund
        slot_far2 = _create_slot(db, tour_id=TOUR_1, hours_from_now=96)
        slot_far3 = _create_slot(db, tour_id=TOUR_1, hours_from_now=120)

    # Case A: Book <24h -> reschedule to >=48h -> old QR fails -> cancel still yields 0% refund!
    bk1 = _book_and_pay(pub, h_cust, slot_id=slot_near.id)
    old_qr_token = bk1["checkin_token"]
    assert old_qr_token

    r_res = pub.post(
        f"/api/v1/bookings/{bk1['id']}/reschedule",
        headers=h_cust,
        json={"new_slot_id": slot_far1.id},
    )
    assert r_res.status_code == 200, r_res.text
    new_qr_token = r_res.json()["booking"]["checkin_token"]
    assert new_qr_token and new_qr_token != old_qr_token

    # Old QR token must be rejected by check-in (TOKEN_STALE because sid changed)
    chk_old = pub.post("/api/v1/provider/checkin", headers=h_prov, json={"token": old_qr_token})
    assert chk_old.status_code == 409
    assert chk_old.json()["code"] in ("TOKEN_STALE", "TOKEN_REUSED")

    # Cancel now (even though current slot is >=48h away): must cap at 0%!
    can1 = pub.post(f"/api/v1/bookings/{bk1['id']}/cancel", headers=h_cust)
    assert can1.status_code == 200, can1.text
    assert can1.json()["refund_percent"] == 0
    assert can1.json()["refund_amount"] == 0

    # Case B: Book 24-48h -> reschedule to >=48h -> cancel caps at 50% (not 100%)
    bk2 = _book_and_pay(pub, h_cust, slot_id=slot_mid.id)
    assert pub.post(
        f"/api/v1/bookings/{bk2['id']}/reschedule",
        headers=h_cust,
        json={"new_slot_id": slot_far1.id},
    ).status_code == 200
    can2 = pub.post(f"/api/v1/bookings/{bk2['id']}/cancel", headers=h_cust)
    assert can2.status_code == 200
    assert can2.json()["refund_percent"] == 50

    # Case C: Max 2 reschedules enforced (3rd attempt returns 409 BAD_STATE)
    bk3 = _book_and_pay(pub, h_cust, slot_id=slot_far1.id)
    assert pub.post(f"/api/v1/bookings/{bk3['id']}/reschedule", headers=h_cust, json={"new_slot_id": slot_far2.id}).status_code == 200
    assert pub.post(f"/api/v1/bookings/{bk3['id']}/reschedule", headers=h_cust, json={"new_slot_id": slot_far3.id}).status_code == 200
    r3 = pub.post(f"/api/v1/bookings/{bk3['id']}/reschedule", headers=h_cust, json={"new_slot_id": slot_far1.id})
    assert r3.status_code == 409
    assert r3.json()["code"] == "BAD_STATE"


def test_over_refund_blocked_and_process_approved_idempotent(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])

    with SessionLocal() as db:
        slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=72)
    bk = _book_and_pay(pub, h_cust, slot_id=slot.id, guests=1)

    # Cancel >=48h -> creates legitimate 100% refund
    can = pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust)
    assert can.status_code == 200

    # Inject a duplicate/excess refund row for the same booking
    with SessionLocal() as db:
        pay = db.query(Payment).filter(Payment.booking_id == bk["id"]).one()
        extra_ref = Refund(
            id=f"ref-excess-{uuid.uuid4().hex[:6]}",
            booking_id=bk["id"],
            payment_id=pay.id,
            amount=bk["total_amount"],
            reason="dispute",
            status="pending",
        )
        db.add(extra_ref)
        db.commit()
        extra_id = extra_ref.id
        legit = (
            db.query(Refund)
            .filter(Refund.booking_id == bk["id"], Refund.id != extra_id)
            .one()
        )
        legit_id = legit.id

    # Dry-run and approve on excess refund MUST fail with 409 OVER_REFUND
    dr_ex = adm.post(f"/api/v1/admin/refunds/{extra_id}/dry-run", headers=h_sa)
    assert dr_ex.status_code == 409
    assert dr_ex.json()["code"] == "OVER_REFUND"
    ap_ex = adm.patch(f"/api/v1/admin/refunds/{extra_id}", headers=h_sa, json={"action": "approve"})
    assert ap_ex.status_code == 409
    assert ap_ex.json()["code"] == "OVER_REFUND"

    # Reject excess refund, then legit refund can be approved & processed cleanly once
    assert adm.patch(f"/api/v1/admin/refunds/{extra_id}", headers=h_sa, json={"action": "reject"}).status_code == 200
    assert adm.patch(f"/api/v1/admin/refunds/{legit_id}", headers=h_sa, json={"action": "approve"}).status_code == 200

    with SessionLocal() as db:
        first_run = process_approved_refunds(db)
        assert len(first_run) == 1
        finalize_completed_refunds(db, first_run)
        db.commit()
        second_run = process_approved_refunds(db)
        assert len(second_run) == 0
        assert db.get(Booking, bk["id"]).status == "refunded"


def test_sweeper_grace_window_and_atomic_seat_release(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    with SessionLocal() as db:
        slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=72, capacity=4)
    bk = _book_and_pay(pub, h_cust, slot_id=slot.id, guests=4)

    # Atomic release_seats: releasing more than booked clamps at 0 and reopens 'full' slot
    with SessionLocal() as db:
        s_row = db.get(TourSession, slot.id)
        assert s_row.status == "full" and s_row.booked_count == 4
        release_seats(db, slot.id, 10)
        db.commit()
        s_after = db.get(TourSession, slot.id)
        assert s_after.booked_count == 0
        assert s_after.status == "open"

        # Shift session end_at to 10 minutes ago (still inside 60m checkin_grace_minutes)
        now = utc_now()
        s_after.start_at = now - timedelta(hours=2, minutes=10)
        s_after.end_at = now - timedelta(minutes=10)
        s_after.status = "closed"
        db.commit()

        res_within_grace = update_session_lifecycle(db)
        db.commit()
        assert res_within_grace["no_show"] == 0
        assert db.get(Booking, bk["id"]).status == "confirmed"

        # Shift session end_at to 90 minutes ago (past 60m grace window)
        s_after.end_at = now - timedelta(minutes=90)
        db.commit()
        res_past_grace = update_session_lifecycle(db)
        db.commit()
        assert res_past_grace["no_show"] >= 1
        assert db.get(Booking, bk["id"]).status == "no_show"
        assert db.get(TourSession, slot.id).status == "done"


def test_tour_slot_upload_validation_and_craft_status_guard(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    prov = login_public(pub, "0987654321", "provider123")
    h_prov = _auth(prov["access_token"])

    # 1. UpdateTourRequest rejects invalid group_discount_percent
    bad_disc = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=h_prov,
        json={"group_discount_percent": -50},
    )
    assert bad_disc.status_code == 422

    # 2. Tour creation rejects javascript: image_url
    bad_img = pub.post(
        "/api/v1/provider/tours",
        headers=h_prov,
        json={
            "title": "Tour XSS Test",
            "craft": "Gốm",
            "duration_minutes": 90,
            "price_per_person": 150000,
            "max_capacity": 10,
            "description": "Mô tả kiểm thử đường dẫn ảnh.",
            "image_url": "javascript:alert(1)",
            "submit_for_review": False,
        },
    )
    assert bad_img.status_code == 422

    # 3. Editing a pending_review tour is rejected (409 BAD_STATE)
    draft = pub.post(
        "/api/v1/provider/tours",
        headers=h_prov,
        json={
            "title": "Tour Pending Lock Test",
            "craft": "Gốm",
            "duration_minutes": 90,
            "price_per_person": 150000,
            "max_capacity": 10,
            "description": "Mô tả kiểm thử khóa chỉnh sửa khi đang duyệt.",
            "submit_for_review": True,
        },
    )
    assert draft.status_code == 201
    pending_tid = draft.json()["tour"]["id"]
    edit_pending = pub.patch(
        f"/api/v1/provider/tours/{pending_tid}",
        headers=h_prov,
        json={"title": "Swapped Title After Submit"},
    )
    assert edit_pending.status_code == 409

    # 4. Upload image rejects HTML disguised as .jpg (magic bytes check)
    bad_up = pub.post(
        "/api/v1/uploads/images",
        headers=h_prov,
        files={"file": ("evil.jpg", b"<html><script>alert(1)</script></html>", "image/jpeg")},
    )
    assert bad_up.status_code == 422

    # Accepts valid PNG magic bytes even if client sent spoofed text/html MIME
    ok_up = pub.post(
        "/api/v1/uploads/images",
        headers=h_prov,
        files={"file": ("real.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "text/html")},
    )
    assert ok_up.status_code == 200
    assert ok_up.json()["url"].endswith(".png")

    # 5. Slot capacity delta=-999 on expired unbooked slot never hits DB CHECK capacity > 0 crash (clamped to >=1);
    #    upcoming slots remain blocked from capacity edits (409).
    with SessionLocal() as db:
        slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=72, capacity=8, booked=0)
        expired_slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=-2, capacity=8, booked=0)
    assert (
        pub.patch(
            f"/api/v1/provider/slots/{slot.id}/capacity",
            headers=h_prov,
            json={"delta": -999},
        ).status_code
        == 409
    )
    cap_res = pub.patch(
        f"/api/v1/provider/slots/{expired_slot.id}/capacity",
        headers=h_prov,
        json={"delta": -999},
    )
    assert cap_res.status_code == 200
    assert cap_res.json()["slot"]["capacity"] == 1

    # 6. Oversized Idempotency-Key returns 422; unknown addon returns 422; duplicate valid addon deduplicated
    with SessionLocal() as db:
        slot2 = _create_slot(db, tour_id=TOUR_1, hours_from_now=75, capacity=10)
        tour = db.get(Tour, TOUR_1)
        valid_addon = (tour.addons or [None])[0]

    r_long_idem = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "x" * 100},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot2.id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert r_long_idem.status_code == 422

    r_bad_addon = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "bad-addon-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot2.id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "selected_addon_ids": ["non-existent-addon"],
        },
    )
    assert r_bad_addon.status_code == 422

    addon_ids = [valid_addon["id"], valid_addon["id"]] if valid_addon else []
    r_dup_addon = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "dedup-addon-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot2.id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "selected_addon_ids": addon_ids,
        },
    )
    assert r_dup_addon.status_code == 201
    bk_pending = r_dup_addon.json()["booking"]
    if valid_addon:
        assert len(bk_pending["selected_addons"]) == 1

    # 7. Craft status update rejected on pending booking
    r_craft = pub.patch(
        f"/api/v1/provider/bookings/{bk_pending['id']}/craft-status",
        headers=h_prov,
        json={"craft_status": "shipped", "craft_note": "Test"},
    )
    assert r_craft.status_code == 409


def test_provider_bookings_pii_masking(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    prov = login_public(pub, "0987654321", "provider123")
    h_prov = _auth(prov["access_token"])

    with SessionLocal() as db:
        slot = _create_slot(db, tour_id=TOUR_1, hours_from_now=72, capacity=10)

    pending_res = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "pii-pending-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot.id,
            "guests": 1,
            "visitor_name": "Khách Pending",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "visitor_email": "secret@example.com",
        },
    )
    assert pending_res.status_code == 201
    pending_id = pending_res.json()["booking"]["id"]

    confirmed_bk = _book_and_pay(pub, h_cust, slot_id=slot.id, idem="pii-confirmed-1")

    rows = pub.get("/api/v1/provider/bookings", headers=h_prov).json()["bookings"]
    by_id = {b["id"]: b for b in rows}

    # Pending booking: CCCD, phone, and email are all masked
    p_row = by_id[pending_id]
    assert p_row["visitor_cccd"] == "********2345"
    assert "*" in p_row["visitor_phone"]
    assert "***@" in (p_row["visitor_email"] or "")

    # Confirmed booking: CCCD still masked, phone remains visible for workshop coordination
    c_row = by_id[confirmed_bk["id"]]
    assert c_row["visitor_cccd"] == "********2345"
    assert c_row["visitor_phone"] == "0901234567"


def test_auth_rate_limit_atomic_refresh_admin_expiry_and_prod_otp(test_env, monkeypatch):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # 1. Public login brute-force triggers 429 after 8 failures
    for _ in range(8):
        r = pub.post("/api/v1/auth/login", json={"identifier": "0901234567", "password": "wrong-password"})
        assert r.status_code == 401
    r9 = pub.post("/api/v1/auth/login", json={"identifier": "0901234567", "password": "wrong-password"})
    assert r9.status_code == 429

    # 2. Admin login brute-force triggers 429 after 5 failures
    for _ in range(5):
        ra = adm.post("/api/v1/admin/login", json={"email": "admin@disansong.vn", "password": "wrong"})
        assert ra.status_code == 401
    ra6 = adm.post("/api/v1/admin/login", json={"email": "admin@disansong.vn", "password": "wrong"})
    assert ra6.status_code == 429

    # 3. Admin token has exp claim & expired AuthSession is rejected with 401
    from src.common.rate_limit import reset_rate_limiter

    reset_rate_limiter()
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    decoded = jwt.decode(sa["access_token"], get_settings().ADMIN_JWT_SECRET_KEY, algorithms=["HS256"])
    assert "exp" in decoded
    assert decoded["exp"] > decoded["iat"]

    with SessionLocal() as db:
        sess = db.get(AuthSession, decoded["sid"])
        sess.expires_at = utc_now() - timedelta(minutes=1)
        db.commit()
    assert adm.get("/api/v1/admin/me", headers=_auth(sa["access_token"])).status_code == 401

    # 4. Atomic refresh token rotation rejects replay
    cust = login_public(pub, "0901234567", "password123")
    ref1 = pub.post("/api/v1/auth/refresh", json={"refresh_token": cust["refresh_token"]})
    assert ref1.status_code == 200
    ref2 = pub.post("/api/v1/auth/refresh", json={"refresh_token": cust["refresh_token"]})
    assert ref2.status_code == 401

    # 5. Production mode blocks unverified customer on require_customer, allows resend-otp + verify-otp
    from src.auth import deps as auth_deps_mod
    from src.auth import service as auth_svc_mod

    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "customer",
            "name": "Prod Unverified",
            "phone": "0912345999",
            "password": "Password123!",
            "email": "prod.unverified@example.com",
        },
    )
    assert reg.status_code == 201
    u_tok = reg.json()["access_token"]
    u_id = reg.json()["user"]["id"]
    with SessionLocal() as db:
        u = db.get(User, u_id)
        u.email_verified = False
        db.commit()

    monkeypatch.setattr(
        auth_deps_mod,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            APP_ENV="production",
            PAYMENT_GATEWAY="momo",
            JWT_SECRET_KEY="A" * 40,
            ADMIN_JWT_SECRET_KEY="B" * 40,
            REFUND_PREVIEW_SECRET="C" * 40,
            MOCK_GATEWAY_SECRET="D" * 40,
            CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
        ),
    )
    blocked = pub.get("/api/v1/bookings/me", headers=_auth(u_tok))
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "NOT_VERIFIED"

    # Unverified user can still call /auth/resend-otp and /auth/verify-otp
    captured_otp: dict[str, str] = {}
    orig_issue = auth_svc_mod.issue_otp

    def spy_issue(db, user, channel="email"):
        code = orig_issue(db, user, channel)
        captured_otp["code"] = code
        return code

    monkeypatch.setattr("src.auth.router.issue_otp", spy_issue)
    res_resend = pub.post("/api/v1/auth/resend-otp", headers=_auth(u_tok), json={"channel": "email"})
    assert res_resend.status_code == 200
    assert len(captured_otp["code"]) == 6

    res_verify = pub.post(
        "/api/v1/auth/verify-otp",
        headers=_auth(u_tok),
        json={"user_id": u_id, "otp": captured_otp["code"], "channel": "email"},
    )
    assert res_verify.status_code == 200
    assert pub.get("/api/v1/bookings/me", headers=_auth(u_tok)).status_code == 200


def test_admin_policies_csv_injection_readonly_rankings_and_commission_history(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])
    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    # 1. PUT /admin/refund-policies rejects duplicate hours_before & non-monotonic refund_percent
    dup_pol = adm.put(
        "/api/v1/admin/refund-policies",
        headers=h_sa,
        json={
            "policies": [
                {"hours_before": 24, "refund_percent": 50},
                {"hours_before": 24, "refund_percent": 80},
            ]
        },
    )
    assert dup_pol.status_code == 422

    non_mono = adm.put(
        "/api/v1/admin/refund-policies",
        headers=h_sa,
        json={
            "policies": [
                {"hours_before": 48, "refund_percent": 30},
                {"hours_before": 24, "refund_percent": 80},
            ]
        },
    )
    assert non_mono.status_code == 422

    # 2. GET /admin/rankings is strictly read-only (does not mutate WeeklyRanking.computed_at)
    with SessionLocal() as db:
        before_ts = {
            r.id: r.computed_at for r in db.query(WeeklyRanking).all()
        }
    r_rk = adm.get("/api/v1/admin/rankings", headers=h_sa)
    assert r_rk.status_code == 200
    with SessionLocal() as db:
        after_ts = {
            r.id: r.computed_at for r in db.query(WeeklyRanking).all()
        }
    assert before_ts == after_ts

    # 3. CSV export neutralizes leading '=' formula injection
    with SessionLocal() as db:
        p = db.get(Provider, PROVIDER_1)
        orig_name = p.business_name
        p.business_name = '=CMD|" /C calc"!A0'
        db.commit()
    csv_res = adm.get("/api/v1/admin/analytics/export.csv", headers=h_sa)
    assert csv_res.status_code == 200
    assert "'=CMD|" in csv_res.text
    with SessionLocal() as db:
        p = db.get(Provider, PROVIDER_1)
        p.business_name = orig_name
        db.commit()

    # 4. Changing provider commission_rate does NOT retroactively distort past bookings' commission
    before_ov = adm.get("/api/v1/admin/analytics/overview", headers=h_sa).json()
    p1_before = next(x for x in before_ov["provider_performance"] if x["provider_id"] == PROVIDER_1)
    comm_before = p1_before["platform_commission"]

    # Raise Provider 1 commission from 10% -> 25% via admin endpoint (writes AuditLog)
    chg = adm.patch(
        f"/api/v1/admin/providers/{PROVIDER_1}/verify",
        headers=h_sa,
        json={"action": "approve", "commission_rate": 25, "notes": "Tăng chiết khấu 25%"},
    )
    assert chg.status_code == 200

    # Immediately after rate change, historical commission must remain identical!
    after_chg_ov = adm.get("/api/v1/admin/analytics/overview", headers=h_sa).json()
    p1_after_chg = next(x for x in after_chg_ov["provider_performance"] if x["provider_id"] == PROVIDER_1)
    assert p1_after_chg["platform_commission"] == comm_before

    # New paid booking AFTER rate change uses 25% commission
    with SessionLocal() as db:
        slot_new = _create_slot(db, tour_id=TOUR_1, hours_from_now=72, capacity=10)
    new_bk = _book_and_pay(pub, h_cust, slot_id=slot_new.id, guests=1, idem="comm-new-25")

    after_new_ov = adm.get("/api/v1/admin/analytics/overview", headers=h_sa).json()
    p1_after_new = next(x for x in after_new_ov["provider_performance"] if x["provider_id"] == PROVIDER_1)
    expected_delta = round(new_bk["total_amount"] * 25 / 100)
    assert p1_after_new["platform_commission"] == comm_before + expected_delta
