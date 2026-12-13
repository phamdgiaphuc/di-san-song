from datetime import date, datetime, timedelta, timezone

VN_TZ = timezone(timedelta(hours=7))


def utc_now() -> datetime:
    """Return timezone-aware current UTC datetime."""
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    """Ensure a naive or aware datetime is treated as UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def parse_vn_slot_datetime(date_str: str, start_time: str) -> datetime:
    """Parse YYYY-MM-DD and HH:mm in Vietnam time (UTC+7) and convert to UTC."""
    dt_vn = datetime.strptime(f"{date_str} {start_time}", "%Y-%m-%d %H:%M").replace(
        tzinfo=VN_TZ
    )
    return dt_vn.astimezone(timezone.utc)


def to_vn_iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return ensure_utc(dt).astimezone(VN_TZ).isoformat()


def to_utc_iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return ensure_utc(dt).isoformat()


def get_vn_today() -> date:
    return utc_now().astimezone(VN_TZ).date()


def get_vn_date_str(offset_days: int = 0) -> str:
    return (get_vn_today() + timedelta(days=offset_days)).isoformat()


def get_current_week_start_vn() -> str:
    """Return Monday YYYY-MM-DD of the current week in Vietnam time (UTC+7)."""
    today = get_vn_today()
    monday = today - timedelta(days=today.weekday())
    return monday.isoformat()
