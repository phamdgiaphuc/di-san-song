"""Stage 1 & Stage 2 Performance Tests: indexes, N+1 elimination, Read Replica routing, shared cache & telemetry."""

from __future__ import annotations

import json
import uuid
from datetime import timedelta

import httpx
from sqlalchemy import text, update
from sqlalchemy.orm import sessionmaker

from src.auth.models import Role, User, UserRole
from src.booking.models import Booking
from src.common import cache as cache_mod
from src.common import db as db_mod
from src.common.cache import PUBLIC_CATALOG_NS, CacheStore, _UpstashRestBackend
from src.common.config import get_settings
from src.common.db import PERF_INDEX_DDL, create_db_engine, init_db
from src.common.time_utils import utc_now
from src.payment.models import Payment
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_admin, login_public


def test_stage1_composite_indexes_exist(test_env):
    eng = test_env["engine"]
    if eng.dialect.name != "sqlite":
        return
    with eng.connect() as conn:
        existing = {
            row[0]
            for row in conn.execute(
                text("SELECT name FROM sqlite_master WHERE type = 'index'")
            ).fetchall()
        }
    expected_names = [
        ddl.split("IF NOT EXISTS ", 1)[1].split(" ON ", 1)[0].strip()
        for ddl in PERF_INDEX_DDL
    ]
    missing = [name for name in expected_names if name not in existing]
    assert not missing, f"Missing Stage 1 composite indexes: {missing}"


def test_stage1_n_plus_1_eliminated_and_server_timing_emitted(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    cust_login = login_public(pub, "0901234567", "password123")
    prov_login = login_public(pub, "0987654321", "provider123")
    adm_login = login_admin(adm, "admin@disansong.vn", "Admin@123456")

    cust_h = {"Authorization": f"Bearer {cust_login['access_token']}"}
    prov_h = {"Authorization": f"Bearer {prov_login['access_token']}"}
    adm_h = {"Authorization": f"Bearer {adm_login['access_token']}"}

    # Seed 15 extra bookings for the same customer & provider and 12 extra users
    now = utc_now()
    with SessionLocal() as db:
        customer = db.query(User).filter(User.phone == "0901234567").one()
        provider = db.query(Provider).filter(Provider.phone == "0987654321").one()
        tour = db.query(Tour).filter(Tour.provider_id == provider.id).first()
        slot = db.query(TourSession).filter(TourSession.tour_id == tour.id).first()
        assert tour and slot

        for i in range(15):
            b = Booking(
                code=f"DSS-P{i:05d}",
                user_id=customer.id,
                session_id=slot.id,
                tour_id=tour.id,
                provider_id=provider.id,
                visitor_name=f"Khách Perf {i}",
                visitor_cccd=f"001099{i:06d}",
                visitor_phone="0901234567",
                visitor_email=f"perf{i}@example.com",
                status="confirmed",
                guest_count=1,
                total_price=250_000,
                discount_amount=0,
                idempotency_key=f"perf-idem-{i}",
                request_hash=f"hash-{i}",
                hold_expires_at=now + timedelta(minutes=15),
                paid_at=now,
                checkin_jti=str(uuid.uuid4()),
                created_at=now - timedelta(minutes=i),
            )
            db.add(b)
            db.flush()
            db.add(
                Payment(
                    booking_id=b.id,
                    gateway="mock",
                    order_ref=f"ORD-PERF-{i:04d}",
                    amount=250_000,
                    currency="VND",
                    status="paid",
                    paid_at=now,
                )
            )

        cust_role = db.query(Role).filter(Role.code == "customer").one()
        for i in range(12):
            u = User(
                email=f"batchuser{i}@example.com",
                phone=f"097700{i:04d}",
                password_hash=customer.password_hash,
                full_name=f"Batch User {i}",
                status="active",
                email_verified=True,
                phone_verified=True,
            )
            db.add(u)
            db.flush()
            db.add(UserRole(user_id=u.id, role_id=cust_role.id))
        db.commit()

    # 1. Customer bookings list: O(1) queries regardless of 15+ rows (was ~6-9*N = 100+ queries!)
    res_me = pub.get("/api/v1/bookings/me", headers=cust_h)
    assert res_me.status_code == 200, res_me.text
    me_bookings = res_me.json()["bookings"]
    assert len(me_bookings) >= 15
    assert all(b["tour_title"] and b["provider_name"] for b in me_bookings)
    me_q = int(res_me.headers["x-db-queries"])
    assert me_q <= 16, f"Expected O(1) queries on /bookings/me, got {me_q}"
    assert "total;dur=" in res_me.headers["server-timing"]
    assert "serialize_bookings_batch;dur=" in res_me.headers["server-timing"]

    # 2. Provider bookings list: O(1) queries + masked CCCD
    res_prov = pub.get("/api/v1/provider/bookings", headers=prov_h)
    assert res_prov.status_code == 200, res_prov.text
    prov_bookings = res_prov.json()["bookings"]
    assert len(prov_bookings) >= 15
    prov_q = int(res_prov.headers["x-db-queries"])
    assert prov_q <= 16, f"Expected O(1) queries on /provider/bookings, got {prov_q}"
    assert "serialize_bookings_batch;dur=" in res_prov.headers["server-timing"]

    # 3. Admin bookings list: O(1) queries (was ~9*N + full Tour/Provider scan!)
    res_adm_b = adm.get("/api/v1/admin/bookings", headers=adm_h)
    assert res_adm_b.status_code == 200, res_adm_b.text
    adm_b_body = res_adm_b.json()
    assert len(adm_b_body["data"]) >= 15
    assert adm_b_body["total"] == len(adm_b_body["data"])
    adm_b_q = int(res_adm_b.headers["x-db-queries"])
    assert adm_b_q <= 25, f"Expected O(1) queries on /admin/bookings, got {adm_b_q}"

    # 4. Admin users list: O(1) queries (was 2*N = 35+ queries!)
    res_adm_u = adm.get("/api/v1/admin/users", headers=adm_h)
    assert res_adm_u.status_code == 200, res_adm_u.text
    adm_u_body = res_adm_u.json()
    assert len(adm_u_body["data"]) >= 15
    assert all(isinstance(u["roles"], list) for u in adm_u_body["data"])
    adm_u_q = int(res_adm_u.headers["x-db-queries"])
    assert adm_u_q <= 12, f"Expected O(1) queries on /admin/users, got {adm_u_q}"
    assert "build_user_profiles_batch;dur=" in res_adm_u.headers["server-timing"]


def test_stage2_cache_hits_and_automatic_commit_invalidation(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # ---- Public bootstrap cache lifecycle ----
    r1 = pub.get("/api/v1/bootstrap")
    assert r1.status_code == 200
    assert r1.headers.get("x-cache") == "MISS"
    assert int(r1.headers["x-db-queries"]) >= 4
    assert "public_bootstrap;dur=" in r1.headers["server-timing"]

    r2 = pub.get("/api/v1/bootstrap")
    assert r2.status_code == 200
    assert r2.headers.get("x-cache") == "HIT"
    assert int(r2.headers["x-db-queries"]) == 0
    assert r2.json() == r1.json()

    # ?fresh=1 bypasses cache
    r_fresh = pub.get("/api/v1/bootstrap?fresh=1")
    assert r_fresh.status_code == 200
    assert r_fresh.headers.get("x-cache") == "BYPASS"
    assert r_fresh.headers.get("cache-control") == "no-store"
    assert int(r_fresh.headers["x-db-queries"]) >= 4

    # ORM mutation on Tour must automatically invalidate PUBLIC_CATALOG_NS on commit
    with SessionLocal() as db:
        tour = db.query(Tour).filter(Tour.status == "published").first()
        assert tour is not None
        tour.title = "Tiêu đề Tour mới sau invalidation"
        db.commit()

    r3 = pub.get("/api/v1/bootstrap")
    assert r3.status_code == 200
    assert r3.headers.get("x-cache") == "MISS"
    assert any(t["title"] == "Tiêu đề Tour mới sau invalidation" for t in r3.json()["tours"])

    # Warm again -> HIT
    r4 = pub.get("/api/v1/bootstrap")
    assert r4.headers.get("x-cache") == "HIT"

    # Core SQL update(TourSession) must ALSO invalidate PUBLIC_CATALOG_NS on commit
    with SessionLocal() as db:
        slot = db.query(TourSession).first()
        assert slot is not None
        db.execute(
            update(TourSession)
            .where(TourSession.id == slot.id)
            .values(capacity=slot.capacity + 1)
        )
        db.commit()

    r5 = pub.get("/api/v1/bootstrap")
    assert r5.headers.get("x-cache") == "MISS"

    # ---- Admin analytics cache lifecycle ----
    adm_login = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    adm_h = {"Authorization": f"Bearer {adm_login['access_token']}"}

    a1 = adm.get("/api/v1/admin/analytics/overview", headers=adm_h)
    assert a1.status_code == 200
    assert a1.headers.get("x-cache") == "MISS"
    assert "compute_admin_analytics;dur=" in a1.headers["server-timing"]
    a1_queries = int(a1.headers["x-db-queries"])

    a2 = adm.get("/api/v1/admin/analytics/overview", headers=adm_h)
    assert a2.status_code == 200
    assert a2.headers.get("x-cache") == "HIT"
    assert a2.json() == a1.json()
    a2_queries = int(a2.headers["x-db-queries"])
    # Auth check runs 3 queries; 0 analytics queries on cache hit
    assert a2_queries < a1_queries

    # Sub-endpoints share the cached analytics computation
    rev = adm.get("/api/v1/admin/analytics/revenue", headers=adm_h)
    assert rev.status_code == 200
    assert rev.headers.get("x-cache") == "HIT"

    # ?fresh=1 bypasses analytics cache
    a_fresh = adm.get("/api/v1/admin/analytics/overview?fresh=1", headers=adm_h)
    assert a_fresh.status_code == 200
    assert a_fresh.headers.get("x-cache") == "BYPASS"

    # Mutating a Booking invalidates ADMIN_ANALYTICS_NS automatically
    with SessionLocal() as db:
        b = db.query(Booking).first()
        assert b is not None
        b.craft_note = "Updated craft note"
        db.commit()

    a3 = adm.get("/api/v1/admin/analytics/overview", headers=adm_h)
    assert a3.status_code == 200
    assert a3.headers.get("x-cache") == "MISS"


def test_stage2_read_replica_and_admin_pool_routing(test_env, tmp_path, monkeypatch):
    pub = test_env["public"]
    adm = test_env["admin"]
    primary_eng = test_env["engine"]

    # Create isolated SessionMakers backed by the same test DB to observe routing
    # (hide_password=False is required on Postgres so URL.__str__() does not mask the password as '***')
    primary_url = primary_eng.url.render_as_string(hide_password=False)
    replica_eng = create_db_engine(primary_url, role_label="read_replica")
    admin_eng = create_db_engine(primary_url, role_label="admin_role")
    ReplicaSession = sessionmaker(bind=replica_eng, autoflush=False, autocommit=False, expire_on_commit=False)
    AdminSession = sessionmaker(bind=admin_eng, autoflush=False, autocommit=False, expire_on_commit=False)

    replica_hits = {"count": 0}
    admin_hits = {"count": 0}

    def counted_replica_session():
        replica_hits["count"] += 1
        return ReplicaSession()

    def counted_admin_session():
        admin_hits["count"] += 1
        return AdminSession()

    monkeypatch.setattr(db_mod, "read_engine", replica_eng)
    monkeypatch.setattr(db_mod, "admin_engine", admin_eng)
    monkeypatch.setattr(db_mod, "ReadSessionLocal", counted_replica_session)
    monkeypatch.setattr(db_mod, "AdminSessionLocal", counted_admin_session)

    real_settings = get_settings()
    monkeypatch.setattr(real_settings, "DATABASE_READ_URL", "postgresql://ro@replica/db")
    monkeypatch.setattr(real_settings, "DATABASE_ADMIN_URL", "postgresql://adm@primary/db")

    try:
        # Public reads -> replica
        res_boot = pub.get("/api/v1/bootstrap?fresh=1")
        assert res_boot.status_code == 200
        assert res_boot.headers.get("x-db-route") == "replica"
        assert replica_hits["count"] == 1

        res_cat = pub.get("/api/v1/catalog?fresh=1")
        assert res_cat.status_code == 200
        assert res_cat.headers.get("x-db-route") == "replica"
        assert replica_hits["count"] == 2

        # Customer OLTP read -> primary
        cust_login = login_public(pub, "0901234567", "password123")
        res_me = pub.get(
            "/api/v1/bookings/me",
            headers={"Authorization": f"Bearer {cust_login['access_token']}"},
        )
        assert res_me.status_code == 200
        assert res_me.headers.get("x-db-route") == "primary"

        # Admin login & admin bookings -> admin_role
        adm_login = login_admin(adm, "admin@disansong.vn", "Admin@123456")
        adm_h = {"Authorization": f"Bearer {adm_login['access_token']}"}
        assert admin_hits["count"] >= 1

        res_adm_b = adm.get("/api/v1/admin/bookings", headers=adm_h)
        assert res_adm_b.status_code == 200
        assert res_adm_b.headers.get("x-db-route") == "admin_role"

        # Admin OLAP analytics & audit logs -> replica
        res_ana = adm.get("/api/v1/admin/analytics/overview?fresh=1", headers=adm_h)
        assert res_ana.status_code == 200
        assert res_ana.headers.get("x-db-route") == "replica"
        assert replica_hits["count"] == 3

        res_audit = adm.get("/api/v1/admin/audit-logs", headers=adm_h)
        assert res_audit.status_code == 200
        assert res_audit.headers.get("x-db-route") == "replica"
        assert replica_hits["count"] == 4

        # /health reports topology without leaking URLs or secrets
        health = pub.get("/health").json()
        assert health["topology"]["read_replica_enabled"] is True
        assert health["topology"]["read_pool_isolated"] is True
        assert health["topology"]["admin_dedicated_role"] is True
        assert "postgresql://" not in json.dumps(health)
    finally:
        replica_eng.dispose()
        admin_eng.dispose()


def test_stage1_pagination_and_sync_housekeeping_toggle(test_env, monkeypatch):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    adm_login = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    adm_h = {"Authorization": f"Bearer {adm_login['access_token']}"}

    # Pagination on admin endpoints
    for path in (
        "/api/v1/admin/bookings",
        "/api/v1/admin/users",
        "/api/v1/admin/tours",
        "/api/v1/admin/providers",
        "/api/v1/admin/refunds",
        "/api/v1/admin/audit-logs",
    ):
        res_all = adm.get(path, headers=adm_h)
        assert res_all.status_code == 200, f"{path}: {res_all.text}"
        body_all = res_all.json()
        assert "total" in body_all

        res_p1 = adm.get(f"{path}?limit=1&offset=0", headers=adm_h)
        assert res_p1.status_code == 200
        body_p1 = res_p1.json()
        assert len(body_p1["data"]) <= 1
        assert body_p1["total"] >= len(body_p1["data"])

    # Create a stale unpaid expired booking (> 48h old)
    stale_code = "DSS-STALE9"
    old_ts = utc_now() - timedelta(hours=48)
    with SessionLocal() as db:
        customer = db.query(User).filter(User.phone == "0901234567").one()
        provider = db.query(Provider).filter(Provider.phone == "0987654321").one()
        tour = db.query(Tour).filter(Tour.provider_id == provider.id).first()
        slot = db.query(TourSession).filter(TourSession.tour_id == tour.id).first()
        db.add(
            Booking(
                code=stale_code,
                user_id=customer.id,
                session_id=slot.id,
                tour_id=tour.id,
                provider_id=provider.id,
                visitor_name="Stale Visitor",
                visitor_cccd="001099123456",
                visitor_phone="0901234567",
                status="expired",
                guest_count=1,
                total_price=100_000,
                discount_amount=0,
                idempotency_key="stale-idem-1",
                request_hash="stale-hash",
                hold_expires_at=old_ts,
                created_at=old_ts,
                updated_at=old_ts,
            )
        )
        db.commit()

    # With SYNC_HOUSEKEEPING_ON_READ=False (serverless mode), GET /admin/bookings does NOT mutate DB
    real_settings = get_settings()
    monkeypatch.setattr(real_settings, "SYNC_HOUSEKEEPING_ON_READ", False)
    r_no_clean = adm.get("/api/v1/admin/bookings", headers=adm_h)
    assert r_no_clean.status_code == 200
    assert r_no_clean.json()["auto_cleaned_count"] == 0
    assert any(b["code"] == stale_code for b in r_no_clean.json()["data"])

    # Re-enable SYNC_HOUSEKEEPING_ON_READ=True -> GET /admin/bookings cleans it
    monkeypatch.setattr(real_settings, "SYNC_HOUSEKEEPING_ON_READ", True)
    r_clean = adm.get("/api/v1/admin/bookings", headers=adm_h)
    assert r_clean.status_code == 200
    assert r_clean.json()["auto_cleaned_count"] >= 1
    assert not any(b["code"] == stale_code for b in r_clean.json()["data"])


def test_stage2_upstash_rest_backend_and_fail_open(monkeypatch):
    # 1. Mock Upstash REST HTTP transport
    kv: dict[str, str] = {}
    commands_seen: list[list] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("authorization") == "Bearer test-token"
        cmd = json.loads(request.content.decode("utf-8"))
        commands_seen.append(cmd)
        op = cmd[0]
        if op == "GET":
            return httpx.Response(200, json={"result": kv.get(cmd[1])})
        if op == "SETEX":
            kv[cmd[1]] = str(cmd[3])
            return httpx.Response(200, json={"result": "OK"})
        if op == "INCR":
            nxt = int(kv.get(cmd[1], "0")) + 1
            kv[cmd[1]] = str(nxt)
            return httpx.Response(200, json={"result": nxt})
        if op == "EXPIRE":
            return httpx.Response(200, json={"result": 1})
        if op == "DEL":
            kv.pop(cmd[1], None)
            return httpx.Response(200, json={"result": 1})
        return httpx.Response(400, json={"error": "unknown"})

    backend = _UpstashRestBackend("https://fake-upstash.example.com", "test-token")
    backend._client = httpx.Client(transport=httpx.MockTransport(handler))

    store = CacheStore()
    store._remote = backend
    store._initialized = True
    assert store.backend_name == "upstash"
    assert store.is_distributed is True

    calls = {"loader": 0}

    def loader():
        calls["loader"] += 1
        return {"items": [1, 2, 3], "run": calls["loader"]}

    v1 = store.get_or_load(PUBLIC_CATALOG_NS, "test_key", 60, loader)
    v2 = store.get_or_load(PUBLIC_CATALOG_NS, "test_key", 60, loader)
    assert v1 == {"items": [1, 2, 3], "run": 1}
    assert v2 == v1
    assert calls["loader"] == 1

    # Namespace invalidation bumps version atomically -> next call misses & reloads
    store.invalidate_namespace(PUBLIC_CATALOG_NS)
    v3 = store.get_or_load(PUBLIC_CATALOG_NS, "test_key", 60, loader)
    assert v3 == {"items": [1, 2, 3], "run": 2}
    assert calls["loader"] == 2
    assert any(c[0] == "SETEX" for c in commands_seen)
    assert any(c[0] == "INCR" for c in commands_seen)

    # 2. Fail-open when remote Redis/Upstash throws a network error
    def broken_handler(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("simulated network outage")

    backend._client = httpx.Client(transport=httpx.MockTransport(broken_handler))
    v4 = store.get_or_load(PUBLIC_CATALOG_NS, "fallback_key", 60, loader)
    assert v4 == {"items": [1, 2, 3], "run": 3}
    # Falls back to local memory cache without crashing
    v5 = store.get_or_load(PUBLIC_CATALOG_NS, "fallback_key", 60, loader)
    assert v5 == v4
    assert calls["loader"] == 3


def test_lazy_postgres_read_and_admin_pools_inherit_active_engine_url_with_password(monkeypatch):
    from types import SimpleNamespace
    from sqlalchemy.engine import make_url

    pg_url = make_url("postgresql+psycopg://postgres:secret_ci@localhost:5432/dss_test")
    fake_pg_engine = SimpleNamespace(
        dialect=SimpleNamespace(name="postgresql"),
        url=pg_url,
    )
    created_calls: list[tuple[str, str]] = []

    def _fake_create_db_engine(database_url: str | None = None, *, role_label: str = "oltp", **_kwargs):
        created_calls.append((role_label, str(database_url)))
        return SimpleNamespace(url=make_url(database_url or ""), role_label=role_label)

    monkeypatch.setattr(db_mod, "engine", fake_pg_engine)
    monkeypatch.setattr(db_mod, "read_engine", None)
    monkeypatch.setattr(db_mod, "admin_engine", None)
    monkeypatch.setattr(db_mod, "ReadSessionLocal", None)
    monkeypatch.setattr(db_mod, "AdminSessionLocal", None)
    monkeypatch.setattr(db_mod, "create_db_engine", _fake_create_db_engine)
    monkeypatch.setattr(db_mod, "_build_session_factory", lambda eng: ("factory", eng.role_label))

    real_settings = get_settings()
    monkeypatch.setattr(real_settings, "DATABASE_URL", "sqlite:///./.pytest_unused.db")
    monkeypatch.setattr(real_settings, "DATABASE_READ_URL", "")
    monkeypatch.setattr(real_settings, "DATABASE_ADMIN_URL", "")

    assert db_mod._ensure_read_session_factory() == ("factory", "read_pool")
    assert db_mod._ensure_admin_session_factory() == ("factory", "admin_pool")
    assert created_calls == [
        ("read_pool", "postgresql+psycopg://postgres:secret_ci@localhost:5432/dss_test"),
        ("admin_pool", "postgresql+psycopg://postgres:secret_ci@localhost:5432/dss_test"),
    ]
