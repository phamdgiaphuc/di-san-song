from pydantic import BaseModel, Field


class TourAddonIn(BaseModel):
    id: str | None = None
    name: str = Field(min_length=1, max_length=120)
    price: int = Field(ge=0)
    description: str | None = None


class CreateTourRequest(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    craft: str = Field(min_length=1, max_length=100)
    duration_minutes: int = Field(gt=0, le=720)
    price_per_person: int = Field(gt=0)  # Strict > 0 VND; no silent 200,000 fallback
    max_capacity: int = Field(gt=0, le=100)
    description: str = Field(min_length=5, max_length=4000)
    highlights: list[str] = Field(default_factory=list)
    image_url: str | None = None
    group_discount_min_guests: int | None = Field(default=None, ge=2, le=50)
    group_discount_percent: int | None = Field(default=None, ge=1, le=50)
    addons: list[TourAddonIn] = Field(default_factory=list)
    submit_for_review: bool = True


class UpdateTourRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=255)
    craft: str | None = Field(default=None, min_length=1, max_length=100)
    duration_minutes: int | None = Field(default=None, gt=0, le=720)
    price_per_person: int | None = Field(default=None, gt=0)
    max_capacity: int | None = Field(default=None, gt=0, le=100)
    description: str | None = Field(default=None, min_length=5, max_length=4000)
    highlights: list[str] | None = None
    image_url: str | None = None
    group_discount_min_guests: int | None = Field(default=None, ge=2, le=50)
    group_discount_percent: int | None = Field(default=None, ge=1, le=50)
    addons: list[TourAddonIn] | None = None
    submit_for_review: bool = False


class CreateSlotRequest(BaseModel):
    tour_id: str
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    capacity: int = Field(gt=0, le=100)


class CreateRecurringSlotsRequest(BaseModel):
    tour_id: str
    start_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    weekdays: list[int] = Field(min_length=1)  # 0=Sun..6=Sat (JS getDay convention)
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    capacity: int = Field(gt=0, le=100)


class UpdateSlotCapacityRequest(BaseModel):
    delta: int
