import logging
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.common.config import STRICT_ENVS, get_settings
from src.common.db import Base
from src.common.time_utils import utc_now
from src.security.crypto import EncryptedString

logger = logging.getLogger(__name__)
_ensured_tour_engines: set[int] = set()


def reset_tour_schema_cache() -> None:
    _ensured_tour_engines.clear()


def ensure_tour_schema(eng) -> bool:
    """Idempotently ensure new tour & tour_revision columns/indexes exist on SQLite & Postgres."""
    if eng is None:
        return False
    eid = id(eng)
    if eid in _ensured_tour_engines:
        return True
    settings = get_settings()
    if settings.SERVERLESS and settings.APP_ENV in STRICT_ENVS:
        _ensured_tour_engines.add(eid)
        return True

    if eng.dialect.name == "postgresql":
        try:
            with eng.connect() as conn:
                tour_cols = {
                    row[0]
                    for row in conn.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'tours'"
                        )
                    ).fetchall()
                }
                rev_cols = {
                    row[0]
                    for row in conn.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'tour_revisions'"
                        )
                    ).fetchall()
                }
                has_idem_idx = (
                    conn.execute(
                        text(
                            "SELECT 1 FROM pg_indexes "
                            "WHERE schemaname = 'public' AND indexname = 'uq_tours_provider_idem'"
                        )
                    ).first()
                    is not None
                )
            need_tour_ddl = not ({"idempotency_key", "auto_delete_at", "deleted_at"} <= tour_cols)
            need_rev_ddl = "previous_status" not in rev_cols
            if need_tour_ddl or need_rev_ddl or not has_idem_idx:
                with eng.begin() as conn:
                    if "idempotency_key" not in tour_cols:
                        conn.execute(
                            text("ALTER TABLE tours ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(64)")
                        )
                    if "auto_delete_at" not in tour_cols:
                        conn.execute(
                            text("ALTER TABLE tours ADD COLUMN IF NOT EXISTS auto_delete_at TIMESTAMPTZ")
                        )
                    if "deleted_at" not in tour_cols:
                        conn.execute(
                            text("ALTER TABLE tours ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ")
                        )
                    if not has_idem_idx:
                        conn.execute(
                            text(
                                "CREATE UNIQUE INDEX IF NOT EXISTS uq_tours_provider_idem "
                                "ON tours (provider_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
                            )
                        )
                    if need_rev_ddl:
                        conn.execute(
                            text(
                                "ALTER TABLE tour_revisions "
                                "ADD COLUMN IF NOT EXISTS previous_status VARCHAR(20) NOT NULL DEFAULT 'published'"
                            )
                        )
        except Exception as exc:
            logger.warning("Failed to ensure tour schema on Postgres: %s", exc)
            raise
    elif eng.dialect.name == "sqlite":
        with eng.begin() as conn:
            tour_cols = {
                row[1] for row in conn.execute(text("PRAGMA table_info(tours)")).fetchall()
            }
            if tour_cols:
                if "idempotency_key" not in tour_cols:
                    conn.execute(text("ALTER TABLE tours ADD COLUMN idempotency_key VARCHAR(64)"))
                if "auto_delete_at" not in tour_cols:
                    conn.execute(text("ALTER TABLE tours ADD COLUMN auto_delete_at DATETIME"))
                if "deleted_at" not in tour_cols:
                    conn.execute(text("ALTER TABLE tours ADD COLUMN deleted_at DATETIME"))
                conn.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_tours_provider_idem "
                        "ON tours (provider_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
                    )
                )
            rev_cols = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(tour_revisions)")).fetchall()
            }
            if rev_cols and "previous_status" not in rev_cols:
                conn.execute(
                    text(
                        "ALTER TABLE tour_revisions "
                        "ADD COLUMN previous_status VARCHAR(20) NOT NULL DEFAULT 'published'"
                    )
                )

    _ensured_tour_engines.add(eid)
    return True


class Provider(Base):
    __tablename__ = "providers"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id"), unique=True, nullable=False
    )
    business_name: Mapped[str] = mapped_column(String(255), nullable=False)
    artisan_name: Mapped[str] = mapped_column(String(255), nullable=False)
    craft: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    bio: Mapped[str] = mapped_column(Text, default="", nullable=False)
    address: Mapped[str] = mapped_column(String(500), nullable=False)
    province: Mapped[str] = mapped_column(String(100), default="Việt Nam", nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    lat: Mapped[float | None] = mapped_column(Numeric(10, 8), nullable=True)
    lng: Mapped[float | None] = mapped_column(Numeric(11, 8), nullable=True)

    verification_status: Mapped[str] = mapped_column(
        String(20), default="pending", nullable=False, index=True
    )  # pending|approved|rejected
    verification_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True
    )
    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    bank_name: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    bank_account: Mapped[str] = mapped_column(EncryptedString(255), default="", nullable=False)
    bank_owner: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    commission_rate: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    community_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    experience_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    stamp_title: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    stamp_location: Mapped[str] = mapped_column(String(255), default="", nullable=False)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    tours: Mapped[list["Tour"]] = relationship("Tour", back_populates="provider")


class Category(Base):
    __tablename__ = "categories"

    code: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    name_en: Mapped[str | None] = mapped_column(String(100), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Tour(Base):
    __tablename__ = "tours"
    __table_args__ = (
        CheckConstraint("price_per_person > 0", name="ck_tours_price_pos"),
        CheckConstraint("max_capacity > 0", name="ck_tours_capacity_pos"),
        CheckConstraint("duration_minutes > 0", name="ck_tours_duration_pos"),
        Index(
            "uq_tours_provider_idem",
            "provider_id",
            "idempotency_key",
            unique=True,
            sqlite_where=text("idempotency_key IS NOT NULL"),
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    provider_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("providers.id"), nullable=False, index=True
    )
    category_id: Mapped[str] = mapped_column(
        String(40), ForeignKey("categories.code"), nullable=False, index=True
    )
    craft: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    price_per_person: Mapped[int] = mapped_column(Integer, nullable=False)  # whole VND
    max_capacity: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default="draft", nullable=False, index=True
    )  # draft|pending_review|published|suspended|archived|rejected|deleted
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    auto_delete_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    highlights: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    addons: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    group_discount_min_guests: Mapped[int | None] = mapped_column(Integer, nullable=True)
    group_discount_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    provider: Mapped["Provider"] = relationship("Provider", back_populates="tours")
    sessions: Mapped[list["TourSession"]] = relationship(
        "TourSession", back_populates="tour"
    )


class TourRevision(Base):
    """Pending edit of a published tour. The live row keeps selling until a moderator approves."""

    __tablename__ = "tour_revisions"
    __table_args__ = (
        Index(
            "uq_tour_revision_one_pending",
            "tour_id",
            unique=True,
            sqlite_where=text("status = 'pending'"),
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    tour_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tours.id"), nullable=False, index=True
    )
    provider_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("providers.id"), nullable=False
    )
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default="pending", nullable=False
    )  # pending|approved|rejected
    previous_status: Mapped[str] = mapped_column(
        String(20), default="published", nullable=False
    )
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class TourSession(Base):
    __tablename__ = "tour_sessions"
    __table_args__ = (
        CheckConstraint("capacity > 0", name="ck_sessions_cap_pos"),
        CheckConstraint("booked_count >= 0", name="ck_sessions_booked_nonneg"),
        CheckConstraint("booked_count <= capacity", name="ck_sessions_no_oversell"),
        UniqueConstraint("tour_id", "date", "start_time", name="uq_tour_date_time"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    tour_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tours.id"), nullable=False, index=True
    )
    date: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD (VN UTC+7)
    start_time: Mapped[str] = mapped_column(String(5), nullable=False)  # HH:mm (VN UTC+7)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    booked_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default="open", nullable=False
    )  # open|full|closed|cancelled|done
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    tour: Mapped["Tour"] = relationship("Tour", back_populates="sessions")


class Wishlist(Base):
    __tablename__ = "wishlists"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id"), primary_key=True
    )
    tour_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tours.id"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
