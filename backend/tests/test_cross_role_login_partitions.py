"""Regression & security tests for cross-role login partition enforcement and uniform generic errors."""

import logging

from src.audit.models import AuditLog
from src.auth.models import AuthSession, User
from src.common.rate_limit import reset_rate_limiter
from tests.conftest import login_admin

EXPECTED_GENERIC_401 = {
    "code": "UNAUTHORIZED",
    "message": "Tên tài khoản hoặc mật khẩu không hợp lệ",
    "details": {},
}


def test_3x3_cross_role_login_partition_matrix(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    def _session_count() -> int:
        with SessionLocal() as db:
            return db.query(AuthSession).count()

    # 1. Customer succeeds ONLY on customer partition (explicit and default)
    r_cust_ok = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0901234567", "password": "password123", "role": "customer"},
    )
    assert r_cust_ok.status_code == 200, r_cust_ok.text
    assert r_cust_ok.json()["redirect_to"] == "/journey"
    assert r_cust_ok.json()["user"]["roles"] == ["customer"]

    r_cust_default = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "minhanh@example.vn", "password": "password123"},
    )
    assert r_cust_default.status_code == 200, r_cust_default.text
    assert r_cust_default.json()["redirect_to"] == "/journey"

    # Customer rejected on Provider partition (by phone and by email) & Admin portal
    before = _session_count()
    for ident in ("0901234567", "minhanh@example.vn"):
        r_cust_on_prov = pub.post(
            "/api/v1/auth/login",
            json={"identifier": ident, "password": "password123", "role": "provider"},
        )
        assert r_cust_on_prov.status_code == 401
        assert r_cust_on_prov.json() == EXPECTED_GENERIC_401

    r_cust_on_adm = adm.post(
        "/api/v1/admin/login",
        json={"email": "minhanh@example.vn", "password": "password123"},
    )
    assert r_cust_on_adm.status_code == 401
    assert r_cust_on_adm.json() == EXPECTED_GENERIC_401
    assert _session_count() == before

    # 2. Provider succeeds ONLY on provider partition (by phone and by email)
    for ident in ("0987654321", "xuonggomhung@example.vn"):
        r_prov_ok = pub.post(
            "/api/v1/auth/login",
            json={"identifier": ident, "password": "provider123", "role": "provider"},
        )
        assert r_prov_ok.status_code == 200, r_prov_ok.text
        assert r_prov_ok.json()["redirect_to"] == "/provider"
        assert r_prov_ok.json()["user"]["roles"] == ["provider"]

    # Provider rejected on Customer partition (explicit and default) & Admin portal
    before = _session_count()
    for payload in (
        {"identifier": "0987654321", "password": "provider123", "role": "customer"},
        {"identifier": "xuonggomhung@example.vn", "password": "provider123", "role": "customer"},
        {"identifier": "0987654321", "password": "provider123"},
    ):
        r_prov_on_cust = pub.post("/api/v1/auth/login", json=payload)
        assert r_prov_on_cust.status_code == 401
        assert r_prov_on_cust.json() == EXPECTED_GENERIC_401

    r_prov_on_adm = adm.post(
        "/api/v1/admin/login",
        json={"email": "xuonggomhung@example.vn", "password": "provider123"},
    )
    assert r_prov_on_adm.status_code == 401
    assert r_prov_on_adm.json() == EXPECTED_GENERIC_401
    assert _session_count() == before

    # 3. Super Admin succeeds ONLY on Admin portal; rejected on BOTH Customer & Provider partitions
    before = _session_count()
    for partition in ("customer", "provider"):
        r_adm_on_pub = pub.post(
            "/api/v1/auth/login",
            json={
                "identifier": "admin@disansong.vn",
                "password": "Admin@123456",
                "role": partition,
            },
        )
        assert r_adm_on_pub.status_code == 401
        assert r_adm_on_pub.json() == EXPECTED_GENERIC_401
    assert _session_count() == before

    r_adm_ok = adm.post(
        "/api/v1/admin/login",
        json={"email": "admin@disansong.vn", "password": "Admin@123456"},
    )
    assert r_adm_ok.status_code == 200, r_adm_ok.text
    assert r_adm_ok.json()["user"]["roles"] == ["super_admin"]


def test_wrong_credentials_and_wrong_partition_responses_are_identical(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    reset_rate_limiter()

    pub_unknown = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0999888777", "password": "password123", "role": "customer"},
    )
    pub_wrong_pw = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0901234567", "password": "wrong-password", "role": "customer"},
    )
    pub_wrong_role_prov = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0987654321", "password": "provider123", "role": "customer"},
    )
    pub_wrong_role_adm = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@disansong.vn", "password": "Admin@123456", "role": "provider"},
    )

    for res in (pub_unknown, pub_wrong_pw, pub_wrong_role_prov, pub_wrong_role_adm):
        assert res.status_code == 401
        assert res.json() == EXPECTED_GENERIC_401

    adm_unknown = adm.post(
        "/api/v1/admin/login",
        json={"email": "nobody@disansong.vn", "password": "Admin@123456"},
    )
    adm_wrong_pw = adm.post(
        "/api/v1/admin/login",
        json={"email": "admin@disansong.vn", "password": "wrong-password"},
    )
    adm_wrong_role = adm.post(
        "/api/v1/admin/login",
        json={"email": "minhanh@example.vn", "password": "password123"},
    )

    for res in (adm_unknown, adm_wrong_pw, adm_wrong_role):
        assert res.status_code == 401
        assert res.json() == EXPECTED_GENERIC_401


def test_cross_partition_never_leaks_locked_unverified_or_mfa_state(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    reset_rate_limiter()

    with SessionLocal() as db:
        prov_user = db.query(User).filter(User.phone == "0987654321").first()
        prov_user.status = "locked"
        prov_user.email_verified = False

        cust_user = db.query(User).filter(User.phone == "0901234567").first()
        cust_user.status = "locked"
        cust_user.email_verified = False

        adm_user = db.query(User).filter(User.email == "admin@disansong.vn").first()
        adm_user.mfa_enabled = True
        adm_user.mfa_secret = "JBSWY3DPEHPK3PXP"
        db.commit()

    # Locked/unverified provider on customer or admin partition -> 401 generic (never 403)
    r1 = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0987654321", "password": "provider123", "role": "customer"},
    )
    assert r1.status_code == 401 and r1.json() == EXPECTED_GENERIC_401

    r2 = adm.post(
        "/api/v1/admin/login",
        json={"email": "xuonggomhung@example.vn", "password": "provider123"},
    )
    assert r2.status_code == 401 and r2.json() == EXPECTED_GENERIC_401

    # Locked/unverified customer on provider or admin partition -> 401 generic (never 403)
    r3 = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0901234567", "password": "password123", "role": "provider"},
    )
    assert r3.status_code == 401 and r3.json() == EXPECTED_GENERIC_401

    r4 = adm.post(
        "/api/v1/admin/login",
        json={"email": "minhanh@example.vn", "password": "password123"},
    )
    assert r4.status_code == 401 and r4.json() == EXPECTED_GENERIC_401

    # MFA-enabled admin on customer/provider partition -> 401 generic (never MFA_REQUIRED)
    for partition in ("customer", "provider"):
        r5 = pub.post(
            "/api/v1/auth/login",
            json={
                "identifier": "admin@disansong.vn",
                "password": "Admin@123456",
                "role": partition,
            },
        )
        assert r5.status_code == 401 and r5.json() == EXPECTED_GENERIC_401


def test_cross_partition_attempts_count_toward_rate_limit_and_audit_logs(test_env, caplog):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]
    caplog.set_level(logging.WARNING, logger="disansong.security")

    # 8 wrong-partition public logins -> 401, 9th -> 429
    reset_rate_limiter()
    for _ in range(8):
        r = pub.post(
            "/api/v1/auth/login",
            json={"identifier": "0987654321", "password": "provider123", "role": "customer"},
        )
        assert r.status_code == 401
        assert r.json() == EXPECTED_GENERIC_401
    r9 = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "0987654321", "password": "provider123", "role": "customer"},
    )
    assert r9.status_code == 429
    assert any("reason=role_mismatch" in rec.message for rec in caplog.records)

    # 5 wrong-partition admin logins -> 401, 6th -> 429 + ADMIN_LOGIN_FAILED audit entry
    reset_rate_limiter()
    for _ in range(5):
        ra = adm.post(
            "/api/v1/admin/login",
            json={"email": "minhanh@example.vn", "password": "password123"},
        )
        assert ra.status_code == 401
        assert ra.json() == EXPECTED_GENERIC_401
    ra6 = adm.post(
        "/api/v1/admin/login",
        json={"email": "minhanh@example.vn", "password": "password123"},
    )
    assert ra6.status_code == 429

    with SessionLocal() as db:
        failed_logs = (
            db.query(AuditLog)
            .filter(AuditLog.action == "ADMIN_LOGIN_FAILED")
            .order_by(AuditLog.id.desc())
            .limit(5)
            .all()
        )
        assert len(failed_logs) == 5
        assert all(log.metadata_json == {"reason": "not_admin_role"} for log in failed_logs)

    reset_rate_limiter()
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    chain = adm.post(
        "/api/v1/admin/audit-logs/verify-chain",
        headers={"Authorization": f"Bearer {sa['access_token']}"},
    )
    assert chain.status_code == 200 and chain.json()["ok"] is True


def test_invalid_role_value_rejected_with_422(test_env):
    pub = test_env["public"]
    for invalid_role in ("super_admin", "admin", "unknown"):
        res = pub.post(
            "/api/v1/auth/login",
            json={
                "identifier": "admin@disansong.vn",
                "password": "Admin@123456",
                "role": invalid_role,
            },
        )
        assert res.status_code == 422
        assert res.json()["code"] == "VALIDATION_ERROR"