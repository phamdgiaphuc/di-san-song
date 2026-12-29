"""End-to-end regression suite for REPORT.md (27/12/2026) vulnerabilities #1–#14."""

from __future__ import annotations

import json
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from src import cli, gen_secrets
from src.ai import client as ai_client_mod
from src.booking.models import Booking
from src.common.config import get_settings
from src.common.rate_limit import reset_rate_limiter
from src.common.time_utils import get_vn_date_str, parse_vn_slot_datetime, utc_now
from src.passport.models import Review
from src.payment import service as payment_service
from src.payment.adapter import GatewayRefundResult, MockPaymentAdapter
from src.payment.models import Payment, Refund
from src.security.crypto import decrypt_pii, encrypt_pii
from src.security.totp import compute_totp
from src.tour.models import Provider, TourSession
from tests.conftest import login_admin, login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _send_webhook(pub, *, order_ref: str, txn_code: str, amount: int, status: str = "PAID"):
    body = {
        "order_ref": order_ref,
        "transaction_code": txn_code,
        "amount": amount,
        "currency": "VND",
        "status": status,
        "event_type": f"payment.{status.lower()}",
    }
    raw = json.dumps(body, separators=(",", ":")).encode("utf-8")
    sig = MockPaymentAdapter().sign_webhook_bytes(raw)
    return pub.post(
        "/api/v1/payments/webhook",
        content=raw,
        headers={"X-Webhook-Signature": sig, "Content-Type": "application/json"},
    )


def _create_future_slot(SessionLocal, *, hours_ahead: int = 72, capacity: int = 20) -> str:
    with SessionLocal() as db:
        start_at = utc_now() + timedelta(hours=hours_ahead)
        slot_id = f"slot-rep-{uuid.uuid4().hex[:8]}"
        db.add(
            TourSession(
                id=slot_id,
                tour_id=TOUR_1,
                date=start_at.strftime("%Y-%m-%d"),
                start_time=f"{start_at.hour:02d}:{start_at.minute:02d}",
                start_at=start_at,
                end_at=start_at + timedelta(hours=2),
                capacity=capacity,
                booked_count=0,
                status="open",
                is_locked=False,
            )
        )
        db.commit()
        return slot_id


@pytest.fixture(autouse=True)
def _restore_settings_after_test():
    yield
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


def test_issue1_duplicate_payment_then_cancel_refunds_both_payments(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    slot_id = _create_future_slot(SessionLocal, hours_ahead=72)

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_adm = _auth(sa["access_token"])

    bk_res = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss1-{uuid.uuid4().hex[:10]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert bk_res.status_code == 201, bk_res.text
    bk = bk_res.json()["booking"]
    amount = bk["total_amount"]
    order_ref_1 = bk["order_ref"]

    r_fail = _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS1-FAIL1", amount=amount, status="FAILED")
    assert r_fail.status_code == 200 and r_fail.json()["outcome"] == "failed"

    retry_res = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h_cust)
    assert retry_res.status_code == 201, retry_res.text
    order_ref_2 = retry_res.json()["order_ref"]

    r_paid2 = _send_webhook(pub, order_ref=order_ref_2, txn_code="TXN-ISS1-PAID2", amount=amount, status="PAID")
    assert r_paid2.status_code == 200 and r_paid2.json()["outcome"] == "confirmed"

    r_paid1 = _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS1-PAID1", amount=amount, status="PAID")
    assert r_paid1.status_code == 200 and r_paid1.json()["outcome"] == "late_payment"

    can_res = pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust)
    assert can_res.status_code == 200, can_res.text
    assert can_res.json()["refund_amount"] == amount

    with SessionLocal() as db:
        refunds = (
            db.query(Refund)
            .filter(Refund.booking_id == bk["id"])
            .order_by(Refund.created_at.asc())
            .all()
        )
        assert len(refunds) == 2
        assert len({r.payment_id for r in refunds}) == 2
        assert sum(r.amount for r in refunds) == amount * 2
        ref_ids = [r.id for r in refunds]

    for rid in ref_ids:
        dry = adm.post(f"/api/v1/admin/refunds/{rid}/dry-run", headers=h_adm)
        assert dry.status_code == 200, dry.text
        dec = adm.patch(
            f"/api/v1/admin/refunds/{rid}",
            headers=h_adm,
            json={"action": "approve", "preview_token": dry.json()["preview_token"]},
        )
        assert dec.status_code == 200, dec.text

    with SessionLocal() as db:
        done = payment_service.process_approved_refunds(db)
        payment_service.finalize_completed_refunds(db, done)
        db.commit()

        payments = db.query(Payment).filter(Payment.booking_id == bk["id"]).all()
        assert len(payments) == 2
        assert all(p.status == "refunded" for p in payments)
        final_bk = db.get(Booking, bk["id"])
        assert final_bk.status == "refunded"
        assert final_bk.refund_amount == amount * 2


def test_issue1_tour_suspension_after_duplicate_payment_refunds_both_payments(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    slot_id = _create_future_slot(SessionLocal, hours_ahead=72)

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_adm = _auth(sa["access_token"])

    bk = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss1-tour-{uuid.uuid4().hex[:8]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    ).json()["booking"]
    amount = bk["total_amount"]
    order_ref_1 = bk["order_ref"]

    _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS1T-F1", amount=amount, status="FAILED")
    order_ref_2 = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h_cust).json()["order_ref"]
    _send_webhook(pub, order_ref=order_ref_2, txn_code="TXN-ISS1T-P2", amount=amount, status="PAID")
    _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS1T-P1", amount=amount, status="PAID")

    susp = adm.patch(
        f"/api/v1/admin/tours/{TOUR_1}/moderate",
        headers=h_adm,
        json={"action": "suspend", "notes": "Bảo trì"},
    )
    assert susp.status_code == 200, susp.text

    with SessionLocal() as db:
        refunds = db.query(Refund).filter(Refund.booking_id == bk["id"]).all()
        assert len(refunds) == 2
        assert len({r.payment_id for r in refunds}) == 2
        assert sum(r.amount for r in refunds) == amount * 2


def test_issue2_two_late_payments_on_cancelled_booking_create_two_refunds(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    slot_id = _create_future_slot(SessionLocal, hours_ahead=72)

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_adm = _auth(sa["access_token"])

    bk = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss2-{uuid.uuid4().hex[:10]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    ).json()["booking"]
    amount = bk["total_amount"]
    order_ref_1 = bk["order_ref"]

    _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS2-F1", amount=amount, status="FAILED")
    order_ref_2 = pub.post(f"/api/v1/bookings/{bk['id']}/retry-payment", headers=h_cust).json()["order_ref"]

    assert pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust).status_code == 200

    w2 = _send_webhook(pub, order_ref=order_ref_2, txn_code="TXN-ISS2-P2", amount=amount, status="PAID")
    w1 = _send_webhook(pub, order_ref=order_ref_1, txn_code="TXN-ISS2-P1", amount=amount, status="PAID")
    assert w2.status_code == 200 and w2.json()["outcome"] == "late_payment"
    assert w1.status_code == 200 and w1.json()["outcome"] == "late_payment"

    with SessionLocal() as db:
        refunds = db.query(Refund).filter(Refund.booking_id == bk["id"]).all()
        assert len(refunds) == 2
        assert len({r.payment_id for r in refunds}) == 2
        assert sum(r.amount for r in refunds) == amount * 2
        ref_ids = [r.id for r in refunds]

    for rid in ref_ids:
        dry = adm.post(f"/api/v1/admin/refunds/{rid}/dry-run", headers=h_adm)
        assert dry.status_code == 200, dry.text
        assert (
            adm.patch(
                f"/api/v1/admin/refunds/{rid}",
                headers=h_adm,
                json={"action": "approve", "preview_token": dry.json()["preview_token"]},
            ).status_code
            == 200
        )


def test_issue3_and_issue7_parallel_login_throttled_and_other_ips_cannot_lock_account_owner(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    reset_rate_limiter()

    def _bad_pub(_i: int) -> int:
        return pub.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "203.0.113.10"},
            json={"identifier": "0901234567", "password": "wrong-password"},
        ).status_code

    with ThreadPoolExecutor(max_workers=20) as ex:
        pub_codes = list(ex.map(_bad_pub, range(20)))
    assert pub_codes.count(401) == 8
    assert pub_codes.count(429) == 12

    reset_rate_limiter()

    def _bad_adm(_i: int) -> int:
        return adm.post(
            "/api/v1/admin/login",
            json={"email": "admin@disansong.vn", "password": "wrong-password"},
        ).status_code

    with ThreadPoolExecutor(max_workers=15) as ex:
        adm_codes = list(ex.map(_bad_adm, range(15)))
    assert adm_codes.count(401) == 5
    assert adm_codes.count(429) == 10

    reset_rate_limiter()
    proxied_pub = TestClient(pub.app, client=("127.0.0.1", 50000))
    for attacker_ip in ("203.0.113.1", "203.0.113.2", "203.0.113.3"):
        for _ in range(8):
            r = proxied_pub.post(
                "/api/v1/auth/login",
                headers={"X-Forwarded-For": attacker_ip},
                json={"identifier": "0901234567", "password": "wrong-password"},
            )
            assert r.status_code == 401

    owner_res = proxied_pub.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "198.51.100.77"},
        json={"identifier": "0901234567", "password": "password123"},
    )
    assert owner_res.status_code == 200, owner_res.text


def test_issue4_parallel_create_booking_cannot_exceed_max_pending_holds(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]
    slot_id = _create_future_slot(SessionLocal, hours_ahead=72, capacity=30)

    cust = login_public(pub, "0901234567", "password123")
    uid = cust["user"]["id"]
    h_cust = _auth(cust["access_token"])

    with SessionLocal() as db:
        for b in db.query(Booking).filter(Booking.user_id == uid, Booking.status == "pending").all():
            b.status = "cancelled"
        db.commit()

    reset_rate_limiter()

    def _create_one(i: int) -> int:
        res = pub.post(
            "/api/v1/bookings",
            headers={**h_cust, "Idempotency-Key": f"iss4-par-{i}-{uuid.uuid4().hex[:8]}"},
            json={
                "tour_id": TOUR_1,
                "slot_id": slot_id,
                "guests": 1,
                "visitor_name": "Nguyễn Minh Anh",
                "visitor_cccd": "001201012345",
                "visitor_phone": "0901234567",
            },
        )
        return res.status_code

    with ThreadPoolExecutor(max_workers=10) as ex:
        codes = list(ex.map(_create_one, range(10)))

    assert codes.count(201) == 3, codes
    assert codes.count(429) == 7, codes

    with SessionLocal() as db:
        active_holds = (
            db.query(Booking)
            .filter(Booking.user_id == uid, Booking.status == "pending")
            .count()
        )
        assert active_holds == 3
        assert db.get(TourSession, slot_id).booked_count == 3

def test_issue5_pii_encryption_survives_jwt_secret_rotation_and_supports_rotate_pii_cli(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]

    generated = gen_secrets.generate()
    assert "PII_ENCRYPTION_KEY" in generated
    assert len(generated["PII_ENCRYPTION_KEY"]) >= 32
    assert generated["PII_ENCRYPTION_KEY"] != generated["JWT_SECRET_KEY"]

    old_jwt = get_settings().JWT_SECRET_KEY
    monkeypatch.setenv("PII_ENCRYPTION_KEY", old_jwt)
    get_settings.cache_clear()

    ct_legacy = encrypt_pii("001201099999")
    monkeypatch.setenv("JWT_SECRET_KEY", "rotated-new-jwt-secret-key-at-least-32-bytes-long")
    get_settings.cache_clear()
    assert decrypt_pii(ct_legacy) == "001201099999"

    brand_new_pii_key = "brand-new-dedicated-pii-encryption-key-64-chars-long"
    monkeypatch.setenv("PII_ENCRYPTION_KEY", brand_new_pii_key)
    monkeypatch.setenv("PII_PREVIOUS_ENCRYPTION_KEYS", old_jwt)
    get_settings.cache_clear()

    assert decrypt_pii(ct_legacy) == "001201099999"

    with SessionLocal() as db:
        stats = cli.rotate_pii_keys(db)
        assert stats["total_reencrypted"] >= 1

    monkeypatch.setenv("PII_PREVIOUS_ENCRYPTION_KEYS", "")
    get_settings.cache_clear()

    with SessionLocal() as db:
        bks = db.query(Booking).all()
        assert len(bks) >= 1
        assert all(b.visitor_cccd is not None for b in bks)
        provs = db.query(Provider).all()
        assert len(provs) >= 1


def test_issue6_booking_payload_size_and_companion_count_limits(test_env):
    pub = test_env["public"]
    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    base_payload = {
        "tour_id": TOUR_1,
        "slot_id": "slot-3",
        "guests": 1,
        "visitor_name": "Nguyễn Minh Anh",
        "visitor_cccd": "001201012345",
        "visitor_phone": "0901234567",
    }

    assert (
        pub.post(
            "/api/v1/bookings",
            headers={**h_cust, "Idempotency-Key": "iss6-1"},
            json={**base_payload, "special_requests": "A" * 1001},
        ).status_code
        == 422
    )
    assert (
        pub.post(
            "/api/v1/bookings",
            headers={**h_cust, "Idempotency-Key": "iss6-2"},
            json={
                **base_payload,
                "guests": 1,
                "companions": [{"name": "Trần Văn B", "phone": "0909998887"}],
            },
        ).status_code
        == 422
    )
    assert (
        pub.post(
            "/api/v1/bookings",
            headers={**h_cust, "Idempotency-Key": "iss6-3"},
            json={**base_payload, "guests": 1, "companions": [{"name": "", "phone": ""}] * 5},
        ).status_code
        == 422
    )

    prov = login_public(pub, "0987654321", "provider123")
    h_prov = _auth(prov["access_token"])
    assert (
        pub.post(
            "/api/v1/provider/bookings/bk-103/complete",
            headers=h_prov,
            json={"artisan_notes": "N" * 1001},
        ).status_code
        == 422
    )
    assert (
        pub.patch(
            "/api/v1/provider/bookings/bk-103/craft-status",
            headers=h_prov,
            json={"craft_status": "crafting", "craft_note": "C" * 1001},
        ).status_code
        == 422
    )


def test_issue8_anonymous_ai_quota_cannot_exhaust_authenticated_global_budget(test_env, monkeypatch):
    pub = test_env["public"]
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.setenv("AI_BASE_URL", "https://ai-gateway.vercel.sh/v1")
    monkeypatch.setenv("AI_GATEWAY_API_KEY", "fake-test-key")
    monkeypatch.setenv("AI_CHAT_MODEL", "openai/gpt-5-nano")
    monkeypatch.setenv("AI_EMBED_MODEL", "openai/text-embedding-3-small")
    monkeypatch.setenv("AI_EMBED_DIM", "4")
    monkeypatch.setenv("AI_GLOBAL_DAILY_TOKEN_LIMIT", "10000")
    monkeypatch.setenv("AI_DAILY_TOKEN_LIMIT_PER_USER", "5000")
    monkeypatch.setenv("AI_ANONYMOUS_DAILY_TOKEN_LIMIT", "500")
    monkeypatch.setenv("AI_ANONYMOUS_IP_DAILY_SEARCH_LIMIT", "3")
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()
    reset_rate_limiter()

    embed_calls: list[str] = []

    class _FakeEmbeddings:
        def create(self, **kwargs):
            embed_calls.append(kwargs.get("input", [""])[0])
            return SimpleNamespace(
                model="openai/text-embedding-3-small",
                data=[
                    SimpleNamespace(index=idx, embedding=[1.0, 0.0, 0.0, 0.0])
                    for idx, _ in enumerate(kwargs["input"])
                ],
                usage=SimpleNamespace(prompt_tokens=600, completion_tokens=0),
            )

    fake_client = SimpleNamespace(embeddings=_FakeEmbeddings())
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    with test_env["SessionLocal"]() as db:
        from src.ai.search import refresh_tour_embeddings

        refresh_tour_embeddings(db)

    embed_calls.clear()

    r1 = pub.get("/api/v1/ai/search?q=trai+nghiem+lam+gom+1", headers={"X-Forwarded-For": "198.51.100.1"})
    assert r1.status_code == 200
    assert len(embed_calls) == 1

    r2 = pub.get("/api/v1/ai/search?q=trai+nghiem+det+lua+2", headers={"X-Forwarded-For": "198.51.100.2"})
    assert r2.status_code == 200
    assert r2.json()["mode"] == "keyword"
    assert len(embed_calls) == 1

    cust = login_public(pub, "0901234567", "password123")
    r_auth = pub.get(
        "/api/v1/ai/search?q=trai+nghiem+gom+thanh+ha+3",
        headers=_auth(cust["access_token"]),
    )
    assert r_auth.status_code == 200
    assert r_auth.json()["mode"] == "semantic"
    assert len(embed_calls) == 2

    for idx in range(2, 5):
        r_ip = pub.get(
            f"/api/v1/ai/search?q=gom+{idx}",
            headers={"X-Forwarded-For": "198.51.100.1"},
        )
    assert r_ip.status_code == 429


def test_issue9_mandatory_admin_mfa_blocks_privileged_routes_until_enrolled(test_env, monkeypatch):
    adm = test_env["admin"]
    monkeypatch.setenv("ADMIN_MFA_REQUIRED", "true")
    get_settings.cache_clear()

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    assert sa["mfa_enabled"] is False
    assert sa["mfa_setup_required"] is True
    h_sa = _auth(sa["access_token"])

    for path in ("/api/v1/admin/users", "/api/v1/admin/refunds", "/api/v1/admin/config"):
        denied = adm.get(path, headers=h_sa)
        assert denied.status_code == 403, (path, denied.text)
        assert denied.json()["code"] == "MFA_SETUP_REQUIRED"

    me_before = adm.get("/api/v1/admin/me", headers=h_sa)
    assert me_before.status_code == 200
    assert me_before.json()["mfa_setup_required"] is True

    setup = adm.post("/api/v1/admin/mfa/setup", headers=h_sa)
    assert setup.status_code == 200
    secret = setup.json()["secret"]

    en = adm.post(
        "/api/v1/admin/mfa/verify-enable",
        headers=h_sa,
        json={"code": compute_totp(secret)},
    )
    assert en.status_code == 200 and en.json()["mfa_enabled"] is True

    assert adm.get("/api/v1/admin/users", headers=h_sa).status_code == 200
    assert adm.get("/api/v1/admin/me", headers=h_sa).json()["mfa_setup_required"] is False

    dis = adm.post(
        "/api/v1/admin/mfa/disable",
        headers=h_sa,
        json={"password": "Admin@123456", "code": compute_totp(secret)},
    )
    assert dis.status_code == 403
    assert dis.json()["code"] == "MFA_REQUIRED_POLICY"


def test_issue10_run_jobs_lock_not_released_early_across_intermediate_commits(
    test_env, monkeypatch
):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    monkeypatch.setenv("JOBS_SECRET", "J" * 40)
    get_settings.cache_clear()

    slot_id = _create_future_slot(SessionLocal, hours_ahead=72)
    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_adm = _auth(sa["access_token"])

    bk = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss10-{uuid.uuid4().hex[:8]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    ).json()["booking"]
    _send_webhook(pub, order_ref=bk["order_ref"], txn_code="TXN-ISS10-1", amount=bk["total_amount"])
    pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust)

    with SessionLocal() as db:
        ref = db.query(Refund).filter(Refund.booking_id == bk["id"]).one()
        rid = ref.id
    dry = adm.post(f"/api/v1/admin/refunds/{rid}/dry-run", headers=h_adm).json()
    adm.patch(
        f"/api/v1/admin/refunds/{rid}",
        headers=h_adm,
        json={"action": "approve", "preview_token": dry["preview_token"]},
    )

    entered_gateway = threading.Event()
    allow_finish = threading.Event()
    overlap_outcomes: list[dict] = []

    class _BlockingAdapter:
        def refund(self, **_kwargs):
            entered_gateway.set()
            allow_finish.wait(timeout=5.0)
            return GatewayRefundResult(outcome="done", gateway_refund_id="GW-ISS10-1")

    monkeypatch.setattr(payment_service, "get_payment_adapter", lambda: _BlockingAdapter())

    def _first_job():
        return pub.post("/internal/run-jobs", headers={"X-Jobs-Secret": "J" * 40}).json()

    with ThreadPoolExecutor(max_workers=2) as ex:
        fut1 = ex.submit(_first_job)
        assert entered_gateway.wait(timeout=5.0)
        second_res = pub.post("/internal/run-jobs", headers={"X-Jobs-Secret": "J" * 40})
        assert second_res.status_code == 200
        overlap_outcomes.append(second_res.json())
        allow_finish.set()
        first_body = fut1.result(timeout=5.0)

    assert first_body["status"] == "ok"
    assert overlap_outcomes == [{"status": "skipped", "reason": "jobs already running"}]


def test_issue11_account_deletion_scrubs_special_requests_and_review_visitor_name(test_env):
    pub, adm = test_env["public"], test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    uid = cust["user"]["id"]
    h_cust = _auth(cust["access_token"])

    bk_res = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss11-{uuid.uuid4().hex[:8]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "special_requests": "Liên hệ chị Lan 0911222333, tôi bị dị ứng phấn hoa và hen suyễn",
        },
    )
    assert bk_res.status_code == 201
    bk_id = bk_res.json()["booking"]["id"]

    with SessionLocal() as db:
        revs_before = db.query(Review).filter(Review.user_id == uid).all()
        assert len(revs_before) >= 1

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    del_res = adm.post(
        f"/api/v1/admin/users/{uid}/action",
        headers=_auth(sa["access_token"]),
        json={"action": "delete", "reason": "Theo yêu cầu xóa dữ liệu cá nhân"},
    )
    assert del_res.status_code == 200, del_res.text

    with SessionLocal() as db:
        bk = db.get(Booking, bk_id)
        assert bk.special_requests is None
        assert bk.visitor_name == "Đã xóa"
        revs_after = db.query(Review).filter(Review.user_id == uid).all()
        assert all(r.visitor_name == "Đã xóa" for r in revs_after)


def test_issue13_code_fallback_checkin_enforces_ownership_window_and_single_use(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]
    cust = login_public(pub, "0901234567", "password123")
    prov1 = login_public(pub, "0987654321", "provider123")
    prov2 = login_public(pub, "0912345678", "provider123")

    qr_token = pub.get(
        "/api/v1/bookings/bk-101",
        headers=_auth(cust["access_token"]),
    ).json()["booking"]["checkin_token"]
    assert qr_token

    # Wrong provider cannot check in via booking code
    other_res = pub.post(
        "/api/v1/provider/checkin",
        headers=_auth(prov2["access_token"]),
        json={"code": "DSS-849201"},
    )
    assert other_res.status_code == 403
    assert other_res.json()["code"] == "NOT_OWNER"

    # Owner cannot check in outside operating window
    early_res = pub.post(
        "/api/v1/provider/checkin",
        headers=_auth(prov1["access_token"]),
        json={"code": "DSS-849201"},
    )
    assert early_res.status_code == 409
    assert early_res.json()["code"] == "CHECKIN_WINDOW"

    # Move slot-1 inside its operating window [start_at, end_at]
    with SessionLocal() as db:
        slot = db.get(TourSession, "slot-1")
        slot.start_at = utc_now() - timedelta(minutes=30)
        slot.end_at = slot.start_at + timedelta(minutes=120)
        db.commit()

    # Owner checks in using lowercase/whitespace booking code fallback
    ok_res = pub.post(
        "/api/v1/provider/checkin",
        headers=_auth(prov1["access_token"]),
        json={"code": "  dss-849201  "},
    )
    assert ok_res.status_code == 200, ok_res.text
    assert ok_res.json()["booking"]["status"] == "checked_in"

    # Replaying either the code or the signed QR token is rejected
    replay_code = pub.post(
        "/api/v1/provider/checkin",
        headers=_auth(prov1["access_token"]),
        json={"code": "DSS-849201"},
    )
    assert replay_code.status_code == 409
    assert replay_code.json()["code"] == "TOKEN_REUSED"

    replay_qr = pub.post(
        "/api/v1/provider/checkin",
        headers=_auth(prov1["access_token"]),
        json={"token": qr_token},
    )
    assert replay_qr.status_code == 409
    assert replay_qr.json()["code"] == "TOKEN_REUSED"


def test_issue14_displayed_effective_refund_percent_uses_booking_snapshot_when_slot_reused(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    slot_id = _create_future_slot(SessionLocal, hours_ahead=10)
    bk = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"iss14-{uuid.uuid4().hex[:8]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    ).json()["booking"]
    _send_webhook(pub, order_ref=bk["order_ref"], txn_code="TXN-ISS14-1", amount=bk["total_amount"])

    with SessionLocal() as db:
        sess = db.get(TourSession, slot_id)
        far_date = get_vn_date_str(25)
        far_start = parse_vn_slot_datetime(far_date, "11:45")
        sess.date = far_date
        sess.start_time = "11:45"
        sess.start_at = far_start
        sess.end_at = far_start + timedelta(hours=2)
        db.commit()

    detail = pub.get(f"/api/v1/bookings/{bk['id']}", headers=h_cust).json()["booking"]
    listed = next(
        x for x in pub.get("/api/v1/bookings/me", headers=h_cust).json()["bookings"] if x["id"] == bk["id"]
    )
    assert detail["effective_refund_percent"] == 0
    assert listed["effective_refund_percent"] == 0

    cancelled = pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust).json()
    assert cancelled["refund_percent"] == 0
    assert cancelled["refund_amount"] == 0