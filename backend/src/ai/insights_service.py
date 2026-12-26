import asyncio
import logging
from typing import Any

import anyio
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.auth.models import User
from src.common import db as db_mod
from src.common.config import get_settings
from src.common.errors import AppError
from src.passport.models import PassportStamp
from src.passport.service import list_public_reviews
from src.tour.models import Provider, Tour

from . import vector_store
from .client import acall_structured, call_structured
from .guard import (
    cache_get,
    cache_set,
    clip,
    ensure_enabled,
    scrub,
    untrusted_data_notice,
    wrap_untrusted_data,
)
from .prompts import REVIEW_SUMMARY_SYSTEM
from .search import get_eligible_public_tours

logger = logging.getLogger(__name__)

REVIEW_SUMMARY_TTL_SECONDS = 7 * 86_400
MIN_REVIEWS_FOR_SUMMARY = 3
_SUMMARY_FLIGHTS: dict[str, asyncio.Future[dict[str, Any]]] = {}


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
    data_tag, wrapped = wrap_untrusted_data("\n".join(lines))
    user_content = (
        f"Tóm tắt {len(lines)} đánh giá công khai sau đây {untrusted_data_notice(data_tag)}:\n"
        f"{wrapped}"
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


def _is_tour_public_eligible(db: Session, tour_id: str) -> bool:
    return (
        db.query(Tour.id)
        .join(Provider, Provider.id == Tour.provider_id)
        .join(User, User.id == Provider.user_id)
        .filter(
            Tour.id == tour_id,
            Provider.verification_status == "approved",
            Provider.is_active.is_(True),
            User.status == "active",
            User.deleted_at.is_(None),
            Tour.status == "published",
            Tour.is_active.is_(True),
        )
        .first()
        is not None
    )


async def aget_tour_review_summary(
    read_db: Session | None = None,
    *,
    tour_id: str,
    user_id: str | None = None,
) -> dict[str, Any]:
    """Async singleflight review summary using short-lived read sessions so no pool conn waits on LLM I/O."""
    ensure_enabled()

    def _load_meta():
        def _do(sess: Session):
            if not _is_tour_public_eligible(sess, tour_id):
                raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm.")
            reviews = list_public_reviews(sess, tour_id=tour_id)
            count = len(reviews)
            if count < MIN_REVIEWS_FOR_SUMMARY:
                return reviews, count, None, None
            ckey = f"review_summary:{tour_id}:{count}"
            cached = cache_get(sess, ckey)
            return reviews, count, ckey, cached

        if read_db is not None:
            return _do(read_db)
        with db_mod.open_read_session() as rdb:
            return _do(rdb)

    reviews, count, ckey, cached = await anyio.to_thread.run_sync(_load_meta)
    if count < MIN_REVIEWS_FOR_SUMMARY:
        return {
            "available": False,
            "review_count": count,
            "summary": None,
            "pros": [],
            "notes": [],
            "cached": False,
        }
    if isinstance(cached, dict) and cached.get("summary"):
        return {
            "available": True,
            "review_count": count,
            "summary": cached.get("summary"),
            "pros": cached.get("pros", []),
            "notes": cached.get("notes", []),
            "cached": True,
        }

    # Singleflight coalescing prevents LLM stampedes when a new review invalidates the cache key.
    loop = asyncio.get_running_loop()
    existing_flight = _SUMMARY_FLIGHTS.get(ckey)
    if existing_flight is not None:
        shared_payload = await asyncio.shield(existing_flight)
        return {
            "available": True,
            "review_count": count,
            **shared_payload,
            "cached": True,
        }

    flight: asyncio.Future[dict[str, Any]] = loop.create_future()
    _SUMMARY_FLIGHTS[ckey] = flight
    try:
        lines = [
            f"- ({r['rating']}/5) {scrub(clip(r['comment'], 300))}"
            for r in reviews[:30]
        ]
        data_tag, wrapped = wrap_untrusted_data("\n".join(lines))
        user_content = (
            f"Tóm tắt {len(lines)} đánh giá công khai sau đây {untrusted_data_notice(data_tag)}:\n"
            f"{wrapped}"
        )
        parsed = await acall_structured(
            None,
            feature="review_summary",
            user_id=user_id,
            messages=[
                {"role": "system", "content": REVIEW_SUMMARY_SYSTEM},
                {"role": "user", "content": user_content},
            ],
            schema_model=ReviewSummaryPayload,
            max_tokens=500,
            use_fresh_usage_session=True,
        )
        payload = {
            "summary": parsed.summary.strip(),
            "pros": [p.strip() for p in parsed.pros if p.strip()][:4],
            "notes": [n.strip() for n in parsed.notes if n.strip()][:3],
        }

        def _persist_cache() -> None:
            with db_mod.SessionLocal() as wdb:
                cache_set(wdb, ckey, "review_summary", payload, REVIEW_SUMMARY_TTL_SECONDS)

        try:
            await anyio.to_thread.run_sync(_persist_cache)
        except Exception as cache_exc:
            logger.debug("review_summary cache write skipped: %s", cache_exc)

        if not flight.done():
            flight.set_result(payload)
        return {
            "available": True,
            "review_count": count,
            **payload,
            "cached": False,
        }
    except BaseException as exc:
        if not flight.done():
            flight.set_exception(exc)
        raise
    finally:
        if _SUMMARY_FLIGHTS.get(ckey) is flight:
            _SUMMARY_FLIGHTS.pop(ckey, None)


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


async def aget_passport_recommendations(
    read_db: Session | None = None,
    *,
    user_id: str,
    limit: int = 4,
) -> dict[str, Any]:
    def _run() -> dict[str, Any]:
        if read_db is not None:
            return get_passport_recommendations(read_db, user_id=user_id, limit=limit)
        with db_mod.open_read_session() as rdb:
            return get_passport_recommendations(rdb, user_id=user_id, limit=limit)

    return await anyio.to_thread.run_sync(_run)
