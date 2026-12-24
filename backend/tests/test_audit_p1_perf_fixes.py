"""Regression tests for Section 3 (P1 Logic/Security/Ops) & Section 4 (Performance) audit fixes."""

from __future__ import annotations

import json
from datetime import timedelta
from types import SimpleNamespace

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from pydantic import BaseModel
from sqlalchemy import event
from sqlalchemy.exc import IntegrityError
from starlette.requests import Request

from src.ai import client as ai_client_mod
from src.ai.guard import AIUnavailable
from src.ai.models import AiUsage, TourEmbedding
from src.audit import service as audit_service
from src.auth import deps as auth_deps
from src.booking.models import Booking
from src.common.cache import PUBLIC_CATALOG_NS, CacheStore, _UpstashRestBackend
from src.common.config import Settings, get_settings
from src.common.errors import AppError
from src.common.rate_limit import SlidingWindowRateLimiter
from src.common.time_utils import utc_now
from src.outbox.models import OutboxEvent, ProcessedEvent
from src.outbox.service import MAX_OUTBOX_RETRIES, enqueue_event, relay_pending_events
from src.passport import service as passport_service
from src.payment.models import Refund
from src.scheduler.jobs import update_session_lifecycle
from src.security.checkin_qr import _load_ec_key_pair
from src.security.pii import mask_phone
from src.tour.models import Provider, Tour, TourSession
from src.tour.slots import update_slot_capacity
from tests.conftest import login_admin, login_public


def _make_request(peer_ip: str = "10.0.0.5", headers: dict[str, str] | None = None) -> Request:
    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": raw_headers,
        "client": (peer_ip, 12345),
    }
    return Request(scope)


def test_mask_phone_handles_short_and_normal_lengths():
    assert mask_phone(None) is None
    assert mask_phone("") is None
    assert mask_phone("1") == "*"
    assert mask_phone("1234") == "****"
    # Previously len 5 returned "123345" and len 6 returned "123456" (full leak!)
    assert mask_phone("12345") == "***45"
    assert mask_phone("123456") == "****56"
    assert mask_phone("1234567") == "123*567"
    assert mask_phone("0901234567") == "090****567"
    assert mask_phone("01234567890") == "012*****890"


def test_allow_demo_pay_flag_and_fail_closed_in_production(test_env, monkeypatch):
    from src.booking import router as booking_router

    pub = test_env["public"]
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]
    headers = {"Authorization": f"Bearer {cust_tok}"}

    res = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": "allow-demo-pay-test-1"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201, res.text
    bid = res.json()["booking"]["id"]

    # Explicit ALLOW_DEMO_PAY=False disables demo-pay on staging even with mock gateway
    staging_disabled = Settings(
        _env_file=None,
        APP_ENV="staging",
        PAYMENT_GATEWAY="mock",
        ALLOW_DEMO_PAY=False,
        JWT_SECRET_KEY="a" * 32,
        ADMIN_JWT_SECRET_KEY="b" * 32,
        REFUND_PREVIEW_SECRET="c" * 32,
        MOCK_GATEWAY_SECRET="d" * 32,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM="test-pem",
    )
    assert staging_disabled.demo_pay_allowed is False
    monkeypatch.setattr(booking_router, "get_settings", lambda: staging_disabled)
    assert pub.post(f"/api/v1/bookings/{bid}/demo-pay", headers=headers).status_code == 404

    # Production ALWAYS fails closed even if ALLOW_DEMO_PAY=True
    prod_try = staging_disabled.model_copy(
        update={"APP_ENV": "production", "PAYMENT_GATEWAY": "momo", "ALLOW_DEMO_PAY": True}
    )
    assert prod_try.demo_pay_allowed is False


def test_extract_client_ip_serverless_edge_headers_and_non_serverless_spoof_guard(monkeypatch):
    serverless_settings = Settings(_env_file=None, APP_ENV="dev", SERVERLESS=True)
    monkeypatch.setattr(auth_deps, "get_settings", lambda: serverless_settings)
    req_vercel = _make_request(
        peer_ip="10.0.0.99",
        headers={"x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1"},
    )
    assert auth_deps.extract_client_ip(req_vercel) == "203.0.113.42"

    # x-real-ip is NOT trusted by default in serverless mode (prevents spoofing outside Vercel)
    req_real_ip = _make_request(
        peer_ip="10.0.0.99",
        headers={"x-real-ip": "198.51.100.7"},
    )
    assert auth_deps.extract_client_ip(req_real_ip) == "10.0.0.99"

    # Empty SERVERLESS_TRUSTED_IP_HEADERS fails closed to TCP peer IP
    closed_settings = Settings(
        _env_file=None, APP_ENV="dev", SERVERLESS=True, SERVERLESS_TRUSTED_IP_HEADERS=""
    )
    monkeypatch.setattr(auth_deps, "get_settings", lambda: closed_settings)
    assert auth_deps.extract_client_ip(req_vercel) == "10.0.0.99"

    # When SERVERLESS=False, untrusted peer cannot spoof via x-vercel-forwarded-for
    local_settings = Settings(_env_file=None, APP_ENV="dev", SERVERLESS=False)
    monkeypatch.setattr(auth_deps, "get_settings", lambda: local_settings)
    assert auth_deps.extract_client_ip(req_vercel) == "10.0.0.99"


def test_rate_limiter_bounded_buckets_and_window_clear():
    rl = SlidingWindowRateLimiter()
    rl.MAX_BUCKETS = 16
    for i in range(40):
        rl.record(f"k-{i}", window_seconds=60)
    assert len(rl._buckets) <= 16

    rl.reset()
    rl.hit("login-key", limit=1, window_seconds=300, message="limited")
    with pytest.raises(AppError) as exc_info:
        rl.hit("login-key", limit=1, window_seconds=300, message="limited")
    assert exc_info.value.status_code == 429

    rl.clear("login-key", window_seconds=300)
    rl.hit("login-key", limit=1, window_seconds=300, message="limited")


def test_public_fresh_bypass_rate_limited_without_blocking_cached_reads(test_env):
    pub = test_env["public"]
    for _ in range(30):
        r = pub.get("/api/v1/bootstrap?fresh=1")
        assert r.status_code == 200
    r_31 = pub.get("/api/v1/bootstrap?fresh=1")
    assert r_31.status_code == 429
    assert r_31.json()["code"] == "RATE_LIMITED"

    # Regular cached reads are NOT blocked
    r_cached = pub.get("/api/v1/bootstrap")
    assert r_cached.status_code == 200


def test_cache_store_miss_fetches_ns_version_once_and_upstash_pipeline_incr():
    kv: dict[str, str] = {}
    requests_seen: list[tuple[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        requests_seen.append((request.url.path, body))
        if request.url.path.endswith("/pipeline"):
            out = []
            for cmd in body:
                if cmd[0] == "INCR":
                    nxt = int(kv.get(cmd[1], "0")) + 1
                    kv[cmd[1]] = str(nxt)
                    out.append({"result": nxt})
                elif cmd[0] == "EXPIRE":
                    out.append({"result": 1})
                else:
                    out.append({"result": None})
            return httpx.Response(200, json=out)
        op = body[0]
        if op == "GET":
            return httpx.Response(200, json={"result": kv.get(body[1])})
        if op == "SETEX":
            kv[body[1]] = str(body[3])
            return httpx.Response(200, json={"result": "OK"})
        if op == "INCR":
            nxt = int(kv.get(body[1], "0")) + 1
            kv[body[1]] = str(nxt)
            return httpx.Response(200, json={"result": nxt})
        return httpx.Response(400, json={"error": "unknown"})

    backend = _UpstashRestBackend("https://fake-upstash.example.com", "tok")
    backend._client = httpx.Client(transport=httpx.MockTransport(handler))

    store = CacheStore()
    store._remote = backend
    store._initialized = True

    # Cache miss should execute exactly 3 commands: GET ns, GET key, SETEX key (NOT 2x GET ns!)
    store.get_or_load(PUBLIC_CATALOG_NS, "miss_once", 60, lambda: {"ok": True})
    assert len(requests_seen) == 3
    assert requests_seen[0][1][0] == "GET"
    assert requests_seen[1][1][0] == "GET"
    assert requests_seen[2][1][0] == "SETEX"

    # incr with ttl uses single atomic /pipeline call
    requests_seen.clear()
    val = backend.incr("dss:v1:rl:test", ttl=60)
    assert val == 1
    assert len(requests_seen) == 1
    assert requests_seen[0][0].endswith("/pipeline")


def test_update_slot_capacity_atomic_clamping_and_status_toggle(test_env):
    SessionLocal = test_env["SessionLocal"]
    with SessionLocal() as db:
        prov = db.query(Provider).filter(Provider.id == "a0000000-0000-4000-8000-000000000001").one()
        slot = db.get(TourSession, "slot-1")
        assert slot is not None
        tour = db.get(Tour, slot.tour_id)
        assert tour is not None
        assert slot.booked_count >= 1

        # Upcoming / booked slot cannot have capacity edited under provider commitment policy
        with pytest.raises(AppError) as exc_upcoming:
            update_slot_capacity(db, prov, slot.id, -1)
        assert exc_upcoming.value.status_code == 409

        # Expired unbooked slot allows atomic clamping within [1, tour.max_capacity]
        slot3 = db.get(TourSession, "slot-3")
        assert slot3 is not None
        slot3.start_at = utc_now() - timedelta(hours=2)
        slot3.end_at = utc_now()
        slot3.booked_count = 0
        slot3.status = "closed"
        db.commit()

        out_min = update_slot_capacity(db, prov, slot3.id, -999)
        assert out_min["capacity"] == 1

        out_max = update_slot_capacity(db, prov, slot3.id, 999)
        assert out_max["capacity"] == tour.max_capacity


def test_outbox_savepoint_isolation_and_retry_cap(test_env, monkeypatch):
    from src.notification import service as notif_service
    from src.passport import service as pp_service

    SessionLocal = test_env["SessionLocal"]
    with SessionLocal() as db:
        ev = enqueue_event(
            db,
            topic="booking.completed",
            payload={
                "booking_id": "bk-fake-savepoint",
                "booking_code": "DSS-SP0001",
                "user_id": "00000000-0000-4000-8000-000000000001",
                "provider_id": "a0000000-0000-4000-8000-000000000001",
                "tour_id": "b0000000-0000-4000-8000-000000000001",
            },
        )
        ev_id = ev.id
        db.commit()

    def boom(_db, _payload):
        raise RuntimeError("simulated passport failure")

    monkeypatch.setattr(pp_service, "handle_booking_completed_event", boom)

    with SessionLocal() as db:
        # First consumer adds Notification + ProcessedEvent, second consumer throws -> savepoint rolls back both!
        relayed = relay_pending_events(db)
        assert relayed == 0
        db.commit()

        row = db.get(OutboxEvent, ev_id)
        assert row is not None
        assert row.published_at is None
        assert row.retry_count == 1
        assert "simulated passport failure" in (row.last_error or "")
        assert (
            db.query(ProcessedEvent).filter(ProcessedEvent.event_id == ev_id).count() == 0
        )

        # At MAX_OUTBOX_RETRIES, relay_pending_events skips the poisoned event
        row.retry_count = MAX_OUTBOX_RETRIES
        db.commit()
        called = {"count": 0}
        orig_notif = notif_service.handle_outbox_notification_event

        def spy_notif(*args, **kwargs):
            called["count"] += 1
            return orig_notif(*args, **kwargs)

        monkeypatch.setattr(notif_service, "handle_outbox_notification_event", spy_notif)
        assert relay_pending_events(db) == 0
        assert called["count"] == 0


def test_update_session_lifecycle_skips_done_and_batches_queries(test_env):
    SessionLocal = test_env["SessionLocal"]
    eng = test_env["engine"]
    now = utc_now()

    with SessionLocal() as db:
        # Add 15 already-done historical sessions + 5 ended closed sessions
        tour_id = "b0000000-0000-4000-8000-000000000001"
        for i in range(15):
            db.add(
                TourSession(
                    id=f"slot-done-hist-{i}",
                    tour_id=tour_id,
                    date=f"2025-01-{(i + 1):02d}",
                    start_time="09:00",
                    start_at=now - timedelta(days=30 + i),
                    end_at=now - timedelta(days=30 + i) + timedelta(hours=2),
                    capacity=10,
                    booked_count=0,
                    status="done",
                    is_locked=False,
                )
            )
        for i in range(5):
            db.add(
                TourSession(
                    id=f"slot-closed-ended-{i}",
                    tour_id=tour_id,
                    date=f"2025-02-{(i + 1):02d}",
                    start_time="09:00",
                    start_at=now - timedelta(days=3 + i),
                    end_at=now - timedelta(days=3 + i) + timedelta(hours=2),
                    capacity=10,
                    booked_count=0,
                    status="closed",
                    is_locked=False,
                )
            )
        db.commit()

        sql_count = {"n": 0}

        def _count_sql(*_args):
            sql_count["n"] += 1

        event.listen(eng, "before_cursor_execute", _count_sql)
        try:
            res = update_session_lifecycle(db)
            db.commit()
        finally:
            event.remove(eng, "before_cursor_execute", _count_sql)

        assert res["done"] >= 5
        # O(1) batched SQL queries (not 2*N = 40+ queries!)
        assert sql_count["n"] <= 10, f"Expected batched lifecycle SQL, got {sql_count['n']}"

        # Second run finds zero non-done ended sessions to settle
        res2 = update_session_lifecycle(db)
        assert res2["done"] == 0


def test_verify_audit_chain_keyset_batches(test_env, monkeypatch):
    SessionLocal = test_env["SessionLocal"]
    monkeypatch.setattr(audit_service, "AUDIT_VERIFY_BATCH_SIZE", 2)
    with SessionLocal() as db:
        out = audit_service.verify_audit_chain(db)
        assert out["ok"] is True
        assert out["total_checked"] >= 1
        assert out["broken_id"] is None


def test_delete_customer_cancels_future_confirmed_bookings_and_provider_cleans_embeddings(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = {"Authorization": f"Bearer {sa['access_token']}"}

    # Customer 1 owns future confirmed booking bk-101 on slot-1 (2 seats, 600,000 VND)
    cust_login = login_public(pub, "0901234567", "password123")
    cust_id = cust_login["user"]["id"]

    with SessionLocal() as db:
        before_slot1 = db.get(TourSession, "slot-1").booked_count
        bk101_before = db.get(Booking, "bk-101")
        assert bk101_before is not None and bk101_before.status == "confirmed"

    del_cust = adm.post(
        f"/api/v1/admin/users/{cust_id}/action",
        headers=h_sa,
        json={"action": "delete", "reason": "Xóa theo yêu cầu"},
    )
    assert del_cust.status_code == 200, del_cust.text

    with SessionLocal() as db:
        bk101 = db.get(Booking, "bk-101")
        assert bk101.status == "cancelled"
        assert bk101.cancelled_reason == "user_deleted"
        assert db.get(TourSession, "slot-1").booked_count == before_slot1 - bk101.guest_count
        ref = db.query(Refund).filter(Refund.booking_id == "bk-101").first()
        assert ref is not None
        assert ref.status == "pending"
        assert ref.amount == bk101.total_price

        # Seed a TourEmbedding for provider 1's tour, then delete provider 1
        prov1 = db.get(Provider, "a0000000-0000-4000-8000-000000000001")
        prov1_uid = prov1.user_id
        db.add(
            TourEmbedding(
                tour_id="b0000000-0000-4000-8000-000000000001",
                model="test-embed",
                content_hash="abc123",
                embedding=[0.1, 0.2, 0.3, 0.4],
            )
        )
        db.commit()

    del_prov = adm.post(
        f"/api/v1/admin/users/{prov1_uid}/action",
        headers=h_sa,
        json={"action": "delete", "reason": "Đóng xưởng"},
    )
    assert del_prov.status_code == 200, del_prov.text

    with SessionLocal() as db:
        assert (
            db.query(TourEmbedding)
            .filter(TourEmbedding.tour_id == "b0000000-0000-4000-8000-000000000001")
            .count()
            == 0
        )


def test_ai_structured_malformed_json_raises_ai_unavailable_and_sse_closes_db(test_env, monkeypatch):
    for k, v in {
        "AI_ENABLED": "true",
        "AI_BASE_URL": "https://ai-gateway.vercel.sh/v1",
        "AI_API_KEY": "fake-key",
        "AI_CHAT_MODEL": "openai/gpt-5-nano",
        "AI_EMBED_MODEL": "openai/text-embedding-3-small",
        "AI_EMBED_DIM": "4",
    }.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()

    try:
        class _Schema(BaseModel):
            ok: bool

        class _BadStructuredClient:
            def __init__(self):
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(
                        parse=lambda **_kw: SimpleNamespace(
                            model="openai/gpt-5-nano",
                            usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
                            choices=[
                                SimpleNamespace(
                                    message=SimpleNamespace(parsed=None, content="{not valid json")
                                )
                            ],
                        )
                    )
                )

        monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: _BadStructuredClient())
        with test_env["SessionLocal"]() as db:
            with pytest.raises(AIUnavailable):
                ai_client_mod.call_structured(
                    db,
                    feature="test_structured",
                    user_id=None,
                    messages=[{"role": "user", "content": "hi"}],
                    schema_model=_Schema,
                )

        # SSE streaming chat records usage via fresh short-lived session after closing request DB
        pub = test_env["public"]
        cust_tok = login_public(pub, "0901234567", "password123")["access_token"]

        def fake_create(**kwargs):
            if kwargs.get("stream"):
                return iter(
                    [
                        SimpleNamespace(
                            model="openai/gpt-5-nano",
                            usage=None,
                            choices=[SimpleNamespace(delta=SimpleNamespace(content="Xin chào!"))],
                        ),
                        SimpleNamespace(
                            model="openai/gpt-5-nano",
                            usage=SimpleNamespace(prompt_tokens=33, completion_tokens=11),
                            choices=[],
                        ),
                    ]
                )
            # Force tool step then stream
            return SimpleNamespace(
                model="openai/gpt-5-nano",
                usage=SimpleNamespace(prompt_tokens=20, completion_tokens=5),
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content="",
                            tool_calls=[
                                SimpleNamespace(
                                    id="tc-1",
                                    function=SimpleNamespace(name="get_refund_policy", arguments="{}"),
                                )
                            ],
                        )
                    )
                ],
            )

        class _StreamClient:
            def __init__(self):
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(create=fake_create)
                )

        monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: _StreamClient())
        r = pub.post(
            "/api/v1/ai/chat",
            headers={"Authorization": f"Bearer {cust_tok}"},
            json={"messages": [{"role": "user", "content": "Chính sách hoàn tiền?"}]},
        )
        assert r.status_code == 200
        assert "Xin chào!" in r.text
        with test_env["SessionLocal"]() as db:
            usage_rows = db.query(AiUsage).filter(AiUsage.feature == "chat").all()
            assert any(u.input_tokens == 33 and u.output_tokens == 11 for u in usage_rows)
    finally:
        monkeypatch.setenv("AI_ENABLED", "false")
        get_settings.cache_clear()
        ai_client_mod.reset_ai_client()


def test_checkin_qr_rejects_non_ec_key_with_type_error():
    rsa_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    rsa_pem = rsa_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    with pytest.raises(TypeError):
        _load_ec_key_pair(rsa_pem)


def test_admin_app_mounts_uploads_static_files(test_env):
    adm = test_env["admin"]
    # Hardened /uploads/{filename} route returns 404 for nonexistent image and enforces IP gate
    res = adm.get("/uploads/nonexistent-check.jpg")
    assert res.status_code == 404
    assert any(getattr(r, "path", None) == "/uploads/{filename}" for r in adm.app.routes)


def test_submit_review_maps_integrity_error_to_409(test_env, monkeypatch):
    SessionLocal = test_env["SessionLocal"]
    with SessionLocal() as db:
        bk = db.get(Booking, "bk-103")
        assert bk is not None and bk.status == "checked_in"

        def fake_commit():
            raise IntegrityError("INSERT INTO reviews", {}, Exception("UNIQUE constraint failed"))

        monkeypatch.setattr(db, "commit", fake_commit)
        with pytest.raises(AppError) as exc_info:
            passport_service.submit_review(
                db,
                booking_id=bk.id,
                user_id=bk.user_id,
                user_name=bk.visitor_name,
                rating=5,
                comment="Trải nghiệm tuyệt vời!",
            )
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "CONFLICT"
