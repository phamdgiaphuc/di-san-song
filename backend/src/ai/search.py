import hashlib
import logging
from typing import Any

import anyio
from sqlalchemy.orm import Session

from src.auth.models import User
from src.common import db as db_mod
from src.common.config import get_settings
from src.tour.models import Provider, Tour
from src.tour.service import strip_accents

from . import vector_store
from .client import acall_embeddings, call_embeddings
from .guard import AIUnavailable, cache_get, cache_set, clip, ensure_enabled, scrub
from .models import TourEmbedding, ensure_ai_schema

logger = logging.getLogger(__name__)

SEARCH_CACHE_TTL_SECONDS = 86_400


def get_eligible_public_tours(db: Session) -> list[tuple[Tour, Provider]]:
    """Return (Tour, Provider) matching the exact public filter used by /api/v1/bootstrap."""
    rows = (
        db.query(Tour, Provider)
        .join(Provider, Provider.id == Tour.provider_id)
        .join(User, User.id == Provider.user_id)
        .filter(
            Provider.verification_status == "approved",
            Provider.is_active.is_(True),
            User.status == "active",
            User.deleted_at.is_(None),
            Tour.status == "published",
            Tour.is_active.is_(True),
        )
        .order_by(Tour.created_at.desc())
        .all()
    )
    return [(t, p) for t, p in rows]


def build_tour_embed_text(tour: Tour, provider: Provider) -> str:
    highlights = "; ".join(h for h in (tour.highlights or []) if isinstance(h, str))
    parts = [
        f"Tiêu đề: {tour.title}",
        f"Nghề thủ công: {tour.craft}",
        f"Làng nghề: {provider.business_name}",
        f"Địa điểm: {provider.address}, {provider.province}",
        f"Mô tả: {clip(tour.description, 1500)}",
    ]
    if highlights:
        parts.append(f"Điểm nổi bật: {clip(highlights, 500)}")
    return scrub("\n".join(parts))


def compute_tour_content_hash(tour: Tour, provider: Provider) -> str:
    raw = build_tour_embed_text(tour, provider)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def refresh_tour_embeddings(db: Session, limit: int = 50) -> int:
    """Embed published eligible tours whose content_hash or model changed. Returns refreshed count."""
    ensure_ai_schema(db.get_bind())
    s = get_settings()
    if not s.AI_ENABLED:
        return 0
    eligible = get_eligible_public_tours(db)
    if not eligible:
        return 0

    existing_rows = {
        r.tour_id: r
        for r in db.query(TourEmbedding)
        .filter(TourEmbedding.tour_id.in_([t.id for t, _ in eligible]))
        .all()
    }

    stale: list[tuple[Tour, Provider, str, str]] = []
    for tour, provider in eligible:
        text_body = build_tour_embed_text(tour, provider)
        chash = hashlib.sha256(text_body.encode("utf-8")).hexdigest()
        existing = existing_rows.get(tour.id)
        if existing is None or existing.content_hash != chash or existing.model != s.AI_EMBED_MODEL:
            stale.append((tour, provider, text_body, chash))
        if len(stale) >= limit:
            break

    if not stale:
        return 0

    vectors = call_embeddings(
        db,
        feature="tour_embeddings",
        user_id=None,
        inputs=[item[2] for item in stale],
    )
    if len(vectors) != len(stale):
        logger.warning(
            "Embedding batch size mismatch: expected %d got %d", len(stale), len(vectors)
        )
        count = min(len(vectors), len(stale))
    else:
        count = len(stale)

    for idx in range(count):
        tour, _provider, _text_body, chash = stale[idx]
        vector_store.upsert(
            db,
            tour_id=tour.id,
            model=s.AI_EMBED_MODEL,
            content_hash=chash,
            vector=vectors[idx],
        )
    db.commit()
    return count


def _filter_eligible(
    eligible: list[tuple[Tour, Provider]],
    *,
    craft: str | None = None,
    max_price: int | None = None,
) -> list[tuple[Tour, Provider]]:
    out = eligible
    if craft and craft.strip() and craft.strip() != "Tất cả":
        target = strip_accents(craft.strip())
        out = [(t, p) for t, p in out if target in strip_accents(t.craft)]
    if max_price is not None and max_price > 0:
        out = [(t, p) for t, p in out if t.price_per_person <= max_price]
    return out


def keyword_search_tours(
    eligible: list[tuple[Tour, Provider]],
    q: str,
    *,
    limit: int = 8,
    craft: str | None = None,
    max_price: int | None = None,
) -> list[dict[str, Any]]:
    candidates = _filter_eligible(eligible, craft=craft, max_price=max_price)
    if not candidates:
        return []
    cleaned = clip(q, 500)
    if not cleaned:
        return [{"tour_id": t.id, "score": 0.0} for t, _ in candidates[:limit]]

    needle = strip_accents(cleaned)
    tokens = [tok for tok in needle.replace(",", " ").replace(".", " ").split() if len(tok) >= 2]
    scored: list[tuple[str, float]] = []
    for tour, provider in candidates:
        highlights = " ".join(h for h in (tour.highlights or []) if isinstance(h, str))
        haystack = strip_accents(
            f"{tour.title} {tour.craft} {tour.description} {highlights} "
            f"{provider.business_name} {provider.address} {provider.province}"
        )
        title_norm = strip_accents(f"{tour.title} {tour.craft}")
        score = 0.0
        if needle in haystack:
            score += 2.0
        if needle in title_norm:
            score += 2.0
        for tok in tokens:
            if tok in title_norm:
                score += 1.0
            elif tok in haystack:
                score += 0.4
        if score > 0:
            scored.append((tour.id, round(score, 4)))

    scored.sort(key=lambda item: item[1], reverse=True)
    return [{"tour_id": tid, "score": sc} for tid, sc in scored[:limit]]


def _query_cache_key(model: str, normalized_q: str) -> str:
    digest = hashlib.sha256(f"{model}:{normalized_q}".encode("utf-8")).hexdigest()
    return f"qembed:{digest}"


def semantic_search_tours(
    db: Session,
    q: str,
    *,
    limit: int = 8,
    user_id: str | None = None,
    craft: str | None = None,
    max_price: int | None = None,
) -> dict[str, Any]:
    ensure_enabled()
    s = get_settings()
    eligible = _filter_eligible(get_eligible_public_tours(db), craft=craft, max_price=max_price)
    cleaned_q = clip(q, 500)
    if not cleaned_q:
        return {
            "mode": "keyword",
            "results": [{"tour_id": t.id, "score": 0.0} for t, _ in eligible[:limit]],
        }
    if not eligible:
        return {"mode": "semantic", "results": []}

    norm_q = " ".join(strip_accents(cleaned_q).split())
    ckey = _query_cache_key(s.AI_EMBED_MODEL, norm_q)
    cached_vec = cache_get(db, ckey)
    try:
        if isinstance(cached_vec, list) and cached_vec:
            q_vec = [float(x) for x in cached_vec]
        else:
            vectors = call_embeddings(
                db,
                feature="search",
                user_id=user_id,
                inputs=[scrub(cleaned_q)],
            )
            if not vectors or not vectors[0]:
                raise AIUnavailable()
            q_vec = vectors[0]
            cache_set(db, ckey, "search", q_vec, SEARCH_CACHE_TTL_SECONDS)
    except Exception as exc:
        logger.warning("Semantic search embedding failed; falling back to keyword search: %s", exc)
        return {
            "mode": "keyword",
            "results": keyword_search_tours(eligible, cleaned_q, limit=limit),
        }

    allowed_ids = {t.id for t, _ in eligible}
    matches = vector_store.nearest(
        db,
        q_vec,
        k=limit,
        allowed_tour_ids=allowed_ids,
        model=s.AI_EMBED_MODEL,
    )
    if not matches:
        return {
            "mode": "keyword",
            "results": keyword_search_tours(eligible, cleaned_q, limit=limit),
        }

    return {
        "mode": "semantic",
        "results": [{"tour_id": tid, "score": round(sc, 4)} for tid, sc in matches],
    }


async def asemantic_search_tours(
    read_db: Session | None,
    q: str,
    *,
    limit: int = 8,
    user_id: str | None = None,
    craft: str | None = None,
    max_price: int | None = None,
) -> dict[str, Any]:
    """Async non-blocking semantic search using read_db for reads & short-lived primary for cache/usage writes."""
    ensure_enabled()
    s = get_settings()

    def _prepare():
        def _do(sess: Session):
            elig = _filter_eligible(
                get_eligible_public_tours(sess), craft=craft, max_price=max_price
            )
            cleaned = clip(q, 500)
            if not cleaned or not elig:
                return elig, cleaned, None, None
            norm_q = " ".join(strip_accents(cleaned).split())
            ckey = _query_cache_key(s.AI_EMBED_MODEL, norm_q)
            cached = cache_get(sess, ckey)
            return elig, cleaned, ckey, cached

        if read_db is not None:
            return _do(read_db)
        read_factory = db_mod._ensure_read_session_factory() or db_mod.SessionLocal
        with read_factory() as rdb:
            return _do(rdb)

    eligible, cleaned_q, ckey, cached_vec = await anyio.to_thread.run_sync(_prepare)
    if not cleaned_q:
        return {
            "mode": "keyword",
            "results": [{"tour_id": t.id, "score": 0.0} for t, _ in eligible[:limit]],
        }
    if not eligible:
        return {"mode": "semantic", "results": []}

    try:
        if isinstance(cached_vec, list) and cached_vec:
            q_vec = [float(x) for x in cached_vec]
        else:
            vectors = await acall_embeddings(
                None,
                feature="search",
                user_id=user_id,
                inputs=[scrub(cleaned_q)],
                use_fresh_usage_session=True,
            )
            if not vectors or not vectors[0]:
                raise AIUnavailable()
            q_vec = vectors[0]

            def _save_cache() -> None:
                with db_mod.SessionLocal() as wdb:
                    cache_set(wdb, ckey, "search", q_vec, SEARCH_CACHE_TTL_SECONDS)

            try:
                await anyio.to_thread.run_sync(_save_cache)
            except Exception as cache_exc:
                logger.debug("search embedding cache write skipped: %s", cache_exc)
    except Exception as exc:
        logger.warning("Semantic search embedding failed; falling back to keyword search: %s", exc)
        return {
            "mode": "keyword",
            "results": keyword_search_tours(eligible, cleaned_q, limit=limit),
        }

    allowed_ids = {t.id for t, _ in eligible}

    def _nearest():
        if read_db is not None:
            return vector_store.nearest(
                read_db,
                q_vec,
                k=limit,
                allowed_tour_ids=allowed_ids,
                model=s.AI_EMBED_MODEL,
            )
        read_factory = db_mod._ensure_read_session_factory() or db_mod.SessionLocal
        with read_factory() as rdb:
            return vector_store.nearest(
                rdb,
                q_vec,
                k=limit,
                allowed_tour_ids=allowed_ids,
                model=s.AI_EMBED_MODEL,
            )

    matches = await anyio.to_thread.run_sync(_nearest)
    if not matches:
        return {
            "mode": "keyword",
            "results": keyword_search_tours(eligible, cleaned_q, limit=limit),
        }

    return {
        "mode": "semantic",
        "results": [{"tour_id": tid, "score": round(sc, 4)} for tid, sc in matches],
    }
