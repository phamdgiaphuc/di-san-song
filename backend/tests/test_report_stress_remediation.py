"""Regression & concurrency tests covering every P0/P1/P2 finding in Report.md."""

from __future__ import annotations

import asyncio
import inspect
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, text
from sqlalchemy.exc import InternalError, OperationalError, TimeoutError as SATimeoutError
from sqlalchemy.orm import sessionmaker

from src import main_admin, main_api
from src.ai import client as ai_client_mod
from src.ai import insights_service
from src.ai.models import TourEmbedding
from src.auth import deps as auth_deps
from src.auth.models import User
from src.auth.service import issue_otp
from src.booking.models import Booking
from src.common import cache as cache_mod
from src.common import db as db_mod
from src.common import rate_limit as rl_mod
from src.common.cache import CacheStore, _UpstashRestBackend
from src.common.config import Settings, get_settings
from src.common.db import create_db_engine
from src.common.errors import AppError
from src.common.rate_limit import SlidingWindowRateLimiter
from src.common.time_utils import utc_now
from src.main_admin import create_admin_app
from src.main_api import create_public_app
from src.notification.models import Notification
from src.outbox.models import OutboxEvent, ProcessedEvent
from src.outbox.service import relay_pending_events
from src.passport.models import PassportStamp, Review
from src.payment.models import Payment, Refund
from src.scheduler.jobs import cleanup_stale_unpaid_bookings, sweep_expired_holds
from src.security.totp import compute_totp
from src.tour.models import TourSession
from tests.conftest import login_admin, login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"

_STRICT_SECRETS = dict(
    JWT_SECRET_KEY="A" * 40,
    ADMIN_JWT_SECRET_KEY="B" * 40,
    REFUND_PREVIEW_SECRET="C" * 40,
    MOCK_GATEWAY_SECRET="D" * 40,
)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _enable_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    for k, v in {
        "AI_ENABLED": "true",
        "AI_BASE_URL": "https://ai-gateway.vercel.sh/v1",
        "AI_API_KEY": "test-fake-key",
        "AI_CHAT_MODEL": "openai/gpt-5-nano",
        "AI_EMBED_MODEL": "openai/text-embedding-3-small",
        "AI_EMBED_DIM": "4",
        "AI_DAILY_TOKEN_LIMIT_PER_USER": "20000",
        "AI_GLOBAL_DAILY_TOKEN_LIMIT": "400000",
    }.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


def _disable_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_ENABLED", "false")
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


def _make_slot(
    db,
    *,
    slot_id: str,
    capacity: int = 10,
    booked: int = 0,
    status: str = "open",
    days_ahead: int = 5,
    start_time: str = "09:00",
) -> TourSession:
    start_at = utc_now() + timedelta(days=days_ahead)
    slot = TourSession(
        id=slot_id,
        tour_id=TOUR_1,
        date=start_at.strftime("%Y-%m-%d"),
        start_time=start_time,
        start_at=start_at,
        end_at=start_at + timedelta(hours=2),
        capacity=capacity,
        booked_count=booked,
        status=status,
        is_locked=False,
    )
    db.add(slot)
    db.flush()
    return slot


# ---------------------------------------------------------------------------
# 1. Error Handling (Report §6.2 — P0)
# ---------------------------------------------------------------------------


def test_db_timeout_and_internal_contention_errors_return_503(test_env):
    class _FakePgExc(Exception):
        def __init__(self, msg: str, sqlstate: str):
            super().__init__(msg)
            self.sqlstate = sqlstate

    app = create_public_app()

    @app.get("/_test/pool_timeout")
    def _pool_timeout():
        raise SATimeoutError("QueuePool limit of size 3 overflow 4 reached, connection timed out")

    @app.get("/_test/idle_tx")
    def _idle_tx():
        raise InternalError(
            "SELECT 1",
            {},
            _FakePgExc("terminating connection due to idle-in-transaction timeout", "25P03"),
        )

    @app.get("/_test/too_many_conns")
    def _too_many():
        raise OperationalError(
            "CONNECT",
            {},
            _FakePgExc("sorry, too many clients already", "53300"),
        )

    @app.get("/_test/non_contention_internal")
    def _non_contention():
        raise InternalError("UPDATE x", {}, _FakePgExc("some unrelated internal error", "XX000"))

    client = TestClient(app, raise_server_exceptions=False)
    for path in ("/_test/pool_timeout", "/_test/idle_tx", "/_test/too_many_conns"):
        res = client.get(path)
        assert res.status_code == 503, f"{path}: {res.status_code} {res.text}"
        assert res.headers.get("retry-after") == "1"
        body = res.json()
        assert body["code"] == "SERVICE_BUSY"
        assert "QueuePool" not in body["message"]
        assert "25P03" not in body["message"]

    res_500 = client.get("/_test/non_contention_internal")
    assert res_500.status_code == 500
    assert res_500.json()["code"] == "INTERNAL_ERROR"


# ---------------------------------------------------------------------------
# 2. Pool Timeout, Serverless vs Long-Lived Defaults, Auth Session Release & Concurrency (Report §6.1)
# ---------------------------------------------------------------------------


def test_pool_timeout_and_serverless_vs_long_lived_defaults():
    eng_default = create_db_engine("postgresql://u:p@localhost:5432/db")
    try:
        assert eng_default.pool.timeout() == 3.0
    finally:
        eng_default.dispose()

    eng_custom = create_db_engine("postgresql://u:p@localhost:5432/db", pool_timeout=1.5)
    try:
        assert eng_custom.pool.timeout() == 1.5
    finally:
        eng_custom.dispose()

    sl = Settings(_env_file=None, APP_ENV="dev", SERVERLESS=True)
    assert (sl.DB_OLTP_POOL_SIZE, sl.DB_OLTP_MAX_OVERFLOW) == (2, 3)
    assert (sl.DB_READ_POOL_SIZE, sl.DB_READ_MAX_OVERFLOW) == (1, 1)
    assert (sl.DB_ADMIN_POOL_SIZE, sl.DB_ADMIN_MAX_OVERFLOW) == (1, 1)
    assert sl.DB_POOL_TIMEOUT_SECONDS == 3.0

    ll = Settings(_env_file=None, APP_ENV="dev", SERVERLESS=False)
    assert (ll.DB_OLTP_POOL_SIZE, ll.DB_OLTP_MAX_OVERFLOW) == (5, 10)
    assert (ll.DB_READ_POOL_SIZE, ll.DB_READ_MAX_OVERFLOW) == (3, 5)
    assert (ll.DB_ADMIN_POOL_SIZE, ll.DB_ADMIN_MAX_OVERFLOW) == (2, 2)

    override = Settings(_env_file=None, APP_ENV="dev", SERVERLESS=True, DB_OLTP_POOL_SIZE=9)
    assert override.DB_OLTP_POOL_SIZE == 9


def test_auth_dep_closes_session_before_handler_and_runs_single_query(test_env, monkeypatch):
    pub = test_env["public"]
    eng = test_env["engine"]
    SessionLocal = test_env["SessionLocal"]
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]

    state = {"active_auth_sessions": 0, "sql_count": 0, "seen_in_handler": None}

    orig_open_oltp = db_mod.open_oltp_session

    def _tracked_open_oltp(*, mark_route: bool = True):
        sess = orig_open_oltp(mark_route=mark_route)
        if not mark_route:
            state["active_auth_sessions"] += 1
            orig_close = sess.close

            def _tracked_close():
                state["active_auth_sessions"] -= 1
                return orig_close()

            sess.close = _tracked_close  # type: ignore[method-assign]
        return sess

    monkeypatch.setattr(db_mod, "open_oltp_session", _tracked_open_oltp)

    app = pub.app

    @app.get("/_test/auth_session_closed")
    def _handler(principal=auth_deps.Depends(auth_deps.require_customer)):
        state["seen_in_handler"] = state["active_auth_sessions"]
        return {"uid": principal.user.id}

    def _count_sql(*_args):
        state["sql_count"] += 1

    event.listen(eng, "before_cursor_execute", _count_sql)
    try:
        res = pub.get("/_test/auth_session_closed", headers=_auth(cust_tok))
    finally:
        event.remove(eng, "before_cursor_execute", _count_sql)

    assert res.status_code == 200
    assert state["seen_in_handler"] == 0, "Auth DB session must be closed before endpoint body executes"
    assert state["sql_count"] == 1, f"Expected 1 SQL query for auth check, got {state['sql_count']}"


def test_concurrent_bookings_no_500_no_oversell(test_env, monkeypatch):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    with SessionLocal() as db:
        slot = _make_slot(db, slot_id="slot-flash-tight", capacity=5, days_ahead=12)
        db.commit()
        slot_id = slot.id

    cust_tokens: list[str] = []
    for i in range(40):
        if i % 15 == 0:
            rl_mod.reset_rate_limiter()
        reg = pub.post(
            "/api/v1/auth/register",
            json={
                "role": "customer",
                "name": f"Flash Buyer {i}",
                "phone": f"094400{i:04d}",
                "password": "Password123!",
                "email": f"flash{i}@example.vn",
            },
        )
        assert reg.status_code == 201, reg.text
        cust_tokens.append(reg.json()["access_token"])

    async def _noop_async(*_args, **_kwargs):
        return None

    # Bypass IP rate limit so all 40 requests genuinely race reserve_seats simultaneously
    monkeypatch.setattr(rl_mod.rate_limiter, "ahit", _noop_async)

    async def _run_burst():
        transport = httpx.ASGITransport(app=pub.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            async def _book(idx: int):
                return await client.post(
                    "/api/v1/bookings",
                    headers={
                        **_auth(cust_tokens[idx]),
                        "Idempotency-Key": f"flash-tight-{idx}",
                    },
                    json={
                        "tour_id": TOUR_1,
                        "slot_id": slot_id,
                        "guests": 1,
                        "visitor_name": f"Flash Buyer {idx}",
                        "visitor_cccd": f"001201{idx:06d}",
                        "visitor_phone": f"094400{idx:04d}",
                    },
                )

            return await asyncio.gather(*[_book(i) for i in range(40)])

    responses = asyncio.run(_run_burst())
    statuses = [r.status_code for r in responses]
    assert all(s != 500 for s in statuses), f"Unexpected 500s: {statuses}"
    created = sum(1 for s in statuses if s == 201)
    assert created == 5, f"Expected exactly 5 created bookings, got {created} ({statuses})"
    assert all(s in (201, 409, 503) for s in statuses), f"Unexpected statuses: {statuses}"

    with SessionLocal() as db:
        slot_after = db.get(TourSession, slot_id)
        assert slot_after is not None
        assert slot_after.booked_count == 5
        assert slot_after.status == "full"


def test_concurrent_slow_sse_does_not_block_health(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    try:
        pub = test_env["public"]
        cust_tok = login_public(pub, "0901234567", "password123")["access_token"]

        class _SlowAsyncStream:
            def __aiter__(self):
                self._i = 0
                return self

            async def __anext__(self):
                if self._i >= 2:
                    raise StopAsyncIteration
                await asyncio.sleep(0.08)
                self._i += 1
                if self._i == 1:
                    return SimpleNamespace(
                        model="openai/gpt-5-nano",
                        usage=None,
                        choices=[SimpleNamespace(delta=SimpleNamespace(content="Xin chào!"))],
                    )
                return SimpleNamespace(
                    model="openai/gpt-5-nano",
                    usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
                    choices=[],
                )

        async def _fake_async_create(**kwargs):
            if kwargs.get("stream"):
                return _SlowAsyncStream()
            return SimpleNamespace(
                model="openai/gpt-5-nano",
                usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content="Xin chào bạn!", tool_calls=[])
                    )
                ],
            )

        fake_async_client = SimpleNamespace(
            chat=SimpleNamespace(completions=SimpleNamespace(create=_fake_async_create))
        )
        monkeypatch.setattr(ai_client_mod, "get_async_ai_client", lambda: fake_async_client)

        async def _run():
            transport = httpx.ASGITransport(app=pub.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                async def _sse(i: int):
                    return await client.post(
                        "/api/v1/ai/chat",
                        headers=_auth(cust_tok),
                        json={"messages": [{"role": "user", "content": f"Gợi ý tour {i}"}]},
                    )

                async def _health():
                    t0 = time.perf_counter()
                    r = await client.get("/health")
                    return r.status_code, (time.perf_counter() - t0) * 1000.0

                # Raise rate limit just for this concurrency check
                monkeypatch.setattr(rl_mod.rate_limiter, "ahit", _noop_async)
                sse_tasks = [asyncio.create_task(_sse(i)) for i in range(50)]
                await asyncio.sleep(0.02)
                health_results = await asyncio.gather(*[_health() for _ in range(10)])
                sse_results = await asyncio.gather(*sse_tasks)
                return sse_results, health_results

        async def _noop_async(*_args, **_kwargs):
            return None

        sse_results, health_results = asyncio.run(_run())
        assert all(code == 200 and ms < 500.0 for code, ms in health_results), health_results
        assert all(r.status_code == 200 for r in sse_results), [r.status_code for r in sse_results]
    finally:
        _disable_ai(monkeypatch)


def test_detached_user_mutations_persist_for_otp_and_admin_mfa(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # OTP verification persists on detached principal.user
    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "customer",
            "name": "Detached OTP User",
            "phone": "0933112233",
            "password": "Password123!",
            "email": "detached.otp@example.vn",
        },
    )
    assert reg.status_code == 201
    uid = reg.json()["user"]["id"]
    u_tok = reg.json()["access_token"]
    with SessionLocal() as db:
        u = db.get(User, uid)
        u.email_verified = False
        otp_code = issue_otp(db, u, "email")
        db.commit()

    vr = pub.post(
        "/api/v1/auth/verify-otp",
        headers=_auth(u_tok),
        json={"user_id": uid, "channel": "email", "otp": otp_code},
    )
    assert vr.status_code == 200, vr.text
    assert vr.json()["user"]["email_verified"] is True
    with SessionLocal() as db:
        assert db.get(User, uid).email_verified is True

    # Admin MFA setup/enable/disable persist on detached principal.user
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])
    setup = adm.post("/api/v1/admin/mfa/setup", headers=h_sa)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    with SessionLocal() as db:
        assert db.get(User, sa["user"]["id"]).mfa_secret == secret

    en = adm.post("/api/v1/admin/mfa/verify-enable", headers=h_sa, json={"code": compute_totp(secret)})
    assert en.status_code == 200
    with SessionLocal() as db:
        assert db.get(User, sa["user"]["id"]).mfa_enabled is True

    dis = adm.post(
        "/api/v1/admin/mfa/disable",
        headers=h_sa,
        json={"password": "Admin@123456", "code": compute_totp(secret)},
    )
    assert dis.status_code == 200
    with SessionLocal() as db:
        adm_row = db.get(User, sa["user"]["id"])
        assert adm_row.mfa_enabled is False
        assert adm_row.mfa_secret is None


# ---------------------------------------------------------------------------
# 3. Set-Based Bulk SQL in jobs.py & outbox/service.py (Report §6.3 — P1)
# ---------------------------------------------------------------------------


def test_bulk_sweep_outbox_relay_and_cleanup_queries_are_constant_time(test_env):
    SessionLocal = test_env["SessionLocal"]
    eng = test_env["engine"]
    now = utc_now()
    old_ts = now - timedelta(hours=48)

    with SessionLocal() as db:
        s1 = _make_slot(db, slot_id="slot-bulk-1", capacity=25, booked=25, status="full", days_ahead=20)
        s2 = _make_slot(db, slot_id="slot-bulk-2", capacity=25, booked=25, status="full", days_ahead=21)
        s3 = _make_slot(db, slot_id="slot-bulk-3", capacity=25, booked=10, status="open", days_ahead=22)
        slots = [s1, s2, s3]
        counts = [25, 25, 10]

        idx = 0
        for slot, cnt in zip(slots, counts):
            for _ in range(cnt):
                b = Booking(
                    id=f"bk-bulk-exp-{idx}",
                    code=f"DSS-BX{idx:04d}",
                    user_id="user-visitor-1",
                    session_id=slot.id,
                    tour_id=TOUR_1,
                    provider_id=PROVIDER_1,
                    visitor_name="Bulk Exp",
                    visitor_cccd="001201012345",
                    visitor_phone="0901234567",
                    status="pending",
                    guest_count=1,
                    total_price=100_000,
                    discount_amount=0,
                    idempotency_key=f"bulk-exp-{idx}",
                    request_hash=f"h-{idx}",
                    hold_expires_at=now - timedelta(minutes=10 + idx),
                    created_at=now - timedelta(minutes=30),
                )
                db.add(b)
                db.flush()
                db.add(
                    Payment(
                        booking_id=b.id,
                        gateway="mock",
                        order_ref=f"ORD-BEXP-{idx:04d}",
                        amount=100_000,
                        currency="VND",
                        status="pending",
                    )
                )
                idx += 1
        db.commit()

    # 1. sweep_expired_holds: 60 bookings in <= 8 SQL queries
    sql_count = {"n": 0}

    def _count(*_args):
        sql_count["n"] += 1

    with SessionLocal() as db:
        event.listen(eng, "before_cursor_execute", _count)
        try:
            expired = sweep_expired_holds(db, batch_size=200)
            db.commit()
        finally:
            event.remove(eng, "before_cursor_execute", _count)

        assert expired == 60
        assert sql_count["n"] <= 8, f"Expected <=8 SQL queries for sweep_expired_holds, got {sql_count['n']}"
        assert db.get(TourSession, "slot-bulk-1").booked_count == 0
        assert db.get(TourSession, "slot-bulk-1").status == "open"
        assert db.get(TourSession, "slot-bulk-2").booked_count == 0
        assert db.get(TourSession, "slot-bulk-2").status == "open"
        assert db.get(TourSession, "slot-bulk-3").booked_count == 0
        assert db.query(Payment).filter(Payment.order_ref.like("ORD-BEXP-%"), Payment.status == "failed").count() == 60
        assert db.query(OutboxEvent).filter(OutboxEvent.topic == "booking.expired", OutboxEvent.published_at.is_(None)).count() == 60

    # 2. relay_pending_events: 60 booking.expired events in <= 12 SQL queries
    sql_count["n"] = 0
    with SessionLocal() as db:
        event.listen(eng, "before_cursor_execute", _count)
        try:
            relayed = relay_pending_events(db, limit=100)
            db.commit()
        finally:
            event.remove(eng, "before_cursor_execute", _count)

        assert relayed == 60
        assert sql_count["n"] <= 12, f"Expected <=12 SQL queries for relay_pending_events, got {sql_count['n']}"
        assert db.query(OutboxEvent).filter(OutboxEvent.topic == "booking.expired", OutboxEvent.published_at.is_(None)).count() == 0
        assert db.query(Notification).filter(Notification.template_key == "booking_expired").count() == 60
        assert db.query(ProcessedEvent).filter(ProcessedEvent.consumer == "notification_consumer").count() >= 60

    # 3. cleanup_stale_unpaid_bookings: 50 cleanable + 4 protected (paid, refund, review, stamp)
    with SessionLocal() as db:
        for i in range(50):
            b = Booking(
                id=f"bk-stale-{i}",
                code=f"DSS-ST{i:04d}",
                user_id="user-visitor-1",
                session_id="slot-bulk-3",
                tour_id=TOUR_1,
                provider_id=PROVIDER_1,
                visitor_name="Stale",
                visitor_cccd="001201012345",
                visitor_phone="0901234567",
                status="expired",
                guest_count=1,
                total_price=100_000,
                discount_amount=0,
                idempotency_key=f"stale-cln-{i}",
                request_hash="h",
                hold_expires_at=old_ts,
                created_at=old_ts,
                updated_at=old_ts,
            )
            db.add(b)

        def _add_protected(bid: str, code: str):
            b = Booking(
                id=bid,
                code=code,
                user_id="user-visitor-1",
                session_id="slot-bulk-3",
                tour_id=TOUR_1,
                provider_id=PROVIDER_1,
                visitor_name="Protected",
                visitor_cccd="001201012345",
                visitor_phone="0901234567",
                status="expired",
                guest_count=1,
                total_price=100_000,
                discount_amount=0,
                idempotency_key=f"prot-{bid}",
                request_hash="h",
                hold_expires_at=old_ts,
                created_at=old_ts,
                updated_at=old_ts,
            )
            db.add(b)
            db.flush()
            return b

        b_paid = _add_protected("bk-prot-paid", "DSS-PRPAID")
        db.add(Payment(booking_id=b_paid.id, gateway="mock", order_ref="ORD-PRPAID", amount=100_000, status="paid"))
        b_ref = _add_protected("bk-prot-ref", "DSS-PRREF")
        db.add(Refund(booking_id=b_ref.id, amount=100_000, reason="late_payment", status="pending"))
        b_rev = _add_protected("bk-prot-rev", "DSS-PRREV")
        db.add(Review(booking_id=b_rev.id, tour_id=TOUR_1, provider_id=PROVIDER_1, user_id="user-visitor-1", visitor_name="P", rating=5, comment="ok"))
        b_st = _add_protected("bk-prot-stamp", "DSS-PRSTMP")
        db.add(PassportStamp(user_id="user-visitor-1", provider_id=PROVIDER_1, tour_id=TOUR_1, booking_id=b_st.id, title="T", village="V", craft="Gốm"))
        db.commit()

    sql_count["n"] = 0
    with SessionLocal() as db:
        event.listen(eng, "before_cursor_execute", _count)
        try:
            res = cleanup_stale_unpaid_bookings(db, older_than_hours=24, batch_size=200)
            db.commit()
        finally:
            event.remove(eng, "before_cursor_execute", _count)

        assert res["cleaned_bookings"] == 50
        assert sql_count["n"] <= 10, f"Expected <=10 SQL queries for cleanup_stale_unpaid_bookings, got {sql_count['n']}"
        for pid in ("bk-prot-paid", "bk-prot-ref", "bk-prot-rev", "bk-prot-stamp"):
            assert db.get(Booking, pid) is not None


# ---------------------------------------------------------------------------
# 4. Early read_db Release on AI Endpoints (Report §6.4 — P1)
# ---------------------------------------------------------------------------


def test_ai_endpoints_release_read_session_before_llm_io(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    try:
        pub = test_env["public"]
        SessionLocal = test_env["SessionLocal"]
        # Ensure TOUR_1 has >= 3 reviews and an embedding
        with SessionLocal() as db:
            slot = db.query(TourSession).filter(TourSession.tour_id == TOUR_1).first()
            existing = db.query(Review).filter(Review.tour_id == TOUR_1).count()
            for i in range(max(0, 3 - existing)):
                bk = Booking(
                    id=f"bk-airel-{i}",
                    code=f"DSS-AIR{i:03d}",
                    user_id="user-visitor-1",
                    session_id=slot.id,
                    tour_id=TOUR_1,
                    provider_id=PROVIDER_1,
                    visitor_name="Minh Anh",
                    visitor_cccd="001201012345",
                    visitor_phone="0901234567",
                    status="completed",
                    guest_count=1,
                    total_price=200_000,
                    idempotency_key=f"airel-{i}",
                    request_hash="h",
                    hold_expires_at=utc_now(),
                )
                db.add(bk)
                db.flush()
                db.add(Review(booking_id=bk.id, tour_id=TOUR_1, provider_id=PROVIDER_1, user_id="user-visitor-1", visitor_name="Minh Anh", rating=5, comment="Rất hay!"))
            if not db.query(TourEmbedding).filter(TourEmbedding.tour_id == TOUR_1).first():
                db.add(TourEmbedding(tour_id=TOUR_1, model="openai/text-embedding-3-small", content_hash="ch", embedding=[0.1, 0.2, 0.3, 0.4]))
            db.commit()

        active_read = {"n": 0}
        replica_eng = create_db_engine(test_env["engine"].url.render_as_string(hide_password=False), role_label="read_replica")
        ReplicaSession = sessionmaker(bind=replica_eng, autoflush=False, autocommit=False, expire_on_commit=False)

        def _tracked_replica():
            sess = ReplicaSession()
            active_read["n"] += 1
            orig_close = sess.close

            def _c():
                active_read["n"] -= 1
                return orig_close()

            sess.close = _c  # type: ignore[method-assign]
            return sess

        monkeypatch.setattr(db_mod, "read_engine", replica_eng)
        monkeypatch.setattr(db_mod, "ReadSessionLocal", _tracked_replica)
        monkeypatch.setattr(get_settings(), "DATABASE_READ_URL", "postgresql://ro@replica/db")

        seen_active_during_llm = {}
        parse_entered = asyncio.Event()
        release_parse = asyncio.Event()

        async def _fake_parse(**_kw):
            parse_entered.set()
            await release_parse.wait()
            return SimpleNamespace(
                model="openai/gpt-5-nano",
                usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            parsed=insights_service.ReviewSummaryPayload(
                                summary="Hay", pros=["Vui"], notes=[]
                            ),
                            content="",
                        )
                    )
                ],
            )

        async def _fake_embed(**_kw):
            seen_active_during_llm["search"] = active_read["n"]
            await asyncio.sleep(0.05)
            return SimpleNamespace(
                model="openai/text-embedding-3-small",
                usage=SimpleNamespace(prompt_tokens=5, completion_tokens=0),
                data=[SimpleNamespace(index=0, embedding=[0.1, 0.2, 0.3, 0.4])],
            )

        monkeypatch.setattr(
            ai_client_mod,
            "get_async_ai_client",
            lambda: SimpleNamespace(
                chat=SimpleNamespace(completions=SimpleNamespace(parse=_fake_parse)),
                embeddings=SimpleNamespace(create=_fake_embed),
            ),
        )

        try:
            async def _run():
                transport = httpx.ASGITransport(app=pub.app)
                async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                    # Fire 2 concurrent review-summary requests (1 leader + 1 singleflight follower)
                    t1 = asyncio.create_task(client.get(f"/api/v1/ai/tours/{TOUR_1}/review-summary"))
                    t2 = asyncio.create_task(client.get(f"/api/v1/ai/tours/{TOUR_1}/review-summary"))
                    await parse_entered.wait()
                    # Wait briefly for both short-lived _load_meta threads to finish and close
                    await asyncio.sleep(0.1)
                    seen_active_during_llm["review_summary"] = active_read["n"]
                    release_parse.set()
                    r_sum1, r_sum2 = await asyncio.gather(t1, t2)
                    r_search = await client.get("/api/v1/ai/search?q=trai+nghiem+moi+la")
                    return r_sum1, r_sum2, r_search

            r_sum1, r_sum2, r_search = asyncio.run(_run())
            assert r_sum1.status_code == 200 and r_sum2.status_code == 200
            assert r_search.status_code == 200
            assert r_sum1.headers.get("x-db-route") == "replica"
            assert r_search.headers.get("x-db-route") == "replica"
            assert {r_sum1.json()["cached"], r_sum2.json()["cached"]} == {False, True}
            assert seen_active_during_llm["review_summary"] == 0
            assert seen_active_during_llm["search"] == 0
            assert active_read["n"] == 0
        finally:
            replica_eng.dispose()
    finally:
        _disable_ai(monkeypatch)


# ---------------------------------------------------------------------------
# 5. async def health() & Sliding-Window Counter Rate Limiter (Report §6.5 & §6.6)
# ---------------------------------------------------------------------------


def test_health_endpoints_are_async():
    pub = create_public_app()
    adm = create_admin_app()
    pub_health = next(r.endpoint for r in pub.routes if getattr(r, "path", None) == "/health")
    adm_health = next(r.endpoint for r in adm.routes if getattr(r, "path", None) == "/health")
    assert inspect.iscoroutinefunction(pub_health)
    assert inspect.iscoroutinefunction(adm_health)


def test_distributed_sliding_window_blocks_boundary_burst_sync_and_async(monkeypatch):
    kv: dict[str, int] = {}

    def _exec(cmd: list):
        op = cmd[0]
        if op == "GET":
            val = kv.get(cmd[1])
            return None if val is None else str(val)
        if op == "INCR":
            nxt = int(kv.get(cmd[1], 0)) + 1
            kv[cmd[1]] = nxt
            return nxt
        if op == "EXPIRE":
            return 1
        if op == "DEL":
            for k in cmd[1:]:
                kv.pop(k, None)
            return 1
        return None

    def _handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        if request.url.path.endswith("/pipeline"):
            return httpx.Response(200, json=[{"result": _exec(c)} for c in body])
        return httpx.Response(200, json={"result": _exec(body)})

    backend = _UpstashRestBackend("https://mock-upstash.local", "tok")
    backend._client = httpx.Client(transport=httpx.MockTransport(_handler))
    backend._get_async_client = lambda: httpx.AsyncClient(transport=httpx.MockTransport(_handler))  # type: ignore[method-assign]

    store = CacheStore()
    store._remote = backend
    store._initialized = True
    monkeypatch.setattr(rl_mod, "cache_store", store)
    monkeypatch.setattr(cache_mod, "cache_store", store)

    rl = SlidingWindowRateLimiter()

    # Sync boundary test: 20 hits at t=59.0 (1s before minute rollover), then at t=61.0
    # prev_weight = 59/60 ≈ 0.983 -> 20 * 0.983 = 19.67 already counted, so 11th hit MUST trigger 429!
    monkeypatch.setattr(rl_mod.time, "time", lambda: 59.0)
    for _ in range(20):
        rl.hit("ip_b:sync", limit=30, window_seconds=60, message="limited")

    monkeypatch.setattr(rl_mod.time, "time", lambda: 61.0)
    allowed_after = 0
    blocked = False
    for _ in range(20):
        try:
            rl.hit("ip_b:sync", limit=30, window_seconds=60, message="limited")
            allowed_after += 1
        except AppError as exc:
            assert exc.status_code == 429
            blocked = True
            break
    assert blocked is True
    assert allowed_after <= 11, f"Boundary burst allowed too many requests: {20 + allowed_after}"

    # Clear removes both current & previous buckets
    rl.clear("ip_b:sync", window_seconds=60)
    rl.check("ip_b:sync", limit=30, window_seconds=60, message="limited")

    # Async ahit/acheck/aclear boundary test
    async def _run_async():
        monkeypatch.setattr(rl_mod.time, "time", lambda: 119.0)
        for _ in range(20):
            await rl.ahit("ip_b:async", limit=30, window_seconds=60, message="limited")
        monkeypatch.setattr(rl_mod.time, "time", lambda: 121.0)
        count = 0
        got_429 = False
        for _ in range(20):
            try:
                await rl.ahit("ip_b:async", limit=30, window_seconds=60, message="limited")
                count += 1
            except AppError as exc:
                assert exc.status_code == 429
                got_429 = True
                break
        assert got_429 is True
        assert count <= 11
        await rl.aclear("ip_b:async", window_seconds=60)
        await rl.acheck("ip_b:async", limit=30, window_seconds=60, message="limited")

    asyncio.run(_run_async())


# ---------------------------------------------------------------------------
# 6. Staging Timing Headers, setup_db_roles.sql & Query Count Optimization (Report §6.6)
# ---------------------------------------------------------------------------


def test_staging_timing_headers_policy_and_production_always_hidden(monkeypatch):
    pem = get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM

    stg_default = Settings(
        _env_file=None,
        APP_ENV="staging",
        PAYMENT_GATEWAY="mock",
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        **_STRICT_SECRETS,
    )
    assert stg_default.timing_headers_enabled is False

    stg_on = Settings(
        _env_file=None,
        APP_ENV="staging",
        PAYMENT_GATEWAY="mock",
        TIMING_HEADERS_ENABLED=True,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        **_STRICT_SECRETS,
    )
    assert stg_on.timing_headers_enabled is True

    prod_on = Settings(
        _env_file=None,
        APP_ENV="production",
        PAYMENT_GATEWAY="momo",
        TIMING_HEADERS_ENABLED=True,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        **_STRICT_SECRETS,
    )
    assert prod_on.timing_headers_enabled is False

    for cfg, expect_headers in ((stg_default, False), (stg_on, True), (prod_on, False)):
        monkeypatch.setattr("src.common.config.get_settings", lambda _c=cfg: _c)
        monkeypatch.setattr("src.main_api.get_settings", lambda _c=cfg: _c)
        monkeypatch.setattr("src.common.telemetry.get_settings", lambda _c=cfg: _c)
        client = TestClient(create_public_app())
        r = client.get("/health")
        assert r.status_code == 200
        if expect_headers:
            assert "server-timing" in r.headers
            assert "x-db-queries" in r.headers
        else:
            assert "server-timing" not in r.headers
            assert "x-db-queries" not in r.headers


def test_login_and_booking_query_counts_and_setup_roles_sql(test_env):
    pub = test_env["public"]

    login_res = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0901234567", "password": "password123"},
    )
    assert login_res.status_code == 200, login_res.text
    login_q = int(login_res.headers["x-db-queries"])
    assert login_q <= 5, f"Expected <=5 SQL queries on /auth/login, got {login_q}"

    tok = login_res.json()["access_token"]
    bk_res = pub.post(
        "/api/v1/bookings",
        headers={**_auth(tok), "Idempotency-Key": "qcount-bk-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert bk_res.status_code == 201, bk_res.text
    bk_q = int(bk_res.headers["x-db-queries"])
    assert bk_q <= 12, f"Expected <=12 SQL queries on POST /bookings, got {bk_q}"
    if test_env["engine"].dialect.name == "sqlite":
        assert bk_q <= 11, (
            f"Expected <=11 SQL queries on SQLite (leaving headroom for Postgres FOR UPDATE), got {bk_q}"
        )
    bk = bk_res.json()["booking"]
    assert bk["tour_title"]
    assert bk["provider_name"]
    assert bk["payment_url"]
    assert bk["order_ref"]
    assert bk["slot_date"]
    assert bk["effective_refund_percent"] == 0

    sql_path = Path(__file__).resolve().parents[1] / "scripts" / "setup_db_roles.sql"
    sql_text = sql_path.read_text(encoding="utf-8")
    assert "CONNECTION LIMIT 24" in sql_text
    assert "ALTER ROLE admin_readonly CONNECTION LIMIT 24;" in sql_text


def test_booking_combined_idempotency_and_active_hold_edge_cases(test_env):
    from src.booking.service import _fetch_idempotency_and_active_holds
    from src.common.rate_limit import reset_rate_limiter

    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    uid = cust["user"]["id"]
    h_cust = _auth(cust["access_token"])

    now = utc_now()
    slot_id = "slot-idem-holds-edge"
    with SessionLocal() as db:
        for b in db.query(Booking).filter(Booking.user_id == uid, Booking.status == "pending").all():
            b.status = "cancelled"
        db.add(
            TourSession(
                id=slot_id,
                tour_id=TOUR_1,
                date=(now + timedelta(days=30)).strftime("%Y-%m-%d"),
                start_time="11:30",
                start_at=now + timedelta(days=30),
                end_at=now + timedelta(days=30, hours=2),
                capacity=30,
                booked_count=0,
                status="open",
                is_locked=False,
            )
        )
        db.commit()

    def _payload(guests: int = 1) -> dict:
        return {
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": guests,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        }

    reset_rate_limiter()
    # Create 1 booking then expire its hold: must NOT count toward active holds,
    # yet its idempotency_key must still be detected as a replay.
    r_exp = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": "edge-expired-1"},
        json=_payload(),
    )
    assert r_exp.status_code == 201, r_exp.text
    exp_id = r_exp.json()["booking"]["id"]
    with SessionLocal() as db:
        bk_exp = db.get(Booking, exp_id)
        bk_exp.hold_expires_at = utc_now() - timedelta(minutes=5)
        db.commit()

        found_id, active_cnt = _fetch_idempotency_and_active_holds(
            db, user_id=uid, idempotency_key="edge-expired-1", now=utc_now()
        )
        assert found_id == exp_id
        assert active_cnt == 0

    # Create 2 active holds (1 below default max_holds=3).
    r1 = pub.post("/api/v1/bookings", headers={**h_cust, "Idempotency-Key": "edge-hold-1"}, json=_payload())
    r2 = pub.post("/api/v1/bookings", headers={**h_cust, "Idempotency-Key": "edge-hold-2"}, json=_payload())
    assert r1.status_code == 201 and r2.status_code == 201

    # Boundary race: 4 parallel requests sharing the SAME 3rd Idempotency-Key
    # must yield 1x201 + 3x200 idempotent replays and ZERO 429s.
    reset_rate_limiter()

    def _race_same_key(_i: int) -> tuple[int, bool]:
        res = pub.post(
            "/api/v1/bookings",
            headers={**h_cust, "Idempotency-Key": "edge-hold-3-race"},
            json=_payload(),
        )
        return res.status_code, bool(res.json().get("idempotent_replay", False))

    with ThreadPoolExecutor(max_workers=4) as ex:
        outcomes = list(ex.map(_race_same_key, range(4)))
    assert sorted(code for code, _ in outcomes) == [200, 200, 200, 201], outcomes
    assert sum(1 for _, replay in outcomes if replay) == 3, outcomes

    # Now at 3/3 active holds:
    # - new key -> 429 RATE_LIMITED
    r_over = pub.post("/api/v1/bookings", headers={**h_cust, "Idempotency-Key": "edge-hold-4"}, json=_payload())
    assert r_over.status_code == 429, r_over.text

    # - replay of existing key -> 200 idempotent replay (NOT 429)
    r_replay = pub.post("/api/v1/bookings", headers={**h_cust, "Idempotency-Key": "edge-hold-1"}, json=_payload())
    assert r_replay.status_code == 200, r_replay.text
    assert r_replay.json()["idempotent_replay"] is True

    # - reused key with mismatched payload -> 422 IDEMPOTENCY_KEY_REUSED (NOT 429)
    r_reuse = pub.post("/api/v1/bookings", headers={**h_cust, "Idempotency-Key": "edge-hold-1"}, json=_payload(guests=2))
    assert r_reuse.status_code == 422, r_reuse.text
    assert r_reuse.json()["code"] == "IDEMPOTENCY_KEY_REUSED"
