import pytest
from sqlalchemy import text

from src.auth.models import Role
from tests.conftest import (
    CONTENT_MGR_SECRET,
    SUPER_ADMIN_1_SECRET,
    SUPER_ADMIN_2_SECRET,
    login_admin,
    totp_now,
)


def test_no_separate_analyst_role_and_super_admin_includes_analytics(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Verify DB contains exactly the 4 canonical roles (NO analyst)
    with SessionLocal() as db:
        codes = sorted(r.code for r in db.query(Role).all())
        assert codes == ["content_manager", "customer", "provider", "super_admin"]

    # Admin cannot login via public /auth/login
    r_pub = pub.post(
        "/api/v1/auth/login",
        json={"identifier": "superadmin1@disansong.vn", "password": "Admin@123456"},
    )
    assert r_pub.status_code == 403
    assert r_pub.json()["details"]["reason"] == "admin_account"

    # Super Admin accesses integrated Analyst endpoints + Audit + Config
    sa1 = login_admin(adm, "superadmin1@disansong.vn", "Admin@123456", SUPER_ADMIN_1_SECRET)
    h_sa1 = {"Authorization": f"Bearer {sa1['access_token']}"}
    assert "super_admin" in sa1["user"]["roles"]

    ov = adm.get("/api/v1/admin/analytics/overview", headers=h_sa1)
    assert ov.status_code == 200
    data = ov.json()
    assert data["overview"]["total_gmv"] > 0
    assert len(data["monthly_series"]) >= 2

    csv_res = adm.get("/api/v1/admin/analytics/export.csv", headers=h_sa1)
    assert csv_res.status_code == 200
    assert csv_res.text.startswith("\ufeff")

    # Content Manager gets 403 on Analytics, Refunds, Config, Audit; allowed on Provider/Tour moderation
    cm = login_admin(adm, "content@disansong.vn", "Content@123456", CONTENT_MGR_SECRET)
    h_cm = {"Authorization": f"Bearer {cm['access_token']}"}
    assert adm.get("/api/v1/admin/analytics/overview", headers=h_cm).status_code == 403
    assert adm.get("/api/v1/admin/refunds", headers=h_cm).status_code == 403
    assert adm.get("/api/v1/admin/audit-logs", headers=h_cm).status_code == 403
    assert adm.get("/api/v1/admin/providers", headers=h_cm).status_code == 200

    # Content Manager cannot delete user (Super Admin only)
    del_res = adm.post(
        "/api/v1/admin/users/user-visitor-2/action",
        headers={**h_cm, "X-MFA-Token": totp_now(CONTENT_MGR_SECRET)},
        json={"action": "delete"},
    )
    assert del_res.status_code == 403


def test_single_admin_session_enforced(test_env):
    adm = test_env["admin"]
    sess1 = login_admin(adm, "superadmin1@disansong.vn", "Admin@123456", SUPER_ADMIN_1_SECRET)
    sess2 = login_admin(adm, "superadmin1@disansong.vn", "Admin@123456", SUPER_ADMIN_1_SECRET)

    # First session is revoked immediately when second login happens
    r1 = adm.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {sess1['access_token']}"})
    r2 = adm.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {sess2['access_token']}"})
    assert r1.status_code == 401
    assert r2.status_code == 200


def test_dual_approval_refund_and_immutable_audit_hash_chain(test_env):
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    sa1 = login_admin(adm, "superadmin1@disansong.vn", "Admin@123456", SUPER_ADMIN_1_SECRET)
    h_sa1 = {"Authorization": f"Bearer {sa1['access_token']}"}

    # Dry-run large refund (1,200,000 > 1,000,000 threshold)
    dry1 = adm.post("/api/v1/admin/refunds/ref-large-late-1/dry-run", headers=h_sa1)
    assert dry1.status_code == 200
    assert dry1.json()["requires_dual_approval"] is True
    token1 = dry1.json()["preview_token"]

    # First approval by SA1 keeps status pending
    app1 = adm.patch(
        "/api/v1/admin/refunds/ref-large-late-1",
        headers={**h_sa1, "X-MFA-Token": totp_now(SUPER_ADMIN_1_SECRET)},
        json={"action": "approve", "preview_token": token1},
    )
    assert app1.status_code == 200
    assert app1.json()["refund"]["status"] == "pending"
    assert app1.json()["refund"]["approvals_recorded"] == 1

    # Same approver SA1 cannot approve a second time -> SAME_APPROVER
    app_dup = adm.patch(
        "/api/v1/admin/refunds/ref-large-late-1",
        headers={**h_sa1, "X-MFA-Token": totp_now(SUPER_ADMIN_1_SECRET)},
        json={"action": "approve", "preview_token": token1},
    )
    assert app_dup.status_code == 409
    assert app_dup.json()["code"] == "SAME_APPROVER"

    # Second distinct Super Admin (SA2) runs dry-run & approves -> approved -> scheduler processes -> done!
    sa2 = login_admin(adm, "superadmin2@disansong.vn", "Admin@123456", SUPER_ADMIN_2_SECRET)
    h_sa2 = {"Authorization": f"Bearer {sa2['access_token']}"}
    dry2 = adm.post("/api/v1/admin/refunds/ref-large-late-1/dry-run", headers=h_sa2)
    assert dry2.status_code == 200
    app2 = adm.patch(
        "/api/v1/admin/refunds/ref-large-late-1",
        headers={**h_sa2, "X-MFA-Token": totp_now(SUPER_ADMIN_2_SECRET)},
        json={"action": "approve", "preview_token": dry2.json()["preview_token"]},
    )
    assert app2.status_code == 200
    assert app2.json()["refund"]["status"] == "approved"

    # Trigger refund processor job -> done & booking becomes refunded
    jobs_res = adm.post("/api/v1/admin/jobs/run", headers=h_sa2)
    assert jobs_res.status_code == 200
    assert jobs_res.json()["refunds_processed"] >= 1

    # Verify audit hash chain is intact
    chain = adm.post("/api/v1/admin/audit-logs/verify-chain", headers=h_sa2)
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
