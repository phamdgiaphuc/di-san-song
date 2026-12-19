from collections import defaultdict
from datetime import datetime, time, timedelta, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.common.config import get_settings
from src.common.errors import AppError
from src.common.time_utils import VN_TZ, ensure_utc, get_vn_today
from src.tour.models import Provider, Tour

from .client import call_structured
from .guard import clip, scrub
from .models import AiUsage
from .prompts import ADMIN_MODERATION_SYSTEM


class TourModerationHints(BaseModel):
    summary: str
    risk_level: Literal["low", "medium", "high"] = "low"
    warnings: list[str] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)


def get_ai_usage_stats(db: Session, days: int = 14) -> dict[str, Any]:
    s = get_settings()
    today_vn = get_vn_today()
    start_vn = datetime.combine(today_vn - timedelta(days=days - 1), time.min, tzinfo=VN_TZ)
    start_utc = start_vn.astimezone(timezone.utc)
    today_start_utc = datetime.combine(today_vn, time.min, tzinfo=VN_TZ).astimezone(timezone.utc)

    rows = (
        db.query(AiUsage)
        .filter(AiUsage.created_at >= start_utc)
        .order_by(AiUsage.created_at.asc())
        .all()
    )

    by_day_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"requests": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    )
    by_feature_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"requests": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    )
    today_tokens = 0
    total_requests = 0
    total_tokens = 0

    for r in rows:
        dt_utc = ensure_utc(r.created_at)
        day_str = dt_utc.astimezone(VN_TZ).date().isoformat()
        in_t = int(r.input_tokens or 0)
        out_t = int(r.output_tokens or 0)
        tot = in_t + out_t
        total_requests += 1
        total_tokens += tot
        if dt_utc >= today_start_utc:
            today_tokens += tot

        d_bucket = by_day_map[day_str]
        d_bucket["requests"] += 1
        d_bucket["input_tokens"] += in_t
        d_bucket["output_tokens"] += out_t
        d_bucket["total_tokens"] += tot

        f_bucket = by_feature_map[r.feature]
        f_bucket["requests"] += 1
        f_bucket["input_tokens"] += in_t
        f_bucket["output_tokens"] += out_t
        f_bucket["total_tokens"] += tot

    by_day = [{"date": k, **by_day_map[k]} for k in sorted(by_day_map.keys())]
    by_feature = sorted(
        [{"feature": k, **v} for k, v in by_feature_map.items()],
        key=lambda item: item["total_tokens"],
        reverse=True,
    )

    return {
        "ai_enabled": s.AI_ENABLED,
        "days": days,
        "today_tokens": today_tokens,
        "global_daily_limit": s.AI_GLOBAL_DAILY_TOKEN_LIMIT,
        "per_user_daily_limit": s.AI_DAILY_TOKEN_LIMIT_PER_USER,
        "total_requests": total_requests,
        "total_tokens": total_tokens,
        "by_day": by_day,
        "by_feature": by_feature,
    }


def review_tour_for_moderation(
    db: Session,
    *,
    admin_id: str,
    tour_id: str,
) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()

    highlights = "; ".join(h for h in (tour.highlights or []) if isinstance(h, str))
    user_content = (
        "Hãy rà soát chất lượng và rủi ro nội dung cho tour sau:\n"
        "<data>\n"
        f"Tiêu đề: {scrub(clip(tour.title, 250))}\n"
        f"Làng nghề: {scrub(clip(provider.business_name if provider else '', 200))}\n"
        f"Nghề: {scrub(clip(tour.craft, 100))}\n"
        f"Giá: {tour.price_per_person} VND / khách\n"
        f"Thời lượng: {tour.duration_minutes} phút\n"
        f"Sức chứa tối đa: {tour.max_capacity}\n"
        f"Mô tả: {scrub(clip(tour.description, 1500))}\n"
        f"Điểm nổi bật: {scrub(clip(highlights, 600))}\n"
        "</data>"
    )
    hints = call_structured(
        db,
        feature="admin_tour_review",
        user_id=admin_id,
        messages=[
            {"role": "system", "content": ADMIN_MODERATION_SYSTEM},
            {"role": "user", "content": user_content},
        ],
        schema_model=TourModerationHints,
        max_tokens=600,
    )
    return {
        "tour_id": tour.id,
        "summary": hints.summary,
        "risk_level": hints.risk_level,
        "warnings": hints.warnings,
        "suggestions": hints.suggestions,
    }
