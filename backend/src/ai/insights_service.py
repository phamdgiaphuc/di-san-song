from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.common.config import get_settings
from src.common.errors import AppError
from src.passport.models import PassportStamp
from src.passport.service import list_public_reviews

from . import vector_store
from .client import call_structured
from .guard import cache_get, cache_set, clip, ensure_enabled, scrub
from .prompts import REVIEW_SUMMARY_SYSTEM
from .search import get_eligible_public_tours

REVIEW_SUMMARY_TTL_SECONDS = 7 * 86_400
MIN_REVIEWS_FOR_SUMMARY = 3


class ReviewSummaryPayload(BaseModel):
    summary: str
    pros: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


def get_tour_review_summary(
    db: Session,
    *,
    tour_id: str,
    user_id: str | None = None,
) -> dict[str, Any]:
    ensure_enabled()
    eligible_ids = {t.id for t, _ in get_eligible_public_tours(db)}
    if tour_id not in eligible_ids:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm.")

    reviews = list_public_reviews(db, tour_id=tour_id)
    count = len(reviews)
    if count < MIN_REVIEWS_FOR_SUMMARY:
        return {
            "available": False,
            "review_count": count,
            "summary": None,
            "pros": [],
            "notes": [],
            "cached": False,
        }

    ckey = f"review_summary:{tour_id}:{count}"
    cached = cache_get(db, ckey)
    if isinstance(cached, dict) and cached.get("summary"):
        return {
            "available": True,
            "review_count": count,
            "summary": cached.get("summary"),
            "pros": cached.get("pros", []),
            "notes": cached.get("notes", []),
            "cached": True,
        }

    lines = [
        f"- ({r['rating']}/5) {scrub(clip(r['comment'], 300))}"
        for r in reviews[:30]
    ]
    user_content = (
        f"Tóm tắt {len(lines)} đánh giá công khai sau đây:\n"
        "<data>\n" + "\n".join(lines) + "\n</data>"
    )
    parsed = call_structured(
        db,
        feature="review_summary",
        user_id=user_id,
        messages=[
            {"role": "system", "content": REVIEW_SUMMARY_SYSTEM},
            {"role": "user", "content": user_content},
        ],
        schema_model=ReviewSummaryPayload,
        max_tokens=500,
    )
    payload = {
        "summary": parsed.summary.strip(),
        "pros": [p.strip() for p in parsed.pros if p.strip()][:4],
        "notes": [n.strip() for n in parsed.notes if n.strip()][:3],
    }
    cache_set(db, ckey, "review_summary", payload, REVIEW_SUMMARY_TTL_SECONDS)
    return {
        "available": True,
        "review_count": count,
        **payload,
        "cached": False,
    }


def get_passport_recommendations(
    db: Session,
    *,
    user_id: str,
    limit: int = 4,
) -> dict[str, Any]:
    ensure_enabled()
    stamps = db.query(PassportStamp).filter(PassportStamp.user_id == user_id).all()
    experienced_ids = list({s.tour_id for s in stamps if s.tour_id})
    if not experienced_ids:
        return {"tour_ids": [], "scores": []}

    model = get_settings().AI_EMBED_MODEL
    vecs = vector_store.get_tour_vectors(db, experienced_ids, model=model)
    if not vecs:
        vecs = vector_store.get_tour_vectors(db, experienced_ids)
    if not vecs:
        return {"tour_ids": [], "scores": []}

    dim = len(vecs[0])
    compatible = [v for v in vecs if len(v) == dim]
    if not compatible:
        return {"tour_ids": [], "scores": []}
    avg_vec = [sum(v[i] for v in compatible) / len(compatible) for i in range(dim)]

    experienced_set = set(experienced_ids)
    candidate_ids = {
        t.id for t, _ in get_eligible_public_tours(db) if t.id not in experienced_set
    }
    if not candidate_ids:
        return {"tour_ids": [], "scores": []}

    matches = vector_store.nearest(
        db,
        avg_vec,
        k=limit,
        allowed_tour_ids=candidate_ids,
        model=model,
    )
    if not matches:
        matches = vector_store.nearest(
            db,
            avg_vec,
            k=limit,
            allowed_tour_ids=candidate_ids,
        )
    return {
        "tour_ids": [tid for tid, _ in matches],
        "scores": [{"tour_id": tid, "score": round(sc, 4)} for tid, sc in matches],
    }
