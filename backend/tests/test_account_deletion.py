"""Regression tests for Super Admin user/provider deletion and lock lifecycle."""

from src.auth.models import AuthSession, User, UserRole
from src.booking.models import Booking
from src.passport.models import WeeklyRanking
from src.payment.models import Refund
from src.tour.models import Provider, Tour, TourRevision, TourSession
from tests.conftest import login_admin, login_public

PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
TOUR_1 = "b0000000-0000-4000-8000-000000000001"


def _auth(tok: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {tok}"}


def test_delete_customer_revokes_sessions_blocks_login_hides_from_admin_and_releases_holds(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Customer logs in and holds 2 seats on slot-3
    cust_login = login_public(pub, "0901234567", "password123")
    cust_tok = cust_login["access_token"]
    cust_refresh = cust_login["refresh_token"]
    cust_id = cust_login["user"]["id"]

    with SessionLocal() as db:
        before_booked = db.get(TourSession, "slot-3").booked_count

    hold_res = pub.post(
        "/api/v1/bookings",
        headers={**_auth(cust_tok), "Idempotency-Key": "del-cust-hold-1"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 2,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert hold_res.status_code == 201, hold_res.text
    hold_bk_id = hold_res.json()["booking"]["id"]

    # Super Admin deletes customer
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])
    del_res = adm.post(
        f"/api/v1/admin/users/{cust_id}/action",
        headers=h_sa,
        json={"action": "delete", "reason": "Vi phạm điều khoản"},
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["user"]["status"] == "deleted"

    # 1. Existing access token & refresh token are immediately rejected
    assert pub.get("/api/v1/auth/me", headers=_auth(cust_tok)).status_code == 401
    assert pub.get("/api/v1/bookings/me", headers=_auth(cust_tok)).status_code == 401
    assert (
        pub.post("/api/v1/auth/refresh", json={"refresh_token": cust_refresh}).status_code
        == 401
    )

    # 2. Cannot log in again with old phone or old email
    assert (
        pub.post(
            "/api/v1/auth/login",
            json={"identifier": "0901234567", "password": "password123"},
        ).status_code
        == 401
    )
    assert (
        pub.post(
            "/api/v1/auth/login",
            json={"identifier": "minhanh@example.vn", "password": "password123"},
        ).status_code
        == 401
    )

    # 3. Deleted user no longer appears in Admin Users dashboard by default
    admin_users = adm.get("/api/v1/admin/users", headers=h_sa).json()["data"]
    assert all(u["id"] != cust_id for u in admin_users)

    # 4. Cannot unlock, lock, or re-delete a deleted user
    for act in ("unlock", "lock", "delete"):
        r = adm.post(
            f"/api/v1/admin/users/{cust_id}/action",
            headers=h_sa,
            json={"action": act, "reason": "retry"},
        )
        assert r.status_code == 409, (act, r.status_code, r.text)

    # 5. DB verification: sessions revoked, roles removed, pending hold cancelled & seats released
    with SessionLocal() as db:
        u = db.get(User, cust_id)
        assert u.status == "deleted"
        assert u.deleted_at is not None
        assert u.phone is None
        assert u.cccd is None
        assert u.email.endswith("@deleted.invalid")
        assert (
            db.query(AuthSession)
            .filter(AuthSession.user_id == cust_id, AuthSession.revoked_at.is_(None))
            .count()
            == 0
        )
        assert db.query(UserRole).filter(UserRole.user_id == cust_id).count() == 0
        assert db.get(Booking, hold_bk_id).status == "cancelled"
        assert db.get(TourSession, "slot-3").booked_count == before_booked

    # 6. Public reviews & bootstrap hide deleted customer's reviews and stay consistent
    boot = pub.get("/api/v1/bootstrap?fresh=1").json()
    revs = pub.get("/api/v1/reviews?fresh=1").json()["reviews"]
    assert boot["reviews"] == revs
    assert all(r["visitor_id"] != cust_id for r in revs)

    # 7. Freed phone/email can register a brand new account cleanly
    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "customer",
            "name": "Tài khoản Mới",
            "phone": "0901234567",
            "email": "minhanh@example.vn",
            "password": "newpassword123",
        },
    )
    assert reg.status_code == 201, reg.text


def test_delete_provider_cascades_across_public_admin_bookings_and_rankings(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]
    SessionLocal = test_env["SessionLocal"]

    # Provider 1 logs in and submits a pending revision on TOUR_1
    prov_login = login_public(pub, "0987654321", "provider123")
    prov_tok = prov_login["access_token"]
    prov_refresh = prov_login["refresh_token"]
    prov_user_id = prov_login["user"]["id"]

    rev_res = pub.patch(
        f"/api/v1/provider/tours/{TOUR_1}",
        headers=_auth(prov_tok),
        json={"title": "Tiêu đề sửa trước khi bị xóa"},
    )
    assert rev_res.status_code == 200, rev_res.text

    # Super Admin deletes Provider 1 user account
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])
    del_res = adm.post(
        f"/api/v1/admin/users/{prov_user_id}/action",
        headers=h_sa,
        json={"action": "delete", "reason": "Đóng xưởng vi phạm"},
    )
    assert del_res.status_code == 200, del_res.text

    # 1. Provider cannot use old session, refresh, or log in again
    assert pub.get("/api/v1/auth/me", headers=_auth(prov_tok)).status_code == 401
    assert pub.get("/api/v1/provider/me", headers=_auth(prov_tok)).status_code == 401
    assert pub.get("/api/v1/provider/bookings", headers=_auth(prov_tok)).status_code == 401
    assert (
        pub.post("/api/v1/auth/refresh", json={"refresh_token": prov_refresh}).status_code
        == 401
    )
    assert (
        pub.post(
            "/api/v1/auth/login",
            json={"identifier": "0987654321", "password": "provider123", "role": "provider"},
        ).status_code
        == 401
    )

    # 2. Public endpoints completely hide deleted provider, its tours, rankings, and reviews
    boot = pub.get("/api/v1/bootstrap?fresh=1").json()
    cat = pub.get("/api/v1/catalog?fresh=1").json()
    rnk = pub.get("/api/v1/rankings?fresh=1").json()
    revs = pub.get("/api/v1/reviews?fresh=1").json()["reviews"]

    assert all(p["id"] != PROVIDER_1 for p in boot["providers"])
    assert all(p["id"] != PROVIDER_1 for p in cat["providers"])
    assert all(t["provider_id"] != PROVIDER_1 for t in boot["tours"])
    assert all(t["provider_id"] != PROVIDER_1 for t in cat["tours"])
    assert all(e["provider"]["id"] != PROVIDER_1 for e in rnk["entries"])
    assert all(r["provider_id"] != PROVIDER_1 for r in revs)
    assert boot["reviews"] == revs

    assert pub.get(f"/api/v1/providers/{PROVIDER_1}").status_code == 404
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 404

    # 3. Customer cannot book or interact with the deleted provider
    cust_tok = login_public(pub, "0901234567", "password123")["access_token"]
    bk_try = pub.post(
        "/api/v1/bookings",
        headers={**_auth(cust_tok), "Idempotency-Key": "book-deleted-prov"},
        json={
            "tour_id": TOUR_1,
            "slot_id": "slot-3",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert bk_try.status_code == 409
    assert (
        pub.post(
            "/api/v1/interactions",
            headers=_auth(cust_tok),
            json={"provider_id": PROVIDER_1, "action_type": "like"},
        ).status_code
        == 404
    )

    # 4. Admin dashboards hide deleted user, provider, tours, analytics provider row, and rankings
    assert all(u["id"] != prov_user_id for u in adm.get("/api/v1/admin/users", headers=h_sa).json()["data"])
    assert all(p["id"] != PROVIDER_1 for p in adm.get("/api/v1/admin/providers", headers=h_sa).json()["data"])
    assert adm.get(f"/api/v1/admin/providers/{PROVIDER_1}", headers=h_sa).status_code == 404
    assert all(t["provider_id"] != PROVIDER_1 for t in adm.get("/api/v1/admin/tours", headers=h_sa).json()["data"])

    analytics = adm.get("/api/v1/admin/analytics/overview", headers=h_sa).json()
    assert all(p["provider_id"] != PROVIDER_1 for p in analytics["provider_performance"])
    admin_rankings = adm.get("/api/v1/admin/rankings", headers=h_sa).json()["entries"]
    assert all(e["provider"]["id"] != PROVIDER_1 for e in admin_rankings)

    # 5. Admin cannot verify deleted provider or moderate their archived tours
    assert (
        adm.patch(
            f"/api/v1/admin/providers/{PROVIDER_1}/verify",
            headers=h_sa,
            json={"action": "approve"},
        ).status_code
        == 404
    )
    assert (
        adm.patch(
            f"/api/v1/admin/tours/{TOUR_1}/moderate",
            headers=h_sa,
            json={"action": "publish"},
        ).status_code
        == 404
    )

    # 6. Future confirmed booking bk-101 was cancelled with pending provider_cancel refund (approvable by Super Admin)
    with SessionLocal() as db:
        prov = db.get(Provider, PROVIDER_1)
        assert prov.is_active is False
        tour = db.get(Tour, TOUR_1)
        assert tour.status == "archived" and tour.is_active is False
        pending_revs = (
            db.query(TourRevision)
            .filter(TourRevision.provider_id == PROVIDER_1, TourRevision.status == "pending")
            .count()
        )
        assert pending_revs == 0
        assert (
            db.query(WeeklyRanking)
            .filter(WeeklyRanking.subject_id == PROVIDER_1)
            .count()
            == 0
        )
        bk101 = db.get(Booking, "bk-101")
        assert bk101.status == "cancelled"
        assert bk101.cancelled_reason == "provider_cancel"
        ref = (
            db.query(Refund)
            .filter(Refund.booking_id == "bk-101", Refund.reason == "provider_cancel")
            .first()
        )
        assert ref is not None
        assert ref.status == "pending"
        assert ref.requested_by is None  # system-triggered so single super_admin can approve

    # 7. Audit hash chain remains valid
    chain = adm.post("/api/v1/admin/audit-logs/verify-chain", headers=h_sa).json()
    assert chain["ok"] is True


def test_lock_provider_revokes_sessions_and_hides_publicly_until_unlocked(test_env):
    pub = test_env["public"]
    adm = test_env["admin"]

    prov_login = login_public(pub, "0987654321", "provider123")
    old_access = prov_login["access_token"]
    old_refresh = prov_login["refresh_token"]
    prov_user_id = prov_login["user"]["id"]

    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    h_sa = _auth(sa["access_token"])

    # Lock provider
    lock_res = adm.post(
        f"/api/v1/admin/users/{prov_user_id}/action",
        headers=h_sa,
        json={"action": "lock", "reason": "Tạm kiểm tra"},
    )
    assert lock_res.status_code == 200
    assert pub.get("/api/v1/auth/me", headers=_auth(old_access)).status_code == 401
    assert (
        pub.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh}).status_code
        == 401
    )
    assert (
        pub.post(
            "/api/v1/auth/login",
            json={"identifier": "0987654321", "password": "provider123", "role": "provider"},
        ).status_code
        == 403
    )
    assert pub.get(f"/api/v1/providers/{PROVIDER_1}").status_code == 404
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 404

    # Unlock provider -> can log in fresh and reappears publicly, but old pre-lock tokens stay dead
    unlock_res = adm.post(
        f"/api/v1/admin/users/{prov_user_id}/action",
        headers=h_sa,
        json={"action": "unlock", "reason": "Đã xác minh"},
    )
    assert unlock_res.status_code == 200
    assert pub.get("/api/v1/auth/me", headers=_auth(old_access)).status_code == 401
    assert (
        pub.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh}).status_code
        == 401
    )
    fresh_login = login_public(pub, "0987654321", "provider123")
    assert fresh_login["access_token"]
    assert pub.get(f"/api/v1/providers/{PROVIDER_1}").status_code == 200
    assert pub.get(f"/api/v1/tours/{TOUR_1}").status_code == 200
