"""Regression tests verifying all security/reliability audit remediations (H1-L6)."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient

from src.audit.models import AuditLog
from src.auth import deps as auth_deps
from src.auth import service as auth_svc
from src.auth.models import AuthSession, User
from src.common import cache as cache_mod
from src.common import rate_limit as rl_mod
from src.common.config import Settings, get_settings
from src.common.errors import AppError
from src.common.rate_limit import SlidingWindowRateLimiter
from src.common.time_utils import utc_now
from src.security.checkin_qr import _get_private_key, verify_checkin_token
from tests.conftest import login_admin, login_public

_PROD_SECRETS = dict(
    APP_ENV="production",
    PAYMENT_GATEWAY="momo",
    JWT_SECRET_KEY="A" * 40,
    ADMIN_JWT_SECRET_KEY="B" * 40,
    REFUND_PREVIEW_SECRET="C" * 40,
    MOCK_GATEWAY_SECRET="D" * 40,
)

# Minimal valid 1x1 PNG
_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00"
    b"\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_h2_unverified_prod_user_blocked_on_interactions_and_refresh(test_env, monkeypatch):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "customer",
            "name": "Unverified Prod",
            "phone": "0912345888",
            "password": "Password123!",
            "email": "unverified.h2@example.com",
        },
    )
    assert reg.status_code == 201
    tok = reg.json()["access_token"]
    refresh_tok = reg.json()["refresh_token"]
    uid = reg.json()["user"]["id"]

    with SessionLocal() as db:
        u = db.get(User, uid)
        u.email_verified = False
        db.commit()

    prod_settings = Settings(
        _env_file=None,
        **_PROD_SECRETS,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
    )
    monkeypatch.setattr(auth_deps, "get_settings", lambda: prod_settings)
    monkeypatch.setattr(auth_svc, "get_settings", lambda: prod_settings)

    inter = pub.post(
        "/api/v1/interactions",
        headers=_auth(tok),
        json={"provider_id": "a0000000-0000-4000-8000-000000000001", "action_type": "save"},
    )
    assert inter.status_code == 403
    assert inter.json()["code"] == "NOT_VERIFIED"

    ref = pub.post("/api/v1/auth/refresh", json={"refresh_token": refresh_tok})
    assert ref.status_code == 403
    assert ref.json()["code"] == "NOT_VERIFIED"


def test_m1_hardened_uploads_route_and_rate_limit(test_env, monkeypatch):
    pub = test_env["public"]
    adm = test_env["admin"]
    uploads_dir = Path(get_settings().UPLOADS_DIR)
    uploads_dir.mkdir(parents=True, exist_ok=True)
    img_path = uploads_dir / "safe_test.png"
    txt_path = uploads_dir / "evil.html"
    img_path.write_bytes(_TINY_PNG)
    txt_path.write_text("<script>alert(1)</script>", encoding="utf-8")

    try:
        ok_res = pub.get("/uploads/safe_test.png")
        assert ok_res.status_code == 200
        assert ok_res.headers["x-content-type-options"] == "nosniff"
        assert "default-src 'none'" in ok_res.headers["content-security-policy"]
        assert ok_res.headers["content-type"].startswith("image/png")

        # Disallowed extensions and path traversal return 404
        assert pub.get("/uploads/evil.html").status_code == 404
        assert pub.get("/uploads/..%2F..%2Fetc%2Fpasswd").status_code == 404

        # Admin /uploads enforces ADMIN_ALLOWED_CIDRS in strict environments
        restricted = Settings(
            _env_file=None,
            **_PROD_SECRETS,
            ADMIN_ALLOWED_CIDRS="198.51.100.0/24",
            CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
        )
        monkeypatch.setattr(auth_deps, "get_settings", lambda: restricted)
        assert adm.get("/uploads/safe_test.png").status_code == 403
    finally:
        img_path.unlink(missing_ok=True)
        txt_path.unlink(missing_ok=True)


def test_m1_upload_image_rate_limited(test_env):
    pub = test_env["public"]
    prov = login_public(pub, "0987654321", "provider123")
    headers = _auth(prov["access_token"])

    # Exhaust upload quota with invalid small payloads (rate limiter runs before body check)
    from src.common.rate_limit import reset_rate_limiter

    reset_rate_limiter()
    last_status = None
    for _ in range(31):
        res = pub.post(
            "/api/v1/uploads/images",
            headers=headers,
            files={"file": ("bad.txt", b"not-an-image", "text/plain")},
        )
        last_status = res.status_code
    assert last_status == 429


def test_m2_validation_error_strips_raw_input(test_env):
    pub = test_env["public"]
    secret_pw = "SuperSecretRawPassword!99"
    # Triggers FastAPI RequestValidationError (Pydantic schema failure on `role` / `email`)
    res = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "invalid_role_value",
            "name": "Test User",
            "phone": "0901234567",
            "password": secret_pw,
            "email": "not-an-email",
        },
    )
    assert res.status_code == 422
    raw = res.text
    assert secret_pw not in raw
    assert "not-an-email" not in raw
    assert "invalid_role_value" not in raw
    errs = res.json()["details"]["errors"]
    assert errs
    for err in errs:
        assert set(err.keys()) == {"loc", "msg", "type"}


def test_m3_admin_bulk_pii_lists_write_read_pii_audit_logs(test_env):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    headers = _auth(sa["access_token"])

    assert adm.get("/api/v1/admin/providers", headers=headers).status_code == 200
    assert adm.get("/api/v1/admin/refunds", headers=headers).status_code == 200

    with SessionLocal() as db:
        rows = (
            db.query(AuditLog)
            .filter(AuditLog.action == "READ_PII", AuditLog.is_pii_read.is_(True))
            .all()
        )
        entity_types = {r.entity_type for r in rows}
        assert "provider_list" in entity_types
        assert "refund_list" in entity_types


def test_m5_rate_limiter_fails_closed_when_distributed_backend_fails(monkeypatch):
    class _BrokenCache:
        is_distributed = True

        def rate_get(self, _k: str) -> int:
            raise RuntimeError("redis down")

        def rate_incr(self, _k: str, _w: int) -> int:
            raise RuntimeError("redis down")

        def rate_delete(self, _k: str) -> None:
            raise RuntimeError("redis down")

    rl = SlidingWindowRateLimiter()
    monkeypatch.setattr(rl_mod, "cache_store", _BrokenCache())
    monkeypatch.setattr(cache_mod, "cache_store", _BrokenCache())
    prod_rl = Settings(
        _env_file=None,
        **_PROD_SECRETS,
        RATE_LIMIT_FAIL_CLOSED=True,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
    )
    monkeypatch.setattr(rl_mod, "get_settings", lambda: prod_rl)

    with pytest.raises(AppError) as exc1:
        rl.check("k", limit=5, window_seconds=60, message="too many")
    assert exc1.value.status_code == 503

    with pytest.raises(AppError) as exc2:
        rl.hit("k", limit=5, window_seconds=60, message="too many")
    assert exc2.value.status_code == 503


def test_l1_refresh_token_replay_revokes_entire_session_family(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    old_refresh = cust["refresh_token"]
    uid = cust["user"]["id"]

    # Normal rotation issues a new active session
    rot = pub.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert rot.status_code == 200
    new_access = rot.json()["access_token"]
    assert pub.get("/api/v1/auth/me", headers=_auth(new_access)).status_code == 200

    # Replaying the rotated token triggers family revocation + audit log
    replay = pub.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert replay.status_code == 401
    assert pub.get("/api/v1/auth/me", headers=_auth(new_access)).status_code == 401

    with SessionLocal() as db:
        active = (
            db.query(AuthSession)
            .filter(AuthSession.user_id == uid, AuthSession.revoked_at.is_(None))
            .count()
        )
        assert active == 0
        assert (
            db.query(AuditLog)
            .filter(AuditLog.actor_id == uid, AuditLog.action == "REFRESH_TOKEN_REPLAY")
            .first()
            is not None
        )


def test_l2_admin_login_requires_verified_email_in_production(test_env, monkeypatch):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "admin@disansong.vn").first()
        assert u is not None
        u.email_verified = False
        db.commit()

    prod_settings = Settings(
        _env_file=None,
        **_PROD_SECRETS,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM,
    )
    monkeypatch.setattr(auth_svc, "get_settings", lambda: prod_settings)
    res = adm.post(
        "/api/v1/admin/login",
        json={"email": "admin@disansong.vn", "password": "Admin@123456"},
    )
    assert res.status_code == 403
    assert res.json()["code"] == "NOT_VERIFIED"


def test_l3_checkin_qr_rejects_missing_kid():
    now = utc_now()
    token_without_kid = jwt.encode(
        {
            "sub": "bk-1",
            "code": "DSS-1",
            "sid": "slot-1",
            "jti": "jti-1",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(hours=1)).timestamp()),
        },
        _get_private_key(),
        algorithm="ES256",
    )
    with pytest.raises(AppError) as exc:
        verify_checkin_token(token_without_kid)
    assert exc.value.status_code == 400


def test_l4_strict_env_hides_docs_topology_and_db_headers(monkeypatch):
    pem = get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM
    prod_settings = Settings(
        _env_file=None,
        **_PROD_SECRETS,
        PUBLIC_WEB_URL="https://app.disansong.vn",
        ADMIN_WEB_URL="https://admin.disansong.vn",
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        SERVERLESS=True,
        JOBS_SECRET="J" * 40,
    )
    monkeypatch.setattr("src.common.config.get_settings", lambda: prod_settings)
    monkeypatch.setattr("src.main_api.get_settings", lambda: prod_settings)
    monkeypatch.setattr("src.main_admin.get_settings", lambda: prod_settings)
    monkeypatch.setattr("src.common.telemetry.get_settings", lambda: prod_settings)

    from src.main_admin import create_admin_app
    from src.main_api import create_public_app

    pub_client = TestClient(create_public_app())
    adm_client = TestClient(create_admin_app())

    for client, svc in ((pub_client, "public-api"), (adm_client, "admin-api")):
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json() == {"status": "ok", "service": svc}
        assert "x-db-queries" not in h.headers
        assert "x-db-route" not in h.headers

    assert "docs" not in pub_client.get("/").json()


def test_l5_strict_env_rejects_wildcard_and_insecure_cors_origins():
    pem = get_settings().CHECKIN_SIGNING_PRIVATE_KEY_PEM
    with pytest.raises(ValueError, match="Unsafe CORS origins"):
        Settings(
            _env_file=None,
            **_PROD_SECRETS,
            PUBLIC_WEB_URL="*",
            CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        )
    with pytest.raises(ValueError, match="Unsafe CORS origins"):
        Settings(
            _env_file=None,
            **_PROD_SECRETS,
            PUBLIC_WEB_URL="http://app.disansong.vn",
            CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
        )
    ok = Settings(
        _env_file=None,
        **_PROD_SECRETS,
        PUBLIC_WEB_URL="https://app.disansong.vn",
        ADMIN_WEB_URL="https://admin.disansong.vn",
        CHECKIN_SIGNING_PRIVATE_KEY_PEM=pem,
    )
    assert ok.PUBLIC_WEB_URL == "https://app.disansong.vn"


def test_l6_booking_list_caps_limit_at_200(test_env):
    pub = test_env["public"]
    cust = login_public(pub, "0901234567", "password123")
    headers = _auth(cust["access_token"])

    assert pub.get("/api/v1/bookings/me", headers=headers).status_code == 200
    assert pub.get("/api/v1/bookings/me?limit=201", headers=headers).status_code == 422

    prov = login_public(pub, "0987654321", "provider123")
    p_headers = _auth(prov["access_token"])
    assert pub.get("/api/v1/provider/bookings", headers=p_headers).status_code == 200
    assert pub.get("/api/v1/provider/bookings?limit=201", headers=p_headers).status_code == 422
