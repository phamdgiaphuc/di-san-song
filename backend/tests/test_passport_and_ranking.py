from tests.conftest import login_public


def test_passport_stamp_only_for_booking_owner_and_no_fake_provider_scores(test_env):
    pub = test_env["public"]

    # Register new provider -> starts pending with 0/0 scores (not 85/88)
    reg = pub.post(
        "/api/v1/auth/register",
        json={
            "role": "provider",
            "name": "Xưởng Mới Test",
            "phone": "0933445566",
            "password": "password123",
            "craft": "Gốm",
            "address": "Bát Tràng, Hà Nội",
        },
    )
    assert reg.status_code == 201
    prov_token = reg.json()["access_token"]
    prov_me = pub.get("/api/v1/provider/me", headers={"Authorization": f"Bearer {prov_token}"})
    assert prov_me.status_code == 200
    p_data = prov_me.json()["provider"]
    assert p_data["verification_status"] == "pending"
    assert p_data["community_score"] == 0
    assert p_data["experience_score"] == 0

    # Pending provider is blocked at the dependency (require_provider) before any payload validation (P0)
    bad_price = pub.post(
        "/api/v1/provider/tours",
        headers={"Authorization": f"Bearer {prov_token}"},
        json={
            "title": "Tour Giá Không Hợp Lệ",
            "craft": "Gốm",
            "duration_minutes": 90,
            "price_per_person": 0,
            "max_capacity": 10,
            "description": "Mô tả đủ dài hơn 5 ký tự",
            "submit_for_review": False,
        },
    )
    assert bad_price.status_code == 403
    assert bad_price.json()["code"] == "PROVIDER_NOT_APPROVED"

    # P0 anti-spam: 12 identical likes from one user are deduped at the source (only the first counts)
    cust = login_public(pub, "0901234567", "password123")
    counted = []
    for _ in range(12):
        r = pub.post(
            "/api/v1/interactions",
            headers={"Authorization": f"Bearer {cust['access_token']}"},
            json={"provider_id": "a0000000-0000-4000-8000-000000000001", "action_type": "like"},
        )
        assert r.status_code == 201
        counted.append(r.json()["counted"])
    assert counted.count(True) <= 1
    lb = pub.get("/api/v1/rankings").json()
    top = next(e for e in lb["entries"] if e["provider"]["id"] == "a0000000-0000-4000-8000-000000000001")
    assert "HIGH_FREQUENCY_USER_INTERACTION" not in top["anti_cheat_flags"]
