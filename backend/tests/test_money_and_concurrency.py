import json

from src.tour.models import TourSession
from tests.conftest import login_public


def test_oversell_prevented_and_idempotency_enforced(test_env):
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    headers = {"Authorization": f"Bearer {cust['access_token']}"}

    # Create a tight 2-seat slot
    with SessionLocal() as db:
        from datetime import timedelta
        from src.common.time_utils import get_vn_date_str, utc_now

        now = utc_now()
        db.add(
            TourSession(
                id="slot-tight",
                tour_id="b0000000-0000-4000-8000-000000000001",
                date=get_vn_date_str(4),
                start_time="11:00",
                start_at=now + timedelta(days=4),
                end_at=now + timedelta(days=4, hours=2),
                capacity=2,
                booked_count=0,
                status="open",
            )
        )
        db.commit()

    payload = {
        "tour_id": "b0000000-0000-4000-8000-000000000001",
        "slot_id": "slot-tight",
        "guests": 2,
        "visitor_name": "Nguyễn Minh Anh",
        "visitor_cccd": "001201012345",
        "visitor_phone": "0901234567",
    }

    # First booking takes all 2 seats
    r1 = pub.post("/api/v1/bookings", headers={**headers, "Idempotency-Key": "idem-same"}, json=payload)
    assert r1.status_code == 201

    # Replay with SAME Idempotency-Key returns same booking (200) without taking extra seats
    r_replay = pub.post("/api/v1/bookings", headers={**headers, "Idempotency-Key": "idem-same"}, json=payload)
    assert r_replay.status_code == 200
    assert r_replay.json()["idempotent_replay"] is True
    assert r_replay.json()["booking"]["id"] == r1.json()["booking"]["id"]

    # Reuse SAME Idempotency-Key with DIFFERENT payload -> 422 IDEMPOTENCY_KEY_REUSED
    r_mismatch = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": "idem-same"},
        json={**payload, "guests": 1},
    )
    assert r_mismatch.status_code == 422
    assert r_mismatch.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # Another booking for 1 seat on full slot -> 409 SLOT_UNAVAILABLE
    r2 = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": "idem-other"},
        json={**payload, "guests": 1},
    )
    assert r2.status_code == 409
    assert r2.json()["code"] == "SLOT_UNAVAILABLE"


def test_webhook_rejects_bad_signature_and_voucher_disan10_applies_real_discount(test_env):
    pub = test_env["public"]

    # Customer 1 has 3 distinct craft stamps -> DISAN10 unlocked!
    cust1 = login_public(pub, "0901234567", "password123")
    r1 = pub.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {cust1['access_token']}", "Idempotency-Key": "voucher-ok"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-4",
            "guests": 2,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "voucher_code": "DISAN10",
        },
    )
    assert r1.status_code == 201
    bk = r1.json()["booking"]
    # 250,000 * 2 = 500,000; 10% off = 450,000
    assert bk["total_amount"] == 450000
    assert bk["discount_amount"] == 50000

    # Customer 2 has 0 stamps -> DISAN10 rejected
    cust2 = login_public(pub, "0977112233", "password123")
    r_bad_voucher = pub.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {cust2['access_token']}", "Idempotency-Key": "voucher-fail"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-4",
            "guests": 1,
            "visitor_name": "Lê Thu Hà",
            "visitor_cccd": "001199007788",
            "visitor_phone": "0977112233",
            "voucher_code": "DISAN10",
        },
    )
    assert r_bad_voucher.status_code == 400

    # Bad webhook signature -> 401 and booking remains pending
    bad_wh = pub.post(
        "/api/v1/payments/webhook",
        headers={"X-Webhook-Signature": "forged-sig", "Content-Type": "application/json"},
        content=json.dumps(
            {
                "order_ref": bk["order_ref"],
                "transaction_code": "FORGED-1",
                "amount": bk["total_amount"],
                "status": "PAID",
            }
        ),
    )
    assert bad_wh.status_code == 401
    detail = pub.get(
        f"/api/v1/bookings/{bk['id']}",
        headers={"Authorization": f"Bearer {cust1['access_token']}"},
    ).json()["booking"]
    assert detail["status"] == "pending"


def test_max_pending_holds_rate_limit_d27(test_env):
    pub = test_env["public"]
    cust = login_public(pub, "0901234567", "password123")
    headers = {"Authorization": f"Bearer {cust['access_token']}"}

    for i in range(3):
        r = pub.post(
            "/api/v1/bookings",
            headers={**headers, "Idempotency-Key": f"hold-lim-{i}"},
            json={
                "tour_id": "b0000000-0000-4000-8000-000000000001",
                "slot_id": "slot-4",
                "guests": 1,
                "visitor_name": "Nguyễn Minh Anh",
                "visitor_cccd": "001201012345",
                "visitor_phone": "0901234567",
            },
        )
        assert r.status_code == 201

    r4 = pub.post(
        "/api/v1/bookings",
        headers={**headers, "Idempotency-Key": "hold-lim-3"},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-4",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert r4.status_code == 429
    assert r4.json()["code"] == "RATE_LIMITED"
