"""Regression tests for P1 Hardening, Caching, Rate Limiting, Crypto, MFA, Indexes & Logging."""

from __future__ import annotations

import logging
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import ProgrammingError
from starlette.requests import Request

from src.ai import vector_store
from src.audit.models import AuditLog
from src.audit.service import verify_audit_chain
from src.auth import deps as auth_deps
from src.auth.models import Role, User, UserRole
from src.auth.service import OTP_MAX_ATTEMPTS, assign_role, issue_otp
from src.booking.models import Booking
from src.common.config import Settings, get_settings
from src.common.db import PERF_INDEX_DDL, _PII_COLUMN_SPECS, ensure_performance_indexes
from src.common.errors import AppError
from src.common.models import get_config_value, set_config_value
from src.common.rate_limit import reset_rate_limiter
from src.common.time_utils import utc_now
from src.main_api import create_public_app
from src.scheduler.jobs import sweep_expired_holds
from src.security.crypto import ENC_PREFIX, decrypt_pii, encrypt_pii
from src.security.passwords import hash_password, verify_password
from src.security.totp import compute_totp
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_admin, login_public


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_public_tour_and_provider_caching_and_invalidation(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    tour_id = "b0000000-0000-4000-8000-000000000001"
    prov_id = "a0000000-0000-4000-8000-000000000001"

    # Tour detail: MISS -> HIT -> MISS after booking -> 404 after provider lock
    r1 = pub.get(f"/api/v1/tours/{tour_id}")
    assert r1.status_code == 200 and r1.headers.get("x-cache") == "MISS"
    r2 = pub.get(f"/api/v1/tours/{tour_id}")
    assert r2.status_code == 200 and r2.headers.get("x-cache") == "HIT"
    assert "s-maxage=10" in (r2.headers.get("cache-control") or "")

    # Provider detail: MISS -> HIT
    p1 = pub.get(f"/api/v1/providers/{prov_id}")
    assert p1.status_code == 200 and p1.headers.get("x-cache") == "MISS"
    p2 = pub.get(f"/api/v1/providers/{prov_id}")
    assert p2.status_code == 200 and p2.headers.get("x-cache") == "HIT"

    # Booking invalidates PUBLIC_SLOTS_NS (tour detail) while keeping provider detail HIT
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]
    bk = pub.post(
        "/api/v1/bookings",
        headers={**_auth(cust_tok), "Idempotency-Key": "p1-cache-bk"},
        json={
            "tour_id": tour_id,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert bk.status_code == 201
    assert pub.get(f"/api/v1/tours/{tour_id}").headers.get("x-cache") == "MISS"
    assert pub.get(f"/api/v1/providers/{prov_id}").headers.get("x-cache") == "HIT"

    # Locking provider cascades invalidation to BOTH PUBLIC_CATALOG_NS and PUBLIC_SLOTS_NS
    sa_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    lock = adm.post(
        "/api/v1/admin/users/user-provider-1/action",
        headers=_auth(sa_tok),
        json={"action": "lock", "reason": "p1 cache test"},
    )
    assert lock.status_code == 200
    assert pub.get(f"/api/v1/tours/{tour_id}").status_code == 404
    assert pub.get(f"/api/v1/providers/{prov_id}").status_code == 404

    # Oversized IDs rejected with 404 before cache lookup
    assert pub.get(f"/api/v1/tours/{'x' * 70}").status_code == 404
    assert pub.get(f"/api/v1/providers/{'x' * 70}").status_code == 404


def test_p1_rate_limits_search_bookings_refresh_jobs_and_login_spray(test_env, monkeypatch, caplog):
    pub = test_env["public"]
    caplog.set_level(logging.WARNING, logger="disansong.security")

    # 1. Public ?q= search rate limit (30 / 60s)
    reset_rate_limiter()
    for i in range(30):
        assert pub.get(f"/api/v1/tours?q=gom{i}").status_code == 200
    r31 = pub.get("/api/v1/tours?q=gom99")
    assert r31.status_code == 429
    assert any("RATE_LIMITED" in rec.message for rec in caplog.records)

    # 2. POST /api/v1/bookings per-user rate limit (15 / 60s)
    reset_rate_limiter()
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]
    statuses = []
    for i in range(16):
        r = pub.post(
            "/api/v1/bookings",
            headers={**_auth(cust_tok), "Idempotency-Key": f"rl-bk-{i}"},
            json={
                "tour_id": "b0000000-0000-4000-8000-000000000001",
                "slot_id": "slot-3",
                "guests": 1,
                "visitor_name": "Nguyễn Minh Anh",
                "visitor_cccd": "001201012345",
                "visitor_phone": "0901234567",
            },
        )
        statuses.append(r.status_code)
    assert statuses[-1] == 429

    # 3. POST /api/v1/auth/refresh rate limit (30 / 60s)
    reset_rate_limiter()
    for _ in range(30):
        assert pub.post("/api/v1/auth/refresh", json={"refresh_token": "x" * 20}).status_code == 401
    assert pub.post("/api/v1/auth/refresh", json={"refresh_token": "x" * 20}).status_code == 429

    # 4. POST /internal/run-jobs invalid secret lockout + logging
    reset_rate_limiter()
    monkeypatch.setattr(get_settings(), "JOBS_SECRET", "S" * 40)
    for _ in range(5):
        rj = pub.post("/internal/run-jobs", headers={"X-Jobs-Secret": "wrong"})
        assert rj.status_code == 401
    assert pub.post("/internal/run-jobs", headers={"X-Jobs-Secret": "wrong"}).status_code == 429
    assert any("JOBS_SECRET_INVALID" in rec.message for rec in caplog.records)

    # 5. Per-IP login spray limit (25 fails across distinct emails -> 429)
    reset_rate_limiter()
    for i in range(25):
        rl = pub.post(
            "/api/v1/auth/login",
            json={"identifier": f"spray{i}@example.vn", "password": "wrong-password"},
        )
        assert rl.status_code == 401
    rl_26 = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "spray99@example.vn", "password": "wrong-password"},
    )
    assert rl_26.status_code == 429


def test_p1_cache_key_validation_pagination_slot_window_and_batch_sweeper(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Rankings week_start regex validation
    assert pub.get("/api/v1/rankings?week_start=not-a-date").status_code == 422
    assert pub.get("/api/v1/rankings?week_start=2026-12-21").status_code == 200

    # Reviews pagination
    rv = pub.get("/api/v1/reviews?limit=1&offset=0")
    assert rv.status_code == 200
    assert len(rv.json()["reviews"]) <= 1

    # Bootstrap excludes historical TourSession older than 7 days while keeping slot-hist (-5d)
    now = utc_now()
    with SessionLocal() as db:
        db.add(
            TourSession(
                id="slot-ancient-30d",
                tour_id="b0000000-0000-4000-8000-000000000001",
                date="2024-01-01",
                start_time="09:00",
                start_at=now - timedelta(days=30),
                end_at=now - timedelta(days=30) + timedelta(hours=2),
                capacity=10,
                booked_count=0,
                status="done",
                is_locked=False,
            )
        )
        db.commit()

    boot = pub.get("/api/v1/bootstrap?fresh=1").json()
    slot_ids = {s["id"] for s in boot["slots"]}
    assert "slot-hist" in slot_ids
    assert "slot-ancient-30d" not in slot_ids

    # Admin list endpoints enforce default limit=50
    sa_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    for i in range(55):
        with SessionLocal() as db:
            db.add(
                User(
                    email=f"pageuser{i}@example.vn",
                    phone=f"098800{i:04d}",
                    password_hash="x",
                    full_name=f"Page User {i}",
                    status="active",
                )
            )
            db.commit()
    users_res = adm.get("/api/v1/admin/users", headers=_auth(sa_tok)).json()
    assert len(users_res["data"]) == 50
    assert users_res["total"] >= 55

    # sweep_expired_holds respects batch_size
    with SessionLocal() as db:
        for i in range(4):
            db.add(
                Booking(
                    code=f"DSS-SWP{i:03d}",
                    user_id="user-visitor-1",
                    session_id="slot-3",
                    tour_id="b0000000-0000-4000-8000-000000000001",
                    provider_id="a0000000-0000-4000-8000-000000000001",
                    visitor_name="Sweeper Test",
                    visitor_cccd="001201012345",
                    visitor_phone="0901234567",
                    status="pending",
                    guest_count=1,
                    total_price=100000,
                    discount_amount=0,
                    idempotency_key=f"swp-idem-{i}",
                    request_hash=f"swp-hash-{i}",
                    hold_expires_at=now - timedelta(minutes=30 + i),
                )
            )
        db.commit()
        assert sweep_expired_holds(db, batch_size=2) == 2
        db.commit()
        assert sweep_expired_holds(db, batch_size=2) == 2
        db.commit()


def test_p1_indexes_config_cache_and_vector_hygiene(test_env):
    eng = test_env["engine"]
    SessionLocal = test_env["SessionLocal"]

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
    missing = [n for n in expected_names if n not in existing]
    assert not missing, f"Missing composite indexes: {missing}"

    # get_config_value caches across calls (0 SQL on 2nd call) and invalidates on commit
    with SessionLocal() as db:
        assert get_config_value(db, "booking_hold_minutes") == 15
        sql_count = {"n": 0}

        def _count(*_args):
            sql_count["n"] += 1

        event.listen(eng, "before_cursor_execute", _count)
        try:
            assert get_config_value(db, "booking_hold_minutes") == 15
        finally:
            event.remove(eng, "before_cursor_execute", _count)
        assert sql_count["n"] == 0

        set_config_value(db, "booking_hold_minutes", 20)
        assert get_config_value(db, "booking_hold_minutes") == 20
        db.commit()

    with SessionLocal() as db:
        assert get_config_value(db, "booking_hold_minutes") == 20

    # vector_store rejects non-finite vector components
    with pytest.raises(ValueError, match="Non-finite"):
        vector_store._vector_literal([0.1, float("nan"), 0.3])
    with pytest.raises(ValueError, match="Non-finite"):
        vector_store._vector_literal([0.1, float("inf"), 0.3])


def test_p1_pii_encrypted_at_rest_and_audit_masked_on_delete(test_env):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Roundtrip + legacy plaintext read compatibility
    ct = encrypt_pii("001201012345")
    assert ct is not None and ct.startswith(ENC_PREFIX) and "001201012345" not in ct
    assert decrypt_pii(ct) == "001201012345"
    assert decrypt_pii("001201012345") == "001201012345"

    # ORM stores ciphertext on disk, returns plaintext on read
    with SessionLocal() as db:
        u = db.get(User, "user-visitor-1")
        u.cccd = "001201099988"
        u.mfa_secret = "JBSWY3DPEHPK3PXP"
        p = db.get(Provider, "a0000000-0000-4000-8000-000000000001")
        p.bank_account = "1900123456789"
        bk = db.get(Booking, "bk-101")
        bk.visitor_cccd = "001201077766"
        db.commit()

    with SessionLocal() as db:
        raw_cccd = db.execute(text("SELECT cccd FROM users WHERE id = 'user-visitor-1'")).scalar()
        raw_mfa = db.execute(text("SELECT mfa_secret FROM users WHERE id = 'user-visitor-1'")).scalar()
        raw_bank = db.execute(
            text("SELECT bank_account FROM providers WHERE id = 'a0000000-0000-4000-8000-000000000001'")
        ).scalar()
        raw_bk_cccd = db.execute(
            text("SELECT visitor_cccd FROM bookings WHERE id = 'bk-101'")
        ).scalar()
        assert raw_cccd.startswith(ENC_PREFIX) and "001201099988" not in raw_cccd
        assert raw_mfa.startswith(ENC_PREFIX) and "JBSWY3DPEHPK3PXP" not in raw_mfa
        assert raw_bank.startswith(ENC_PREFIX) and "1900123456789" not in raw_bank
        assert raw_bk_cccd.startswith(ENC_PREFIX) and "001201077766" not in raw_bk_cccd

        assert db.get(User, "user-visitor-1").cccd == "001201099988"
        assert db.get(User, "user-visitor-1").mfa_secret == "JBSWY3DPEHPK3PXP"
        assert db.get(Provider, "a0000000-0000-4000-8000-000000000001").bank_account == "1900123456789"
        assert db.get(Booking, "bk-101").visitor_cccd == "001201077766"

    # Deleting user stores MASKED email/phone in audit_logs (not plaintext)
    sa_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    del_res = adm.post(
        "/api/v1/admin/users/user-visitor-1/action",
        headers=_auth(sa_tok),
        json={"action": "delete", "reason": "GDPR erasure test"},
    )
    assert del_res.status_code == 200
    with SessionLocal() as db:
        log = (
            db.query(AuditLog)
            .filter(
                AuditLog.entity_type == "user",
                AuditLog.entity_id == "user-visitor-1",
                AuditLog.action == "DELETE",
            )
            .order_by(AuditLog.id.desc())
            .first()
        )
        assert log is not None
        assert "minhanh@example.vn" not in str(log.old_value)
        assert "0901234567" not in str(log.old_value)
        assert "***" in str(log.old_value.get("email", ""))


def test_p1_bcrypt_over_72_bytes_supported(test_env):
    pub = test_env["public"]
    long_pw = "P" * 100 + "!"
    wrong_long_pw = "P" * 100 + "?"

    h = hash_password(long_pw)
    assert h.startswith("bsha256$")
    assert verify_password(long_pw, h) is True
    assert verify_password(wrong_long_pw, h) is False
    # Legacy non-prehashed bcrypt hash must not crash on >72-byte input
    short_h = hash_password("shortpass")
    assert verify_password(long_pw, short_h) is False

    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "customer",
            "name": "Long Password User",
            "phone": "0912345666",
            "password": long_pw,
            "email": "longpw@example.vn",
        },
    )
    assert reg.status_code == 201
    assert pub.post("/api/v1/auth/login", json={"identifier": "0912345666", "password": long_pw}).status_code == 200
    assert pub.post("/api/v1/auth/login", json={"identifier": "0912345666", "password": wrong_long_pw}).status_code == 401


def test_p1_admin_totp_mfa_and_promoted_admin_refresh_blocked(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])

    # Setup & enable MFA
    setup = adm.post("/api/v1/admin/mfa/setup", headers=h_sa)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauth_uri"].startswith("otpauth://totp/")

    bad_en = adm.post("/api/v1/admin/mfa/verify-enable", headers=h_sa, json={"code": "000000"})
    assert bad_en.status_code in (400,) or bad_en.status_code == 200
    # Use a definitely-wrong code different from current TOTP
    cur_code = compute_totp(secret)
    wrong_code = "000000" if cur_code != "000000" else "999999"
    if bad_en.status_code != 200:
        assert adm.post("/api/v1/admin/mfa/verify-enable", headers=h_sa, json={"code": wrong_code}).status_code == 400
        en = adm.post("/api/v1/admin/mfa/verify-enable", headers=h_sa, json={"code": cur_code})
        assert en.status_code == 200
        assert en.json()["mfa_enabled"] is True

    # Login without MFA code -> 401 MFA_REQUIRED
    no_mfa = adm.post("/api/v1/admin/login", json={"email": "admin@disansong.vn", "password": "Admin@123456"})
    assert no_mfa.status_code == 401 and no_mfa.json()["code"] == "MFA_REQUIRED"

    # Login with wrong MFA code -> 401 MFA_INVALID
    bad_mfa = adm.post(
        "/api/v1/admin/login",
        json={"email": "admin@disansong.vn", "password": "Admin@123456", "mfa_code": wrong_code},
    )
    assert bad_mfa.status_code == 401 and bad_mfa.json()["code"] == "MFA_INVALID"

    # Login with valid MFA code -> 200
    ok_mfa = adm.post(
        "/api/v1/admin/login",
        json={"email": "admin@disansong.vn", "password": "Admin@123456", "mfa_code": compute_totp(secret)},
    )
    assert ok_mfa.status_code == 200 and ok_mfa.json()["mfa_enabled"] is True

    # Disable MFA
    dis = adm.post(
        "/api/v1/admin/mfa/disable",
        headers=_auth(ok_mfa.json()["access_token"]),
        json={"password": "Admin@123456", "code": compute_totp(secret)},
    )
    assert dis.status_code == 200 and dis.json()["mfa_enabled"] is False

    # Promoted user cannot refresh old public user session
    cust = login_public(pub, "0901234567", "password123")
    with SessionLocal() as db:
        assign_role(db, cust["user"]["id"], "super_admin")
        db.commit()
    ref = pub.post("/api/v1/auth/refresh", json={"refresh_token": cust["refresh_token"]})
    assert ref.status_code == 403 and ref.json()["details"]["reason"] == "admin_account"


def test_p1_correlation_id_audit_logs_and_security_events(test_env, monkeypatch, caplog):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    caplog.set_level(logging.WARNING, logger="disansong.security")

    # Incoming X-Request-ID is echoed and stored in AuditLog.correlation_id
    custom_rid = "req-trace-abc12345"
    sa = adm.post(
        "/api/v1/admin/login",
        headers={"X-Request-ID": custom_rid},
        json={"email": "admin@disansong.vn", "password": "Admin@123456"},
    )
    assert sa.status_code == 200
    assert sa.headers.get("x-request-id") == custom_rid
    h_sa = _auth(sa.json()["access_token"])

    # Auto-generated X-Request-ID on normal requests
    h_res = pub.get("/health")
    assert h_res.headers.get("x-request-id")

    # Export CSV & run jobs write audit logs
    assert adm.get("/api/v1/admin/analytics/export.csv", headers=h_sa).status_code == 200
    assert adm.post("/api/v1/admin/jobs/run", headers=h_sa).status_code == 200

    audit_list = adm.get("/api/v1/admin/audit-logs?limit=20", headers=h_sa).json()["data"]
    assert any(row["action"] == "ADMIN_LOGIN" and row["correlation_id"] == custom_rid for row in audit_list)
    assert any(row["action"] == "ADMIN_EXPORT_CSV" for row in audit_list)
    assert any(row["action"] == "ADMIN_RUN_JOBS" for row in audit_list)
    assert all("user_agent" in row and "correlation_id" in row for row in audit_list)

    with SessionLocal() as db:
        assert verify_audit_chain(db)["ok"] is True

    # OTP failure logs warning
    with SessionLocal() as db:
        u = db.get(User, "user-visitor-1")
        code = issue_otp(db, u, "email")
        db.commit()
    wrong = "000000" if code != "000000" else "111111"
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]
    pub.post("/api/v1/auth/verify-otp", headers=_auth(cust_tok), json={"user_id": "user-visitor-1", "otp": wrong})
    assert any("OTP_FAILED" in rec.message for rec in caplog.records)

    # Admin IP denial logs warning
    staging = Settings(
        _env_file=None,
        APP_ENV="staging",
        PAYMENT_GATEWAY="momo",
        JWT_SECRET_KEY="A" * 40,
        ADMIN_JWT_SECRET_KEY="B" * 40,
        REFUND_PREVIEW_SECRET="C" * 40,
        MOCK_GATEWAY_SECRET="D" * 40,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
    )
    monkeypatch.setattr(auth_deps, "get_settings", lambda: staging)
    req = Request({"type": "http", "method": "GET", "path": "/api/v1/admin/me", "headers": [], "client": ("8.8.8.8", 1234)})
    with pytest.raises(AppError) as exc:
        auth_deps.check_admin_source_ip(req)
    assert exc.value.status_code == 403
    assert any("ADMIN_IP_DENIED" in rec.message for rec in caplog.records)

    # Verify Stress-Test Task.md exists with ST-01 through ST-12
    task_md = Path(__file__).resolve().parents[3] / "Task.md"
    assert task_md.exists()
    content = task_md.read_text(encoding="utf-8")
    for i in range(1, 13):
        assert f"ST-{i:02d}" in content


def test_ensure_performance_indexes_handles_insufficient_privilege_only(caplog):
    from contextlib import contextmanager
    from types import SimpleNamespace

    class _FakeOrig(Exception):
        def __init__(self, msg: str, sqlstate: str):
            super().__init__(msg)
            self.sqlstate = sqlstate

    class _FakeResult:
        def fetchall(self):
            return []

    class _FakeConn:
        def __init__(self, exc: Exception | None = None):
            self._exc = exc

        def execute(self, _stmt):
            if self._exc is not None:
                raise self._exc
            return _FakeResult()

    class _FakePgEngine:
        dialect = SimpleNamespace(name="postgresql")

        def __init__(self, begin_exc: Exception):
            self._begin_exc = begin_exc

        @contextmanager
        def connect(self):
            yield _FakeConn()

        @contextmanager
        def begin(self):
            yield _FakeConn(self._begin_exc)

    priv_err = ProgrammingError(
        "CREATE INDEX IF NOT EXISTS ix_outbox_events_pending ON outbox_events (published_at, retry_count, created_at)",
        {},
        _FakeOrig("must be owner of table outbox_events", "42501"),
    )
    with caplog.at_level(logging.WARNING, logger="disansong.db"):
        ensure_performance_indexes(_FakePgEngine(priv_err))
    assert any(
        "migrate_pii_and_perf_indexes.sql" in rec.message
        and "ix_outbox_events_pending" in rec.message
        for rec in caplog.records
    )

    syntax_err = ProgrammingError(
        "CREATE INDEX ...",
        {},
        _FakeOrig("syntax error at or near 'INDEX'", "42601"),
    )
    with pytest.raises(ProgrammingError):
        ensure_performance_indexes(_FakePgEngine(syntax_err))


def test_owner_migration_script_covers_pii_and_perf_indexes():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "migrate_pii_and_perf_indexes.sql"
    assert script_path.exists()
    sql = script_path.read_text(encoding="utf-8")

    for ddl in PERF_INDEX_DDL:
        idx_name = ddl.split("IF NOT EXISTS ", 1)[1].split(" ON ", 1)[0].strip()
        assert idx_name in sql, f"Missing index {idx_name} in {script_path.name}"

    for tbl, col in _PII_COLUMN_SPECS:
        expected = f"ALTER TABLE public.{tbl} ALTER COLUMN {col} TYPE VARCHAR(255);"
        assert expected in sql, f"Missing PII widening statement for {tbl}.{col}"

    assert "ix_tour_embeddings_vec_hnsw" in sql
