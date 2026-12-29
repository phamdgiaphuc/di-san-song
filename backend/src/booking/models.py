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
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.common.config import STRICT_ENVS, get_settings
from src.common.db import Base
from src.common.time_utils import utc_now
from src.security.crypto import EncryptedString

logger = logging.getLogger(__name__)
_ensured_booking_engines: set[int] = set()


def reset_booking_schema_cache() -> None:
    _ensured_booking_engines.clear()


def ensure_booking_schema(eng) -> bool:
    """Idempotently ensure booking slot snapshot columns exist and backfill NULL rows."""
    if eng is None:
        return False
    eid = id(eng)
    if eid in _ensured_booking_engines:
        return True
    settings = get_settings()
    if settings.SERVERLESS and settings.APP_ENV in STRICT_ENVS:
        _ensured_booking_engines.add(eid)
        return True

    backfill_sql = text(
        "UPDATE bookings "
        "SET slot_date = COALESCE(slot_date, (SELECT date FROM tour_sessions WHERE tour_sessions.id = bookings.session_id)), "
        "    slot_start_time = COALESCE(slot_start_time, (SELECT start_time FROM tour_sessions WHERE tour_sessions.id = bookings.session_id)), "
        "    slot_start_at = COALESCE(slot_start_at, (SELECT start_at FROM tour_sessions WHERE tour_sessions.id = bookings.session_id)), "
        "    slot_end_at = COALESCE(slot_end_at, (SELECT end_at FROM tour_sessions WHERE tour_sessions.id = bookings.session_id)) "
        "WHERE slot_date IS NULL OR slot_start_time IS NULL OR slot_start_at IS NULL OR slot_end_at IS NULL"
    )

    if eng.dialect.name == "postgresql":
        try:
            with eng.connect() as conn:
                bk_cols = {
                    row[0]
                    for row in conn.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_schema = 'public' AND table_name = 'bookings'"
                        )
                    ).fetchall()
                }
            if bk_cols:
                need_ddl = not (
                    {"slot_date", "slot_start_time", "slot_start_at", "slot_end_at", "checkin_method"}
                    <= bk_cols
                )
                need_backfill = not (
                    {"slot_date", "slot_start_time", "slot_start_at", "slot_end_at"} <= bk_cols
                )
                if not need_backfill and not get_settings().SERVERLESS:
                    with eng.connect() as conn:
                        need_backfill = (
                            conn.execute(
                                text(
                                    "SELECT 1 FROM bookings "
                                    "WHERE slot_date IS NULL OR slot_start_time IS NULL "
                                    "OR slot_start_at IS NULL OR slot_end_at IS NULL LIMIT 1"
                                )
                            ).first()
                            is not None
                        )
                if need_ddl or need_backfill:
                    with eng.begin() as conn:
                        if need_ddl:
                            if "slot_date" not in bk_cols:
                                conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_date VARCHAR(10)"))
                            if "slot_start_time" not in bk_cols:
                                conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_start_time VARCHAR(5)"))
                            if "slot_start_at" not in bk_cols:
                                conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_start_at TIMESTAMPTZ"))
                            if "slot_end_at" not in bk_cols:
                                conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_end_at TIMESTAMPTZ"))
                            if "checkin_method" not in bk_cols:
                                conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checkin_method VARCHAR(20)"))
                        if need_backfill:
                            conn.execute(backfill_sql)
        except Exception as exc:
            logger.error(
                "Failed to ensure booking schema on Postgres (%s). "
                "If using least-privilege DB role (e.g. oltp_app), run "
                "backend/scripts/migrate_booking_slot_snapshot.sql once as the table owner (neondb_owner).",
                exc,
            )
            raise
    elif eng.dialect.name == "sqlite":
        with eng.begin() as conn:
            bk_cols = {
                row[1] for row in conn.execute(text("PRAGMA table_info(bookings)")).fetchall()
            }
            if bk_cols:
                if "slot_date" not in bk_cols:
                    conn.execute(text("ALTER TABLE bookings ADD COLUMN slot_date VARCHAR(10)"))
                if "slot_start_time" not in bk_cols:
                    conn.execute(text("ALTER TABLE bookings ADD COLUMN slot_start_time VARCHAR(5)"))
                if "slot_start_at" not in bk_cols:
                    conn.execute(text("ALTER TABLE bookings ADD COLUMN slot_start_at DATETIME"))
                if "slot_end_at" not in bk_cols:
                    conn.execute(text("ALTER TABLE bookings ADD COLUMN slot_end_at DATETIME"))
                if "checkin_method" not in bk_cols:
                    conn.execute(text("ALTER TABLE bookings ADD COLUMN checkin_method VARCHAR(20)"))
                conn.execute(backfill_sql)

    _ensured_booking_engines.add(eid)
    return True


VOUCHER_CONSUMING_STATUSES = ("pending", "confirmed", "checked_in", "completed", "no_show")
VOUCHER_CONSUMING_SQL = (
    "voucher_code IS NOT NULL AND status IN ("
    + ", ".join(f"'{s}'" for s in VOUCHER_CONSUMING_STATUSES)
    + ")"
)


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint("guest_count > 0", name="ck_bookings_guests_pos"),
        CheckConstraint("total_price >= 0", name="ck_bookings_price_nonneg"),
        CheckConstraint("refund_amount >= 0", name="ck_bookings_refund_nonneg"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_booking_user_idem"),
        # DISAN10/DISAN15 are single-use per user: race guard behind the application check.
        # Cancelled / expired / refunded bookings release the voucher.
        Index(
            "uq_booking_user_voucher_active",
            "user_id",
            "voucher_code",
            unique=True,
            sqlite_where=text(VOUCHER_CONSUMING_SQL),
            postgresql_where=text(VOUCHER_CONSUMING_SQL),
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    code: Mapped[str] = mapped_column(String(24), unique=True, nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=False, index=True
    )
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tour_sessions.id"), nullable=False, index=True
    )
    tour_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tours.id"), nullable=False
    )
    provider_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("providers.id"), nullable=False, index=True
    )

    slot_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    slot_start_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    slot_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    slot_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    visitor_name: Mapped[str] = mapped_column(String(255), nullable=False)
    visitor_cccd: Mapped[str] = mapped_column(EncryptedString(255), nullable=False)
    visitor_phone: Mapped[str] = mapped_column(String(20), nullable=False)
    visitor_email: Mapped[str | None] = mapped_column(String(255), nullable=True)

    status: Mapped[str] = mapped_column(
        String(20), default="pending", nullable=False, index=True
    )  # pending|confirmed|checked_in|completed|cancelled|expired|no_show|refunded
    guest_count: Mapped[int] = mapped_column(Integer, nullable=False)
    total_price: Mapped[int] = mapped_column(Integer, nullable=False)  # whole VND
    discount_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    voucher_code: Mapped[str | None] = mapped_column(String(30), nullable=True)
    selected_addons: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )
    companions: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )
    currency: Mapped[str] = mapped_column(String(3), default="VND", nullable=False)

    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    hold_expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    checkin_jti: Mapped[str | None] = mapped_column(String(36), unique=True, nullable=True)
    checkin_jti_used: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    checkin_method: Mapped[str | None] = mapped_column(String(20), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    artisan_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    reschedule_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    craft_status: Mapped[str] = mapped_column(String(20), default="none", nullable=False)
    craft_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    craft_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancelled_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    cancelled_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    refund_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    special_requests: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )
