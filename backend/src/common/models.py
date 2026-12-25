from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, desc, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from .cache import SYSTEM_CONFIG_NS, cache_store
from .db import Base
from .time_utils import utc_now


class SystemConfig(Base):
    __tablename__ = "system_config"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    value: Mapped[Any] = mapped_column(JSON, nullable=False)
    changed_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )


def _query_config_from_db(db: Session, key: str) -> dict[str, Any]:
    row = (
        db.query(SystemConfig)
        .filter(SystemConfig.key == key)
        .order_by(desc(SystemConfig.version))
        .first()
    )
    if row is None:
        return {"found": False, "value": None}
    return {"found": True, "value": row.value}


def get_config_value(db: Session, key: str, default: Any = None) -> Any:
    has_uncommitted = bool(db.info.get("_config_dirty")) or any(
        isinstance(obj, SystemConfig) for obj in (*db.new, *db.dirty)
    )
    if has_uncommitted:
        entry = _query_config_from_db(db, key)
    else:
        entry = cache_store.get_or_load(
            SYSTEM_CONFIG_NS,
            f"cfg:{key}",
            30,
            lambda: _query_config_from_db(db, key),
            track_metrics=False,
        )
    if not isinstance(entry, dict) or not entry.get("found"):
        return default
    return entry["value"]


def get_all_latest_configs(db: Session) -> dict[str, SystemConfig]:
    rows = db.query(SystemConfig).order_by(SystemConfig.key, desc(SystemConfig.version)).all()
    latest: dict[str, SystemConfig] = {}
    for row in rows:
        if row.key not in latest:
            latest[row.key] = row
    return latest


def set_config_value(
    db: Session,
    key: str,
    value: Any,
    changed_by: str | None = None,
) -> SystemConfig:
    max_ver = (
        db.query(func.max(SystemConfig.version))
        .filter(SystemConfig.key == key)
        .scalar()
    )
    next_ver = (max_ver or 0) + 1
    entry = SystemConfig(
        key=key,
        version=next_ver,
        value=value,
        changed_by=changed_by,
        created_at=utc_now(),
    )
    db.add(entry)
    db.info["_config_dirty"] = True
    db.flush()
    return entry
