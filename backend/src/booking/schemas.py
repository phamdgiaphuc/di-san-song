from typing import Literal

from pydantic import BaseModel, Field


class CompanionIn(BaseModel):
    name: str = ""
    phone: str = ""


class CreateBookingRequest(BaseModel):
    tour_id: str
    slot_id: str
    guests: int = Field(gt=0, le=50)
    visitor_name: str = Field(min_length=2, max_length=255)
    visitor_cccd: str = Field(min_length=12, max_length=20)
    visitor_phone: str = Field(min_length=9, max_length=20)
    visitor_email: str | None = None
    selected_addon_ids: list[str] = Field(default_factory=list)
    companions: list[CompanionIn] = Field(default_factory=list)
    voucher_code: str | None = None
    special_requests: str | None = None


class RescheduleRequest(BaseModel):
    new_slot_id: str


class CheckInRequest(BaseModel):
    token: str | None = None
    code: str | None = None


class CompleteBookingRequest(BaseModel):
    artisan_notes: str | None = None


class UpdateCraftStatusRequest(BaseModel):
    craft_status: Literal["none", "crafting", "ready_pickup", "shipped", "delivered"]
    craft_note: str | None = None
