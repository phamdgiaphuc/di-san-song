"""Tests for provider village introduction (PATCH /api/v1/provider/me & public visibility)."""

from src.auth.models import User
from src.tour.models import Provider
from tests.conftest import login_public

PROVIDER_1 = "a0000000-0000-4000-8000-000000000001"
PROVIDER_2 = "a0000000-0000-4000-8000-000000000004"
PRIVATE_PROVIDER_KEYS = {
    "user_id",
    "phone",
    "commission_rate",
    "verification_notes",
    "bank_name",
    "bank_account",
    "bank_owner",
}


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login_provider(test_env, pub, provider_id: str) -> dict[str, str]:
    with test_env["SessionLocal"]() as db:
        prov = db.get(Provider, provider_id)
        phone = db.get(User, prov.user_id).phone
    return _auth(login_public(pub, phone, "provider123", role="provider")["access_token"])


def _login_customer(pub, phone: str = "0901234567") -> dict[str, str]:
    return _auth(login_public(pub, phone, "password123", role="customer")["access_token"])


def test_provider_me_patch_requires_provider_auth(test_env):
    pub = test_env["public"]

    assert pub.patch("/api/v1/provider/me", json={"description": "Xin chào"}).status_code == 401

    cust_headers = _login_customer(pub)
    res_cust = pub.patch(
        "/api/v1/provider/me",
        headers=cust_headers,
        json={"description": "Khách hàng không được sửa"},
    )
    assert res_cust.status_code == 403

    with test_env["SessionLocal"]() as db:
        prov = db.get(Provider, PROVIDER_1)
        prov.verification_status = "rejected"
        db.commit()

    prov_headers = _login_provider(test_env, pub, PROVIDER_1)
    res_rejected = pub.patch(
        "/api/v1/provider/me",
        headers=prov_headers,
        json={"description": "Không thể sửa khi bị từ chối"},
    )
    assert res_rejected.status_code == 403


def test_provider_publish_edit_and_clear_description_updates_public_views(test_env):
    pub = test_env["public"]
    prov_headers = _login_provider(test_env, pub, PROVIDER_1)

    initial_me = pub.get("/api/v1/provider/me", headers=prov_headers)
    assert initial_me.status_code == 200, initial_me.text
    original_bio = initial_me.json()["provider"]["bio"]
    assert initial_me.json()["provider"]["description"] == ""

    # Prime public caches before updating
    pub_detail_0 = pub.get(f"/api/v1/providers/{PROVIDER_1}")
    assert pub_detail_0.status_code == 200
    assert pub_detail_0.json()["provider"]["description"] == ""
    assert pub.get("/api/v1/catalog").status_code == 200
    assert pub.get("/api/v1/bootstrap").status_code == 200

    # Publish multi-paragraph Vietnamese intro
    intro_v1 = (
        "Lò gốm cổ truyền hơn 500 năm tuổi bên bờ sông.\n\n"
        "Chúng tôi giữ nguyên quy trình lọc đất, chuốt tay và vẽ hoa văn dưới men."
    )
    patch_v1 = pub.patch(
        "/api/v1/provider/me",
        headers=prov_headers,
        json={"description": intro_v1},
    )
    assert patch_v1.status_code == 200, patch_v1.text
    p_v1 = patch_v1.json()["provider"]
    assert p_v1["description"] == intro_v1
    assert p_v1["bio"] == original_bio
    assert "stamped_visitors_count" in p_v1
    assert "craft_status_counts" in p_v1

    # Public endpoints reflect new description immediately without ?fresh=1
    detail_v1 = pub.get(f"/api/v1/providers/{PROVIDER_1}").json()["provider"]
    assert detail_v1["description"] == intro_v1
    assert detail_v1["bio"] == original_bio
    assert not (PRIVATE_PROVIDER_KEYS & set(detail_v1))

    catalog_v1 = next(
        p for p in pub.get("/api/v1/catalog").json()["providers"] if p["id"] == PROVIDER_1
    )
    assert catalog_v1["description"] == intro_v1
    assert not (PRIVATE_PROVIDER_KEYS & set(catalog_v1))

    bootstrap_v1 = next(
        p for p in pub.get("/api/v1/bootstrap").json()["providers"] if p["id"] == PROVIDER_1
    )
    assert bootstrap_v1["description"] == intro_v1
    assert not (PRIVATE_PROVIDER_KEYS & set(bootstrap_v1))

    # Edit existing intro
    intro_v2 = "Bản cập nhật câu chuyện làng nghề: đón khách trải nghiệm cả cuối tuần."
    patch_v2 = pub.patch(
        "/api/v1/provider/me",
        headers=prov_headers,
        json={"description": intro_v2},
    )
    assert patch_v2.status_code == 200, patch_v2.text
    assert patch_v2.json()["provider"]["description"] == intro_v2
    assert pub.get(f"/api/v1/providers/{PROVIDER_1}").json()["provider"]["description"] == intro_v2

    # Clear with whitespace-only string -> normalized to None in DB and "" in API
    patch_clear = pub.patch(
        "/api/v1/provider/me",
        headers=prov_headers,
        json={"description": "   \n\t  "},
    )
    assert patch_clear.status_code == 200, patch_clear.text
    assert patch_clear.json()["provider"]["description"] == ""
    assert pub.get(f"/api/v1/providers/{PROVIDER_1}").json()["provider"]["description"] == ""
    with test_env["SessionLocal"]() as db:
        prov = db.get(Provider, PROVIDER_1)
        assert prov.description is None
        assert prov.bio == original_bio


def test_provider_description_has_no_character_limit_and_strips_nul(test_env):
    pub = test_env["public"]
    prov_headers = _login_provider(test_env, pub, PROVIDER_1)

    paragraph = "Câu chuyện di sản làng nghề truyền thống Việt Nam qua nhiều thế hệ.\r\n"
    raw_long = (paragraph * 900) + "Đoạn cuối\x00có ký tự đặc biệt."
    expected = raw_long.replace("\x00", "").replace("\r\n", "\n").strip()
    assert len(expected) > 60_000

    res = pub.patch(
        "/api/v1/provider/me",
        headers=prov_headers,
        json={"description": raw_long},
    )
    assert res.status_code == 200, res.text
    returned = res.json()["provider"]["description"]
    assert returned == expected
    assert "\x00" not in returned
    assert "\r" not in returned

    with test_env["SessionLocal"]() as db:
        prov = db.get(Provider, PROVIDER_1)
        assert prov.description == expected


def test_pending_provider_can_edit_own_intro_without_becoming_public(test_env):
    pub = test_env["public"]
    with test_env["SessionLocal"]() as db:
        pending = db.query(Provider).filter(Provider.verification_status == "pending").first()
        assert pending is not None
        pending_id = pending.id
        pending_phone = db.get(User, pending.user_id).phone

    pending_headers = _auth(
        login_public(pub, pending_phone, "provider123", role="provider")["access_token"]
    )
    intro_text = "Giới thiệu xưởng đang chờ duyệt hồ sơ đối tác."
    res = pub.patch(
        "/api/v1/provider/me",
        headers=pending_headers,
        json={"description": intro_text},
    )
    assert res.status_code == 200, res.text
    assert res.json()["provider"]["description"] == intro_text

    me_res = pub.get("/api/v1/provider/me", headers=pending_headers)
    assert me_res.status_code == 200
    assert me_res.json()["provider"]["description"] == intro_text

    # Pending provider remains hidden publicly
    assert pub.get(f"/api/v1/providers/{pending_id}").status_code == 404


def test_provider_cannot_modify_another_provider_intro(test_env):
    pub = test_env["public"]
    headers_a = _login_provider(test_env, pub, PROVIDER_1)
    headers_b = _login_provider(test_env, pub, PROVIDER_2)

    assert (
        pub.patch(
            "/api/v1/provider/me",
            headers=headers_b,
            json={"description": "Giới thiệu của xưởng B"},
        ).status_code
        == 200
    )

    assert (
        pub.patch(
            "/api/v1/provider/me",
            headers=headers_a,
            json={"description": "Giới thiệu của xưởng A", "provider_id": PROVIDER_2},
        ).status_code
        == 200
    )

    with test_env["SessionLocal"]() as db:
        assert db.get(Provider, PROVIDER_1).description == "Giới thiệu của xưởng A"
        assert db.get(Provider, PROVIDER_2).description == "Giới thiệu của xưởng B"
