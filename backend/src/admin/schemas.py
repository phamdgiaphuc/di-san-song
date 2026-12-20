"""Request bodies for the admin API."""

from typing import Any, Literal
from pydantic import BaseModel, Field


class ProviderVerifyBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None
    commission_rate: int | None = Field(default=None, ge=0, le=50)


class TourModerateBody(BaseModel):
    action: Literal["publish", "reject", "suspend", "reinstate", "archive"]
    notes: str | None = None


class UserActionBody(BaseModel):
    action: Literal["lock", "unlock", "delete"]
    reason: str | None = None


class ConfirmPaymentBody(BaseModel):
    note: str | None = None
    allow_expired_override: bool = False


class RefundDecideBody(BaseModel):
    action: Literal["approve", "reject"]
    preview_token: str | None = None
    notes: str | None = None


class RefundReconcileBody(BaseModel):
    outcome: Literal["done", "failed"]
    gateway_refund_id: str | None = None
    reason: str = Field(min_length=2)


class RefundRetryBody(BaseModel):
    reason: str = Field(min_length=2)


class ConfigUpdateBody(BaseModel):
    key: str
    value: Any
    reason: str = Field(min_length=2)


class RefundPolicyItem(BaseModel):
    hours_before: int = Field(ge=0)
    refund_percent: int = Field(ge=0, le=100)
    description: str | None = None


class UpdatePoliciesBody(BaseModel):
    policies: list[RefundPolicyItem] = Field(min_length=1)


class TourRevisionReviewBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None


class TourDeleteBody(BaseModel):
    confirm_title: str | None = None
    reason: str | None = None
