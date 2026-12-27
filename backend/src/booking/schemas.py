from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator


class CompanionIn(BaseModel):
    name: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=32)


class CreateBookingRequest(BaseModel):
    tour_id: str = Field(min_length=1, max_length=64)
    slot_id: str = Field(min_length=1, max_length=64)
    guests: int = Field(ge=1, le=100)
    visitor_name: str = Field(max_length=255)
    visitor_cccd: str = Field(min_length=1, max_length=32)
    visitor_phone: str = Field(min_length=1, max_length=32)
    visitor_email: str | None = Field(default=None, max_length=255)
    selected_addon_ids: list[Annotated[str, Field(max_length=64)]] = Field(
        default_factory=list, max_length=20
    )
    companions: list[CompanionIn] = Field(default_factory=list, max_length=100)
    voucher_code: str | None = Field(default=None, max_length=30)
    special_requests: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _validate_companions_vs_guests(self) -> "CreateBookingRequest":
        max_companions = max(0, self.guests - 1)
        non_empty = sum(1 for c in self.companions if c.name.strip() or c.phone.strip())
        if len(self.companions) > self.guests or non_empty > max_companions:
            raise ValueError(
                f"Số người đi cùng tối đa cho đơn {self.guests} khách là {max_companions} người."
            )
        return self


class RescheduleRequest(BaseModel):
    new_slot_id: str = Field(min_length=1, max_length=64)


class CheckInRequest(BaseModel):
    token: str | None = Field(default=None, max_length=2048)
    code: str | None = Field(default=None, max_length=64)


class CompleteBookingRequest(BaseModel):
    artisan_notes: str | None = Field(default=None, max_length=1000)


class UpdateCraftStatusRequest(BaseModel):
    craft_status: Literal["none", "crafting", "ready_pickup", "shipped", "delivered"]
    craft_note: str | None = Field(default=None, max_length=1000)
