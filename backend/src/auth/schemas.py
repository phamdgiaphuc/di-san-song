from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    role: Literal["customer", "provider"] = "customer"
    name: str = Field(min_length=2, max_length=255)
    phone: str = Field(min_length=9, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    email: EmailStr | None = None
    cccd: str | None = None
    # Provider registration fields
    craft: str | None = None
    address: str | None = None
    artisan_name: str | None = None


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=10)


class VerifyOtpRequest(BaseModel):
    user_id: str
    otp: str = Field(pattern=r"^\d{6}$")
    channel: Literal["email", "sms"] = "email"


class ResendOtpRequest(BaseModel):
    channel: Literal["email", "sms"] = "email"


class AdminLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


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
