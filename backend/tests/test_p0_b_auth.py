"""P0 slice B: OTP, client-IP trust, admin IP gate, provider approval, super_admin protection."""
from datetime import timedelta

import pytest
from starlette.requests import Request

from src.auth import deps
from src.auth.models import OtpCode, User
from src.auth.service import OTP_MAX_ATTEMPTS, issue_otp
from src.common.errors import AppError
from src.common.config import Settings
from src.common.time_utils import utc_now
from tests.conftest import CONTENT_MGR_SECRET, login_admin, login_public, totp_now


def _register(pub, phone: str, role: str = "customer", **extra):
    body = {"role": role, "name": "Nguoi Test", "phone": phone, "password": "password123", **extra}
    res = pub.post("/api/v1/auth/register", json=body)
    assert res.status_code == 201, res.text
    data = res.json()
    return data["user"]["id"], {"Authorization": f"Bearer {data['access_token']}"}


def _verify(pub, headers, user_id, otp):
    return pub.post("/api/v1/auth/verify-otp", headers=headers, json={"user_id": user_id, "otp": otp})


def _issue(test_env, user_id) -> str:
    with test_env["SessionLocal"]() as s:
        code = issue_otp(s, s.get(User, user_id), "email")
        s.commit()
    return code


# ---------------- OTP ----------------
def test_hardcoded_otp_123456_no_longer_works(test_env):
    pub = test_env["public"]
    uid, h = _register(pub, "0911000001")
    assert _verify(pub, h, uid, "123456").status_code == 400


def test_issued_otp_is_random_and_verifies_once(test_env):
    pub = test_env["public"]
    uid, h = _register(pub, "0911000002")
    codes = {_issue(test_env, uid) for _ in range(4)}
    assert len(codes) > 1 and all(len(c) == 6 and c.isdigit() for c in codes)
    code = _issue(test_env, uid)
    assert _verify(pub, h, uid, code).status_code == 200
    assert _verify(pub, h, uid, code).status_code == 400  # consumed


def test_otp_is_bound_to_the_authenticated_session(test_env):
    pub = test_env["public"]
    uid_a, _ha = _register(pub, "0911000003")
    _uid_b, hb = _register(pub, "0911000004")
    code = _issue(test_env, uid_a)
    assert pub.post("/api/v1/auth/verify-otp", json={"user_id": uid_a, "otp": code}).status_code == 401
    assert _verify(pub, hb, uid_a, code).status_code == 403  # B's token cannot verify A's code


def test_expired_otp_rejected(test_env):
    pub = test_env["public"]
    uid, h = _register(pub, "0911000005")
    code = _issue(test_env, uid)
    with test_env["SessionLocal"]() as s:
        for o in s.query(OtpCode).filter(OtpCode.user_id == uid).all():
            o.expires_at = utc_now() - timedelta(seconds=1)
        s.commit()
    assert _verify(pub, h, uid, code).status_code == 400


def test_otp_locks_after_max_wrong_attempts(test_env):
    pub = test_env["public"]
    uid, h = _register(pub, "0911000006")
    code = _issue(test_env, uid)
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(OTP_MAX_ATTEMPTS):
        assert _verify(pub, h, uid, wrong).status_code == 400
    assert _verify(pub, h, uid, code).status_code == 400  # correct code now refused


# ---------------- client IP / admin IP gate ----------------
def _req(peer: str, xff: str | None) -> Request:
    headers = [(b"x-forwarded-for", xff.encode())] if xff else []
    return Request({"type": "http", "headers": headers, "client": (peer, 5555)})


def test_spoofed_leftmost_xff_is_ignored_behind_trusted_proxy():
    # proxy (127.0.0.1) appended the real peer 9.9.9.9; client pre-seeded 127.0.0.1
    assert deps.extract_client_ip(_req("127.0.0.1", "127.0.0.1, 9.9.9.9")) == "9.9.9.9"
    assert deps.extract_client_ip(_req("127.0.0.1", "1.2.3.4, 9.9.9.9")) == "9.9.9.9"


def test_xff_ignored_from_untrusted_peer_and_when_malformed():
    assert deps.extract_client_ip(_req("8.8.8.8", "127.0.0.1")) == "8.8.8.8"
    assert deps.extract_client_ip(_req("127.0.0.1", "not-an-ip")) == "127.0.0.1"


def test_admin_ip_testclient_bypass_is_dev_only(monkeypatch):
    staging = Settings(
        _env_file=None, APP_ENV="staging", PAYMENT_GATEWAY="momo",
        JWT_SECRET_KEY="a" * 40, ADMIN_JWT_SECRET_KEY="b" * 40,
        REFUND_PREVIEW_SECRET="c" * 40, MOCK_GATEWAY_SECRET="d" * 40,
        CHECKIN_SIGNING_PRIVATE_KEY_PEM="pem",
    )
    monkeypatch.setattr(deps, "get_settings", lambda: staging)
    with pytest.raises(AppError) as exc:
        deps.check_admin_source_ip(_req("testclient", None))
    assert exc.value.status_code == 403


# ---------------- provider approval ----------------
def test_pending_provider_blocked_from_provider_api_but_can_see_status(test_env):
    pub = test_env["public"]
    _uid, h = _register(pub, "0911000007", role="provider", address="Xưởng gốm, Bát Tràng, Hà Nội", craft="Gốm")
    assert pub.get("/api/v1/provider/bookings", headers=h).status_code == 403
    assert pub.post("/api/v1/provider/tours", headers=h, json={}).status_code in (403,)
    me = pub.get("/api/v1/provider/me", headers=h)
    assert me.status_code == 200
    assert me.json()["provider"]["verification_status"] == "pending"


def test_approved_seed_provider_still_works(test_env):
    pub = test_env["public"]
    # seeded providers log in by phone; pick the first approved one
    from src.tour.models import Provider

    with test_env["SessionLocal"]() as s:
        p = s.query(Provider).filter(Provider.verification_status == "approved").first()
        phone = s.get(User, p.user_id).phone
    tok = login_public(pub, phone, "provider123")["access_token"]
    assert pub.get("/api/v1/provider/bookings", headers={"Authorization": f"Bearer {tok}"}).status_code == 200


# ---------------- content_manager vs super_admin ----------------
@pytest.mark.parametrize("action", ["lock", "unlock", "delete", "reset_mfa"])
def test_content_manager_cannot_act_on_super_admin(test_env, action):
    adm = test_env["admin"]
    tok = login_admin(adm, "content@disansong.vn", "Content@123456", CONTENT_MGR_SECRET)["access_token"]
    res = adm.post(
        "/api/v1/admin/users/user-superadmin-2/action",
        headers={"Authorization": f"Bearer {tok}", "X-MFA-Token": totp_now(CONTENT_MGR_SECRET)},
        json={"action": action, "reason": "x"},
    )
    assert res.status_code == 403, res.text
    with test_env["SessionLocal"]() as s:
        assert s.get(User, "user-superadmin-2").status == "active"


def test_content_manager_can_still_lock_a_customer(test_env):
    adm = test_env["admin"]
    tok = login_admin(adm, "content@disansong.vn", "Content@123456", CONTENT_MGR_SECRET)["access_token"]
    res = adm.post(
        "/api/v1/admin/users/user-visitor-1/action",
        headers={"Authorization": f"Bearer {tok}", "X-MFA-Token": totp_now(CONTENT_MGR_SECRET)},
        json={"action": "lock", "reason": "spam"},
    )
    assert res.status_code == 200, res.text
