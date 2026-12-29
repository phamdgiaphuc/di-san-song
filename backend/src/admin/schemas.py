"""Request bodies for the admin API."""

from typing import Any, Literal
from pydantic import BaseModel, Field


class ProviderVerifyBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None
    commission_rate: int | None = None


class TourModerateBody(BaseModel):
    action: Literal["publish", "reject", "suspend", "reinstate", "archive"]
    notes: str | None = None


class UserActionBody(BaseModel):
    action: Literal["lock", "unlock", "delete"]
    reason: str | None = None


class ConfirmPaymentBody(BaseModel):
    note: str | None = None


class CleanupUnpaidBookingsBody(BaseModel):
    older_than_hours: int = Field(default=24, ge=24, le=720)


class RefundDecideBody(BaseModel):
    action: Literal["approve", "reject"]
    preview_token: str | None = None
    notes: str | None = None


class RefundReconcileBody(BaseModel):
    outcome: Literal["done", "failed"]
    gateway_refund_id: str | None = None
    reason: str = Field(max_length=500)


class RefundRetryBody(BaseModel):
    reason: str = Field(max_length=500)


class ConfigUpdateBody(BaseModel):
    key: str
    value: Any
    reason: str = Field(max_length=500)


class RefundPolicyItem(BaseModel):
    hours_before: int
    refund_percent: int
    description: str | None = None


class UpdatePoliciesBody(BaseModel):
    policies: list[RefundPolicyItem]


class TourRevisionReviewBody(BaseModel):
    action: Literal["approve", "reject"]
    notes: str | None = None


class TourDeleteBody(BaseModel):
    confirm_title: str | None = None
    reason: str | None = None
