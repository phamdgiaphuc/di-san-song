import logging
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, inspect, text
from sqlalchemy.orm import Mapped, mapped_column

from src.common.config import STRICT_ENVS, get_settings
from src.common.db import Base
from src.common.time_utils import utc_now

logger = logging.getLogger(__name__)
_ensured_engines: set[int] = set()


def reset_ai_schema_cache() -> None:
    _ensured_engines.clear()


def ensure_ai_schema(eng) -> bool:
    """Idempotently ensure AI tables (and best-effort Postgres pgvector column) exist."""
    if eng is None:
        return False
    eid = id(eng)
    if eid in _ensured_engines:
        return True
    settings = get_settings()
    if settings.SERVERLESS and settings.APP_ENV in STRICT_ENVS:
        _ensured_engines.add(eid)
        return True

    ai_tables = [AiUsage.__table__, AiCache.__table__, TourEmbedding.__table__]
    try:
        insp = inspect(eng)
        missing_tables = [tbl for tbl in ai_tables if not insp.has_table(tbl.name)]
        if missing_tables:
            Base.metadata.create_all(bind=eng, tables=missing_tables, checkfirst=True)
    except Exception as exc:
        logger.warning("AI schema check/create skipped (check DB role grants): %s", exc)
    if eng.dialect.name == "postgresql":
        try:
            with eng.connect() as conn:
                has_vec_col = (
                    conn.execute(
                        text(
                            "SELECT 1 FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'tour_embeddings' "
                            "AND column_name = 'embedding_vec'"
                        )
                    ).first()
                    is not None
                )
            if not has_vec_col:
                embed_dim = int(get_settings().AI_EMBED_DIM)
                with eng.begin() as conn:
                    conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                    conn.execute(
                        text(
                            f"ALTER TABLE tour_embeddings ADD COLUMN IF NOT EXISTS embedding_vec vector({embed_dim})"
                        )
                    )
        except Exception as exc:
            logger.warning(
                "pgvector extension unavailable; using JSON cosine fallback: %s", exc
            )
    _ensured_engines.add(eid)
    return True


class AiUsage(Base):
    __tablename__ = "ai_usage"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True, index=True
    )
    feature: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False, index=True
    )


class AiCache(Base):
    __tablename__ = "ai_cache"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    feature: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    value: Mapped[Any] = mapped_column(JSON, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )


class TourEmbedding(Base):
    __tablename__ = "tour_embeddings"

    tour_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tours.id", ondelete="CASCADE"), primary_key=True
    )
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # JSON list of floats is always stored so SQLite and Postgres fallback both work cleanly.
    # On Postgres with pgvector enabled, init_db adds an `embedding_vec vector(N)` column synced by vector_store.
    embedding: Mapped[list[float]] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )
