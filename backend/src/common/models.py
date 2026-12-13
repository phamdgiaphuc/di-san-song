from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, desc, func
from sqlalchemy.orm import Mapped, Session, mapped_column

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


def get_config_value(db: Session, key: str, default: Any = None) -> Any:
    row = (
        db.query(SystemConfig)
        .filter(SystemConfig.key == key)
        .order_by(desc(SystemConfig.version))
        .first()
    )
    if row is None:
        return default
    return row.value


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
    db.flush()
    return entry
