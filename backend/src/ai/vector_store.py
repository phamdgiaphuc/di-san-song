import logging
import math
from collections.abc import Iterable

from sqlalchemy import text
from sqlalchemy.orm import Session

from src.common.time_utils import utc_now

from .models import TourEmbedding

logger = logging.getLogger(__name__)
_pgvector_column_cache: dict[int, bool] = {}


def reset_pgvector_cache() -> None:
    _pgvector_column_cache.clear()


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for x, y in zip(a, b):
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    denom = math.sqrt(norm_a) * math.sqrt(norm_b)
    if denom == 0.0:
        return 0.0
    return dot / denom


def _vector_literal(vec: list[float]) -> str:
    safe_parts: list[str] = []
    for x in vec:
        fx = float(x)
        if not math.isfinite(fx):
            raise ValueError("Non-finite vector component")
        safe_parts.append(f"{fx:.8f}")
    return "[" + ",".join(safe_parts) + "]"


def has_pgvector_column(db: Session) -> bool:
    try:
        bind = db.get_bind()
        if bind is None or bind.dialect.name != "postgresql":
            return False
        eid = id(bind)
        cached = _pgvector_column_cache.get(eid)
        if cached is not None:
            return cached
        row = db.execute(
            text(
                """
                SELECT 1
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'tour_embeddings'
                  AND column_name = 'embedding_vec'
                LIMIT 1
                """
            )
        ).first()
        exists = row is not None
        _pgvector_column_cache[eid] = exists
        return exists
    except Exception:
        return False


_has_pgvector_column = has_pgvector_column


def upsert(
    db: Session,
    *,
    tour_id: str,
    model: str,
    content_hash: str,
    vector: list[float],
) -> None:
    now = utc_now()
    row = db.query(TourEmbedding).filter(TourEmbedding.tour_id == tour_id).first()
    if row is None:
        row = TourEmbedding(
            tour_id=tour_id,
            model=model,
            content_hash=content_hash,
            embedding=[float(x) for x in vector],
            updated_at=now,
        )
        db.add(row)
    else:
        row.model = model
        row.content_hash = content_hash
        row.embedding = [float(x) for x in vector]
        row.updated_at = now
    db.flush()

    if _has_pgvector_column(db):
        try:
            with db.begin_nested():
                db.execute(
                    text(
                        "UPDATE tour_embeddings SET embedding_vec = CAST(:vec AS vector) WHERE tour_id = :tid"
                    ),
                    {"vec": _vector_literal(vector), "tid": tour_id},
                )
        except Exception as exc:
            logger.warning("Failed to sync pgvector column for tour %s: %s", tour_id, exc)


def nearest(
    db: Session,
    query_vec: list[float],
    k: int,
    allowed_tour_ids: Iterable[str],
    *,
    model: str | None = None,
) -> list[tuple[str, float]]:
    allowed = list({tid for tid in allowed_tour_ids if tid})
    if not allowed or not query_vec or k <= 0:
        return []

    if _has_pgvector_column(db):
        try:
            params: dict[str, object] = {
                "q": _vector_literal(query_vec),
                "ids": allowed,
                "k": int(k),
            }
            model_clause = ""
            if model:
                model_clause = "AND model = :model"
                params["model"] = model
            with db.begin_nested():
                rows = db.execute(
                    text(
                        f"""
                        SELECT tour_id, (1.0 - (embedding_vec <=> CAST(:q AS vector))) AS score
                        FROM tour_embeddings
                        WHERE tour_id = ANY(:ids)
                          AND embedding_vec IS NOT NULL
                          {model_clause}
                        ORDER BY embedding_vec <=> CAST(:q AS vector)
                        LIMIT :k
                        """
                    ),
                    params,
                ).fetchall()
            if rows:
                return [(str(r[0]), float(r[1])) for r in rows]
        except Exception as exc:
            logger.warning("pgvector nearest failed, falling back to Python cosine: %s", exc)

    q = db.query(TourEmbedding).filter(TourEmbedding.tour_id.in_(allowed))
    if model:
        q = q.filter(TourEmbedding.model == model)
    rows = q.all()
    scored = [
        (r.tour_id, cosine_similarity(query_vec, r.embedding))
        for r in rows
        if isinstance(r.embedding, list) and len(r.embedding) == len(query_vec)
    ]
    scored.sort(key=lambda item: item[1], reverse=True)
    return scored[:k]


def get_tour_vectors(
    db: Session,
    tour_ids: list[str],
    *,
    model: str | None = None,
) -> list[list[float]]:
    if not tour_ids:
        return []
    q = db.query(TourEmbedding).filter(TourEmbedding.tour_id.in_(tour_ids))
    if model:
        q = q.filter(TourEmbedding.model == model)
    return [r.embedding for r in q.all() if isinstance(r.embedding, list) and r.embedding]
