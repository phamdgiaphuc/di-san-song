import re
from datetime import datetime, timedelta
from typing import Any
from sqlalchemy import case, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, parse_vn_slot_datetime, utc_now
from .models import Provider, Tour, TourSession
from src.tour.service import serialize_session


def _parse_slot_datetime(date_str: str, start_time: str) -> datetime:
    """Strict VN-time parse (422 on impossible dates/times)."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_str) or not re.fullmatch(r"\d{2}:\d{2}", start_time):
        raise AppError(422, "VALIDATION_ERROR", "Ngày hoặc giờ của suất không hợp lệ.")
    try:
        return parse_vn_slot_datetime(date_str, start_time)
    except ValueError as exc:
        raise AppError(422, "VALIDATION_ERROR", "Ngày hoặc giờ của suất không hợp lệ.") from exc


def _parse_future_slot_start(date_str: str, start_time: str) -> datetime:
    """Strict VN-time parse (422 on impossible dates/times) and reject slots that are not in the future."""
    start_at = _parse_slot_datetime(date_str, start_time)
    if start_at <= utc_now():
        raise AppError(422, "VALIDATION_ERROR", "Không thể tạo suất trong quá khứ.")
    return start_at


def _has_blocking_bookings(db: Session, slot_id: str) -> bool:
    from src.booking.models import Booking

    return (
        db.query(Booking.id)
        .filter(
            Booking.session_id == slot_id,
            Booking.status.in_(["pending", "confirmed", "checked_in", "completed", "no_show"]),
        )
        .first()
        is not None
    )


def _assert_slot_editable_expired_unbooked(
    db: Session, slot: TourSession, tour: Tour, now: datetime
) -> None:
    """Provider may edit/reschedule a slot ONLY when it has reached start time and has zero bookings."""
    if tour.status in ("archived", "suspended", "rejected"):
        raise AppError(
            409,
            "BAD_STATE",
            f"Không thể chỉnh sửa suất cho tour ở trạng thái {tour.status}.",
        )
    if slot.status == "cancelled":
        raise AppError(409, "BAD_STATE", "Không thể chỉnh sửa suất đã bị hủy.")
    if ensure_utc(slot.start_at) > now:
        raise AppError(
            409,
            "BAD_STATE",
            "Suất còn hạn chỉ được phép khóa/mở khóa suất, không thể chỉnh sửa thông tin hoặc số chỗ.",
        )
    if slot.booked_count > 0 or _has_blocking_bookings(db, slot.id):
        raise AppError(
            409,
            "BAD_STATE",
            "Chỉ có thể chỉnh sửa suất khi suất đã hết hạn và không có người đặt.",
        )


def _check_slot_capacity(tour: Tour, capacity: int) -> None:
    if capacity < 1:
        raise AppError(422, "VALIDATION_ERROR", "Sức chứa của suất phải lớn hơn hoặc bằng 1.")
    if capacity > tour.max_capacity:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            f"Sức chứa của suất không được vượt quá sức chứa tối đa của tour ({tour.max_capacity}).",
        )


def create_provider_slot(
    db: Session, provider: Provider, *, tour_id: str, date_str: str, start_time: str, capacity: int
) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    if tour.status in ("archived", "suspended", "rejected"):
        raise AppError(409, "BAD_STATE", f"Không thể tạo suất cho tour ở trạng thái {tour.status}.")

    start_at = _parse_future_slot_start(date_str, start_time)
    _check_slot_capacity(tour, capacity)
    exists = (
        db.query(TourSession)
        .filter(
            TourSession.tour_id == tour.id,
            TourSession.date == date_str,
            TourSession.start_time == start_time,
        )
        .first()
    )
    if exists:
        raise AppError(409, "CONFLICT", "Khung giờ này đã tồn tại cho tour.")

    end_at = start_at + timedelta(minutes=tour.duration_minutes)
    slot = TourSession(
        tour_id=tour.id,
        date=date_str,
        start_time=start_time,
        start_at=start_at,
        end_at=end_at,
        capacity=capacity,
        booked_count=0,
        status="open",
        is_locked=False,
    )
    db.add(slot)
    try:
        db.commit()
    except IntegrityError as exc:  # concurrent insert hit uq_tour_date_time
        db.rollback()
        raise AppError(409, "CONFLICT", "Khung giờ này đã tồn tại cho tour.") from exc
    db.refresh(slot)
    return serialize_session(slot)


def create_recurring_slots(
    db: Session,
    provider: Provider,
    *,
    tour_id: str,
    start_date: str,
    end_date: str,
    weekdays: list[int],
    start_time: str,
    capacity: int,
) -> list[dict[str, Any]]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    if tour.status in ("archived", "suspended", "rejected"):
        raise AppError(409, "BAD_STATE", f"Không thể tạo suất lặp lại cho tour ở trạng thái {tour.status}.")

    if not weekdays or any(d not in range(7) for d in weekdays):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Vui lòng chọn ít nhất một thứ hợp lệ trong tuần (Chủ nhật đến Thứ 7).",
        )
    if (
        not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_date)
        or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", end_date)
        or not re.fullmatch(r"\d{2}:\d{2}", start_time)
    ):
        raise AppError(422, "VALIDATION_ERROR", "Ngày hoặc giờ của suất không hợp lệ.")
    try:
        start_d = datetime.strptime(start_date, "%Y-%m-%d").date()
        end_d = datetime.strptime(end_date, "%Y-%m-%d").date()
        datetime.strptime(start_time, "%H:%M")
    except ValueError as exc:
        raise AppError(422, "VALIDATION_ERROR", "Ngày hoặc giờ của suất không hợp lệ.") from exc
    _check_slot_capacity(tour, capacity)
    now = utc_now()
    if end_d < start_d:
        raise AppError(422, "VALIDATION_ERROR", "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.")

    existing = {
        (s.date, s.start_time)
        for s in db.query(TourSession).filter(TourSession.tour_id == tour.id).all()
    }
    weekday_set = set(weekdays)
    created: list[TourSession] = []
    cursor = start_d
    steps = 0
    while cursor <= end_d and steps < 90:
        steps += 1
        # Convert Python weekday (Mon=0..Sun=6) to JS getDay (Sun=0..Sat=6)
        js_day = (cursor.weekday() + 1) % 7
        date_str = cursor.isoformat()
        if js_day in weekday_set and (date_str, start_time) not in existing:
            start_at = parse_vn_slot_datetime(date_str, start_time)
            if start_at <= now:
                cursor += timedelta(days=1)
                continue
            existing.add((date_str, start_time))
            slot = TourSession(
                tour_id=tour.id,
                date=date_str,
                start_time=start_time,
                start_at=start_at,
                end_at=start_at + timedelta(minutes=tour.duration_minutes),
                capacity=capacity,
                booked_count=0,
                status="open",
                is_locked=False,
            )
            db.add(slot)
            created.append(slot)
        cursor += timedelta(days=1)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CONFLICT", "Một số khung giờ đã tồn tại cho tour.") from exc
    for s in created:
        db.refresh(s)
    return [serialize_session(s) for s in created]


def toggle_slot_locked(db: Session, provider: Provider, slot_id: str) -> dict[str, Any]:
    slot = db.query(TourSession).filter(TourSession.id == slot_id).first()
    if not slot:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    tour = db.query(Tour).filter(Tour.id == slot.tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu suất trải nghiệm này.")
    if slot.status in ("closed", "cancelled", "done") or ensure_utc(slot.start_at) <= utc_now():
        raise AppError(409, "BAD_STATE", "Không thể khóa hoặc mở khóa suất đã bắt đầu, đã đóng hoặc đã hủy.")
    slot.is_locked = not slot.is_locked
    db.commit()
    return serialize_session(slot)


def update_slot_capacity(
    db: Session, provider: Provider, slot_id: str, delta: int
) -> dict[str, Any]:
    slot = db.query(TourSession).filter(TourSession.id == slot_id).first()
    if not slot:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    tour = db.query(Tour).filter(Tour.id == slot.tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu suất trải nghiệm này.")

    now = utc_now()
    _assert_slot_editable_expired_unbooked(db, slot, tour, now)

    # Atomic SQL update guarantees capacity stays clamped within [1, tour.max_capacity]
    # and only mutates expired unbooked slots.
    raw_cap = TourSession.capacity + int(delta)
    capped_upper = case(
        (raw_cap > tour.max_capacity, tour.max_capacity),
        else_=raw_cap,
    )
    new_cap = case(
        (capped_upper < 1, 1),
        else_=capped_upper,
    )
    res = db.execute(
        update(TourSession)
        .where(
            TourSession.id == slot.id,
            TourSession.status != "cancelled",
            TourSession.start_at <= now,
            TourSession.booked_count == 0,
        )
        .values(capacity=new_cap, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:
        raise AppError(
            409,
            "BAD_STATE",
            "Chỉ có thể chỉnh sửa số chỗ cho suất đã hết hạn và không có người đặt.",
        )
    db.commit()
    db.refresh(slot)
    return serialize_session(slot)


def reschedule_provider_slot(
    db: Session,
    provider: Provider,
    slot_id: str,
    *,
    date_str: str,
    start_time: str,
    capacity: int | None = None,
) -> dict[str, Any]:
    from src.booking.models import ensure_booking_schema

    ensure_booking_schema(db.get_bind())
    slot = db.query(TourSession).filter(TourSession.id == slot_id).first()
    if not slot:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    tour = db.query(Tour).filter(Tour.id == slot.tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy suất trải nghiệm.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu suất trải nghiệm này.")

    now = utc_now()
    _assert_slot_editable_expired_unbooked(db, slot, tour, now)

    new_start_at = _parse_slot_datetime(date_str, start_time)
    if new_start_at <= now:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Thời gian bắt đầu mới của suất phải ở trong tương lai.",
        )
    old_start_at = ensure_utc(slot.start_at)
    if new_start_at < old_start_at + timedelta(days=1):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Thời gian bắt đầu mới phải sau ít nhất 1 ngày (24 giờ) so với suất hiện cần dời lịch.",
        )
    if capacity is not None:
        _check_slot_capacity(tour, capacity)

    conflict = (
        db.query(TourSession)
        .filter(
            TourSession.tour_id == tour.id,
            TourSession.date == date_str,
            TourSession.start_time == start_time,
            TourSession.id != slot.id,
        )
        .first()
    )
    if conflict:
        raise AppError(409, "CONFLICT", "Khung giờ này đã tồn tại cho tour.")

    new_end_at = new_start_at + timedelta(minutes=tour.duration_minutes)
    values: dict[str, Any] = {
        "date": date_str,
        "start_time": start_time,
        "start_at": new_start_at,
        "end_at": new_end_at,
        "status": "open",
        "is_locked": False,
        "updated_at": now,
    }
    if capacity is not None:
        values["capacity"] = capacity

    res = db.execute(
        update(TourSession)
        .where(
            TourSession.id == slot.id,
            TourSession.status != "cancelled",
            TourSession.start_at <= now,
            TourSession.booked_count == 0,
        )
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:
        raise AppError(
            409,
            "BAD_STATE",
            "Chỉ có thể dời lịch khi suất đã hết hạn và không có người đặt.",
        )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CONFLICT", "Khung giờ này đã tồn tại cho tour.") from exc
    db.refresh(slot)
    return serialize_session(slot)
