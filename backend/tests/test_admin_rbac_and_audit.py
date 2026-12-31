import pytest
from sqlalchemy import text

from src.auth.models import Role
from tests.conftest import (
    login_admin,
)


def test_no_separate_analyst_role_and_super_admin_includes_analytics(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Verify DB contains exactly the 3 canonical roles (NO separate analyst or content_manager)
    with SessionLocal() as db:
        codes = sorted(r.code for r in db.query(Role).all())
        assert codes == ["customer", "provider", "super_admin"]

    # Admin cannot login via public /auth/login (uniform 401 generic error across partitions)
    for partition in ("customer", "provider"):
        r_pub = pub.post(
            "/api/v1/auth/login",
            json={
                "identifier": "admin@disansong.vn",
                "password": "Admin@123456",
                "role": partition,
            },
        )
        assert r_pub.status_code == 401
        assert r_pub.json() == {
            "code": "UNAUTHORIZED",
            "message": "Tên tài khoản hoặc mật khẩu không hợp lệ",
            "details": {},
        }

    # Non-admin customer cannot login on admin portal (uniform 401 generic error)
    r_non_adm = adm.post(
        "/api/v1/admin/login",
        json={"email": "minhanh@example.vn", "password": "password123"},
    )
    assert r_non_adm.status_code == 401
    assert r_non_adm.json() == {
        "code": "UNAUTHORIZED",
        "message": "Tên tài khoản hoặc mật khẩu không hợp lệ",
        "details": {},
    }

    # Super Admin accesses integrated Analyst endpoints + Moderation + Refunds + Audit + Config
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = {"Authorization": f"Bearer {sa['access_token']}"}
    assert sa["user"]["roles"] == ["super_admin"]

    ov = adm.get("/api/v1/admin/analytics/overview", headers=h_sa)
    assert ov.status_code == 200
    data = ov.json()
    assert data["overview"]["total_gmv"] > 0
    assert len(data["monthly_series"]) >= 2

    csv_res = adm.get("/api/v1/admin/analytics/export.csv", headers=h_sa)
    assert csv_res.status_code == 200
    assert csv_res.text.startswith("\ufeff")

    assert adm.get("/api/v1/admin/providers", headers=h_sa).status_code == 200
    assert adm.get("/api/v1/admin/refunds", headers=h_sa).status_code == 200
    assert adm.get("/api/v1/admin/audit-logs", headers=h_sa).status_code == 200


def test_single_admin_session_enforced(test_env):
    adm = test_env["admin"]
    sess1 = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    sess2 = login_admin(adm, "admin@disansong.vn", "Admin@123456")

    # First session is revoked immediately when second login happens
    r1 = adm.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {sess1['access_token']}"})
    r2 = adm.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {sess2['access_token']}"})
    assert r1.status_code == 401
    assert r2.status_code == 200


def test_large_refund_dry_run_single_super_admin_and_immutable_audit_hash_chain(test_env):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = {"Authorization": f"Bearer {sa['access_token']}"}

    # Approving a large refund without a dry-run preview_token is rejected -> PREVIEW_STALE
    no_dry = adm.patch(
        "/api/v1/admin/refunds/ref-large-late-1",
        headers={**h_sa},
        json={"action": "approve"},
    )
    assert no_dry.status_code == 422
    assert no_dry.json()["code"] == "PREVIEW_STALE"

    # Dry-run large refund (1,200,000 > 1,000,000 threshold)
    dry1 = adm.post("/api/v1/admin/refunds/ref-large-late-1/dry-run", headers=h_sa)
    assert dry1.status_code == 200
    assert dry1.json()["requires_dry_run"] is True
    assert dry1.json()["requires_dual_approval"] is False
    assert dry1.json()["required_approvals"] == 1
    token1 = dry1.json()["preview_token"]

    # Single Super Admin approves with preview_token -> approved -> scheduler processes -> done!
    app1 = adm.patch(
        "/api/v1/admin/refunds/ref-large-late-1",
        headers={**h_sa},
        json={"action": "approve", "preview_token": token1},
    )
    assert app1.status_code == 200
    assert app1.json()["refund"]["status"] == "approved"
    assert app1.json()["refund"]["approvals_recorded"] == 1

    # Trigger refund processor job -> done & booking becomes refunded
    jobs_res = adm.post("/api/v1/admin/jobs/run", headers=h_sa)
    assert jobs_res.status_code == 200
    assert jobs_res.json()["refunds_processed"] >= 1

    # Verify audit hash chain is intact
    chain = adm.post("/api/v1/admin/audit-logs/verify-chain", headers=h_sa)
    assert chain.status_code == 200
    assert chain.json()["ok"] is True
    assert chain.json()["broken_id"] is None

    # Attempt direct SQL UPDATE/DELETE on audit_logs -> blocked by DB trigger!
    with SessionLocal() as db:
        with pytest.raises(Exception):
            db.execute(text("UPDATE audit_logs SET action = 'TAMPERED' WHERE id = 1"))
            db.commit()
        db.rollback()
        with pytest.raises(Exception):
            db.execute(text("DELETE FROM audit_logs WHERE id = 1"))
            db.commit()
        db.rollback()
