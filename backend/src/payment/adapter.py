import hashlib
import hmac
import json
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from src.common.config import get_settings


@dataclass
class CreatePaymentResult:
    payment_url: str | None
    gateway_ref: str | None = None


@dataclass
class VerifiedWebhookPayload:
    order_ref: str
    transaction_code: str
    amount: int
    currency: str
    status: str  # PAID | FAILED
    event_type: str
    raw_data: dict[str, Any]


@dataclass
class GatewayRefundResult:
    outcome: str  # done | failed | unknown
    gateway_refund_id: str | None = None


class MockPaymentAdapter:
    """Dev/staging mock payment gateway implementing Architecture §9.1 interface."""

    gateway_name = "mock"

    def create_payment(
        self,
        *,
        order_ref: str,
        amount: int,
        currency: str,
        return_url: str,
        expires_at: datetime,
    ) -> CreatePaymentResult:
        settings = get_settings()
        payment_url = (
            f"{settings.PUBLIC_WEB_URL}/dev/mock-pay?order_ref={order_ref}"
            if settings.APP_ENV == "dev"
            else None
        )
        return CreatePaymentResult(payment_url=payment_url, gateway_ref=f"MOCK-{order_ref}")

    def sign_webhook_bytes(self, raw_body: bytes) -> str:
        settings = get_settings()
        return hmac.new(
            settings.MOCK_GATEWAY_SECRET.encode("utf-8"),
            raw_body,
            hashlib.sha256,
        ).hexdigest()

    def verify_webhook(self, signature: str | None, raw_body: bytes) -> VerifiedWebhookPayload | None:
        if not signature:
            return None
        expected = self.sign_webhook_bytes(raw_body)
        if not hmac.compare_digest(signature.strip(), expected):
            return None
        data = json.loads(raw_body.decode("utf-8"))
        return VerifiedWebhookPayload(
            order_ref=str(data["order_ref"]),
            transaction_code=str(data["transaction_code"]),
            amount=int(data["amount"]),
            currency=str(data.get("currency", "VND")),
            status=str(data["status"]).upper(),
            event_type=str(data.get("event_type", f"payment.{str(data['status']).lower()}")),
            raw_data=data,
        )

    def refund(
        self,
        *,
        refund_request_id: str,
        payment_reference: str,
        amount: int,
        reason: str,
    ) -> GatewayRefundResult:
        # Support explicit test trigger via special prefix if needed
        if reason == "simulate_unknown" or payment_reference.startswith("UNKNOWN"):
            return GatewayRefundResult(outcome="unknown", gateway_refund_id=None)
        if payment_reference.startswith("FAIL"):
            return GatewayRefundResult(outcome="failed", gateway_refund_id=None)
        return GatewayRefundResult(
            outcome="done",
            gateway_refund_id=f"MRF-{uuid.uuid4().hex[:10].upper()}",
        )

    def query_refund(self, *, refund_request_id: str) -> GatewayRefundResult:
        return GatewayRefundResult(
            outcome="done",
            gateway_refund_id=f"MRF-Q-{refund_request_id[:8].upper()}",
        )


def get_payment_adapter() -> MockPaymentAdapter:
    return MockPaymentAdapter()
