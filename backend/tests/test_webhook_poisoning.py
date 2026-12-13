"""A rejected (bad-signature) webhook must never block the genuine one carrying the same transaction code."""

import json
import uuid

from src.payment.adapter import MockPaymentAdapter
from tests.conftest import login_public


def _new_booking(pub):
    cust = login_public(pub, "0901234567", "password123")
    h = {"Authorization": f"Bearer {cust['access_token']}"}
    res = pub.post(
        "/api/v1/bookings",
        headers={**h, "Idempotency-Key": uuid.uuid4().hex},
        json={
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-1",
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
        },
    )
    assert res.status_code == 201, res.text
    return h, res.json()["booking"]


def _payload(bk, **over):
    body = {
        "order_ref": bk["order_ref"],
        "transaction_code": "TXN-POISON-1",
        "amount": bk["total_amount"],
        "currency": "VND",
        "status": "PAID",
        "event_type": "payment.paid",
        **over,
    }
    raw = json.dumps(body, separators=(",", ":")).encode()
    return raw, MockPaymentAdapter().sign_webhook_bytes(raw)


def test_forged_webhook_does_not_block_the_genuine_one(test_env):
    pub = test_env["public"]
    h, bk = _new_booking(pub)
    raw, sig = _payload(bk)

    forged = pub.post("/api/v1/payments/webhook", content=raw, headers={"X-Webhook-Signature": "0" * 64})
    assert forged.status_code == 401

    genuine = pub.post("/api/v1/payments/webhook", content=raw, headers={"X-Webhook-Signature": sig})
    assert genuine.status_code == 200
    assert genuine.json()["outcome"] != "duplicate"
    assert pub.get(f"/api/v1/bookings/{bk['id']}", headers=h).json()["booking"]["status"] == "confirmed"


def test_forged_webhook_with_oversized_fields_is_a_clean_401(test_env):
    pub = test_env["public"]
    _, bk = _new_booking(pub)
    raw, _ = _payload(bk, transaction_code="T" * 300, event_type="payment." + "x" * 100)
    res = pub.post("/api/v1/payments/webhook", content=raw, headers={"X-Webhook-Signature": "0" * 64})
    assert res.status_code == 401
