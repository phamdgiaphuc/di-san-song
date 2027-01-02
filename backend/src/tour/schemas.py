from pydantic import BaseModel, Field


class TourAddonIn(BaseModel):
    id: str | None = None
    name: str = Field(max_length=120)
    price: int
    description: str | None = Field(default=None, max_length=500)


class CreateTourRequest(BaseModel):
    title: str = Field(max_length=255)
    craft: str = Field(max_length=100)
    duration_minutes: int
    price_per_person: int  # Strict > 0 VND; validated with Vietnamese AppError in service
    max_capacity: int
    description: str = Field(max_length=4000)
    highlights: list[str] = Field(default_factory=list, max_length=20)
    image_url: str | None = None
    group_discount_min_guests: int | None = None
    group_discount_percent: int | None = None
    addons: list[TourAddonIn] = Field(default_factory=list, max_length=20)
    submit_for_review: bool = True


class UpdateTourRequest(BaseModel):
    title: str | None = Field(default=None, max_length=255)
    craft: str | None = Field(default=None, max_length=100)
    duration_minutes: int | None = None
    price_per_person: int | None = None
    max_capacity: int | None = None
    description: str | None = Field(default=None, max_length=4000)
    highlights: list[str] | None = Field(default=None, max_length=20)
    image_url: str | None = None
    group_discount_min_guests: int | None = None
    group_discount_percent: int | None = None
    addons: list[TourAddonIn] | None = Field(default=None, max_length=20)
    submit_for_review: bool = False


class CreateSlotRequest(BaseModel):
    tour_id: str
    date: str = Field(max_length=20)
    start_time: str = Field(max_length=10)
    capacity: int


class CreateRecurringSlotsRequest(BaseModel):
    tour_id: str
    start_date: str = Field(max_length=20)
    end_date: str = Field(max_length=20)
    weekdays: list[int]  # 0=Sun..6=Sat (JS getDay convention)
    start_time: str = Field(max_length=10)
    capacity: int


class UpdateSlotCapacityRequest(BaseModel):
    delta: int


class RescheduleSlotRequest(BaseModel):
    date: str = Field(max_length=20)
    start_time: str = Field(max_length=10)
    capacity: int | None = None


class UpdateProviderProfileRequest(BaseModel):
    description: str | None = None
