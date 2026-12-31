from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    role: Literal["customer", "provider"] = "customer"
    name: str = Field(max_length=255)
    phone: str = Field(max_length=32)
    password: str = Field(max_length=128)
    email: str | None = Field(default=None, max_length=255)
    cccd: str | None = Field(default=None, max_length=32)
    # Provider registration fields
    craft: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=500)
    artisan_name: str | None = Field(default=None, max_length=255)


class LoginRequest(BaseModel):
    identifier: str = Field(max_length=255)
    password: str = Field(max_length=128)
    role: Literal["customer", "provider"] = "customer"


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=10)


class VerifyOtpRequest(BaseModel):
    user_id: str
    otp: str = Field(pattern=r"^\d{6}$")
    channel: Literal["email", "sms"] = "email"


class ResendOtpRequest(BaseModel):
    channel: Literal["email", "sms"] = "email"


class AdminLoginRequest(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(max_length=128)
    mfa_code: str | None = Field(default=None, max_length=12)


class AdminMfaVerifyRequest(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class AdminMfaDisableRequest(BaseModel):
    password: str = Field(max_length=128)
    code: str = Field(pattern=r"^\d{6}$")


class UserProfileOut(BaseModel):
    id: str
    email: str
    phone: str | None
    full_name: str
    cccd: str | None
    roles: list[str]
    provider_id: str | None = None
    status: str
    email_verified: bool
    created_at: str
