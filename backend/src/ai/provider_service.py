from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.common.errors import AppError
from src.passport.models import Review
from src.tour.models import Provider

from .client import call_structured
from .guard import clip, scrub
from .prompts import REVIEW_REPLY_SYSTEM, TOUR_DRAFT_SYSTEM


class TourDraftRequest(BaseModel):
    notes: str = Field(min_length=1, max_length=1000)
    craft: str = Field(min_length=1, max_length=100)
    duration_minutes: int | None = Field(default=None, ge=15, le=1440)
    max_guests: int | None = Field(default=None, ge=1, le=200)


class ItineraryItem(BaseModel):
    time: str
    activity: str


class TourDraftResponse(BaseModel):
    title: str
    short_description: str
    description: str
    itinerary: list[ItineraryItem] = Field(default_factory=list)
    highlights: list[str] = Field(default_factory=list)
    what_to_bring: list[str] = Field(default_factory=list)


class ReviewReplyRequest(BaseModel):
    review_id: str = Field(min_length=1, max_length=64)


class ReviewReplyResponse(BaseModel):
    suggestions: list[str]


def generate_tour_draft(
    db: Session,
    *,
    user_id: str,
    provider: Provider,
    req: TourDraftRequest,
) -> TourDraftResponse:
    safe_notes = scrub(clip(req.notes, 1000))
    safe_craft = scrub(clip(req.craft, 100))
    safe_village = scrub(clip(provider.business_name, 200))
    safe_addr = scrub(clip(f"{provider.address}, {provider.province}", 250))

    lines = [
        f"Xưởng / làng nghề: {safe_village}",
        f"Địa chỉ: {safe_addr}",
        f"Nghề thủ công: {safe_craft}",
    ]
    if req.duration_minutes:
        lines.append(f"Thời lượng dự kiến: {req.duration_minutes} phút")
    if req.max_guests:
        lines.append(f"Số khách tối đa: {req.max_guests}")
    lines.append(f"Ghi chú của nghệ nhân: {safe_notes}")

    user_content = (
        "Hãy soạn bản nháp nội dung tour trải nghiệm từ thông tin sau:\n"
        "<data>\n" + "\n".join(lines) + "\n</data>"
    )
    return call_structured(
        db,
        feature="provider_tour_draft",
        user_id=user_id,
        messages=[
            {"role": "system", "content": TOUR_DRAFT_SYSTEM},
            {"role": "user", "content": user_content},
        ],
        schema_model=TourDraftResponse,
        max_tokens=1200,
    )


def suggest_review_replies(
    db: Session,
    *,
    user_id: str,
    provider: Provider,
    review_id: str,
) -> ReviewReplyResponse:
    review = db.query(Review).filter(Review.id == review_id).first()
    if not review or review.provider_id != provider.id:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đánh giá.")

    safe_comment = scrub(clip(review.comment, 1000))
    safe_village = scrub(clip(provider.business_name, 200))
    user_content = (
        "Hãy gợi ý 3 câu phản hồi ngắn gọn, lịch sự bằng tiếng Việt cho đánh giá sau:\n"
        "<data>\n"
        f"Xưởng: {safe_village}\n"
        f"Số sao: {review.rating}/5\n"
        f"Nội dung đánh giá: {safe_comment}\n"
        "</data>"
    )
    result = call_structured(
        db,
        feature="provider_review_reply",
        user_id=user_id,
        messages=[
            {"role": "system", "content": REVIEW_REPLY_SYSTEM},
            {"role": "user", "content": user_content},
        ],
        schema_model=ReviewReplyResponse,
        max_tokens=600,
    )
    cleaned = [s.strip() for s in result.suggestions if isinstance(s, str) and s.strip()][:3]
    while len(cleaned) < 3:
        cleaned.append("Cảm ơn bạn đã ghé thăm và chia sẻ cảm nhận cùng xưởng!")
    return ReviewReplyResponse(suggestions=cleaned)
