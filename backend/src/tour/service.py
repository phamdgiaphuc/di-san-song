import re
import unicodedata
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.common.errors import AppError
from src.common.time_utils import parse_vn_slot_datetime, to_utc_iso, utc_now

from .models import Category, Provider, Tour, TourRevision, TourSession

CRAFT_TO_CATEGORY = {
    "Gốm": "gom",
    "Tò he": "to_he",
    "Nón lá": "non_la",
    "Dệt": "det",
    "Tranh dân gian": "tranh_dan_gian",
    "Mây tre đan": "may_tre_dan",
    "Đúc đồng": "duc_dong",
    "Sơn mài": "son_mai",
    "Chạm khắc gỗ": "cham_khac_go",
    "Làm hương": "lam_huong",
    "Làm giấy dó": "lam_giay_do",
    "Đá mỹ nghệ": "da_my_nghe",
}

DEFAULT_IMAGE_BY_CRAFT = {
    "Gốm": "/src/assets/images/tour_men_lam_ceramic_1796378783935.jpg",
    "Tò he": "/src/assets/images/tour_to_he_xuan_la_1796378784539.jpg",
    "Nón lá": "/src/assets/images/tour_non_la_chuong_1796378784413.jpg",
    "Dệt": "/src/assets/images/tour_van_phuc_silk_1796378785401.jpg",
}


def strip_accents(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn").lower()


def slugify(text: str) -> str:
    ascii_text = strip_accents(text)
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")
    return slug or "tour"


def serialize_provider(p: Provider, include_private: bool = False) -> dict[str, Any]:
    """Public view by default. include_private=True is for the owner and admins only."""
    data: dict[str, Any] = {
        "id": p.id,
        "name": p.business_name,
        "business_name": p.business_name,
        "artisan_name": p.artisan_name,
        "craft": p.craft,
        "address": p.address,
        "province": p.province,
        "bio": p.bio,
        "verification_status": p.verification_status,
        "community_score": p.community_score,
        "experience_score": p.experience_score,
        "stamp_title": p.stamp_title,
        "stamp_location": p.stamp_location,
        "is_active": p.is_active,
        "created_at": to_utc_iso(p.created_at),
    }
    if include_private:
        data["user_id"] = p.user_id
        data["phone"] = p.phone
        data["verification_notes"] = p.verification_notes
        data["commission_rate"] = p.commission_rate
        data["bank_name"] = p.bank_name
        data["bank_account"] = p.bank_account
        data["bank_owner"] = p.bank_owner
    return data


def serialize_tour(t: Tour, include_private: bool = False) -> dict[str, Any]:
    """Public view by default; internal moderation notes only with include_private=True."""
    data = {
        "id": t.id,
        "provider_id": t.provider_id,
        "category_id": t.category_id,
        "title": t.title,
        "slug": t.slug,
        "craft": t.craft,
        "duration_minutes": t.duration_minutes,
        "price_per_person": t.price_per_person,
        "max_capacity": t.max_capacity,
        "description": t.description,
        "highlights": t.highlights or [],
        "image_url": t.image_url,
        "status": t.status,
        "is_active": t.is_active,
        "group_discount_min_guests": t.group_discount_min_guests,
        "group_discount_percent": t.group_discount_percent,
        "addons": t.addons or [],
        "published_at": to_utc_iso(t.published_at),
        "created_at": to_utc_iso(t.created_at),
    }
    if include_private:
        data["review_notes"] = t.review_notes
    return data


def serialize_revision(r: TourRevision) -> dict[str, Any]:
    return {
        "id": r.id,
        "tour_id": r.tour_id,
        "status": r.status,
        "changes": r.payload,
        "review_notes": r.review_notes,
        "created_at": to_utc_iso(r.created_at),
    }


def serialize_session(s: TourSession) -> dict[str, Any]:
    return {
        "id": s.id,
        "tour_id": s.tour_id,
        "date": s.date,
        "start_time": s.start_time,
        "start_at": to_utc_iso(s.start_at),
        "end_at": to_utc_iso(s.end_at),
        "capacity": s.capacity,
        "booked_seats": s.booked_count,
        "booked_count": s.booked_count,
        "status": s.status,
        "is_locked": s.is_locked,
    }


def list_public_catalog(
    db: Session,
    *,
    q: str = "",
    craft: str | None = None,
) -> dict[str, Any]:
    providers = (
        db.query(Provider)
        .filter(Provider.verification_status == "approved", Provider.is_active.is_(True))
        .all()
    )
    approved_ids = {p.id for p in providers}
    tours = (
        db.query(Tour)
        .filter(
            Tour.status == "published",
            Tour.is_active.is_(True),
            Tour.provider_id.in_(approved_ids) if approved_ids else False,
        )
        .order_by(Tour.created_at.desc())
        .all()
    )

    if craft and craft != "Tất cả":
        tours = [t for t in tours if t.craft == craft]
    if q.strip():
        needle = strip_accents(q.strip())
        prov_map = {p.id: p for p in providers}
        filtered: list[Tour] = []
        for t in tours:
            p = prov_map.get(t.provider_id)
            haystack = strip_accents(
                f"{t.title} {t.craft} {t.description} {p.business_name if p else ''} {p.address if p else ''}"
            )
            if needle in haystack:
                filtered.append(t)
        tours = filtered

    tour_ids = [t.id for t in tours]
    slots = (
        db.query(TourSession)
        .filter(TourSession.tour_id.in_(tour_ids) if tour_ids else False)
        .order_by(TourSession.date.asc(), TourSession.start_time.asc())
        .all()
    )
    return {
        "providers": [serialize_provider(p) for p in providers],
        "tours": [serialize_tour(t) for t in tours],
        "slots": [serialize_session(s) for s in slots],
    }


def reserve_seats(db: Session, session_id: str, guests: int) -> TourSession:
    """Atomic conditional UPDATE preventing oversell (Constitution I)."""
    if guests <= 0:
        raise AppError(422, "VALIDATION_ERROR", "Số khách phải lớn hơn 0.")

    stmt = (
        update(TourSession)
        .where(
            TourSession.id == session_id,
            TourSession.status == "open",
            TourSession.is_locked.is_(False),
            (TourSession.capacity - TourSession.booked_count) >= guests,
        )
        .values(booked_count=TourSession.booked_count + guests, updated_at=utc_now())
    )
    res = db.execute(stmt)
    if res.rowcount != 1:
        raise AppError(
            409,
            "SLOT_UNAVAILABLE",
            "Suất trải nghiệm đã đủ chỗ hoặc không còn mở đặt.",
        )

    session = db.query(TourSession).filter(TourSession.id == session_id).one()
    db.refresh(session)
    if session.booked_count >= session.capacity and session.status == "open":
        session.status = "full"
    db.flush()
    return session


def release_seats(db: Session, session_id: str, guests: int) -> None:
    """Atomically release seats back to tour_sessions without going negative."""
    if guests <= 0:
        return
    session = db.query(TourSession).filter(TourSession.id == session_id).first()
    if not session:
        return
    new_count = max(0, session.booked_count - guests)
    session.booked_count = new_count
    if session.status == "full" and new_count < session.capacity:
        session.status = "open"
    session.updated_at = utc_now()
    db.flush()


def _ensure_category(db: Session, craft: str) -> str:
    code = CRAFT_TO_CATEGORY.get(craft) or slugify(craft).replace("-", "_")[:35]
    if not db.query(Category).filter(Category.code == code).first():
        db.add(Category(code=code, name=craft, display_order=99, is_active=True))
        db.flush()
    return code


def create_provider_tour(db: Session, provider: Provider, body: Any) -> dict[str, Any]:
    if body.submit_for_review and provider.verification_status != "approved":
        raise AppError(
            403,
            "FORBIDDEN",
            "Làng nghề cần được Admin duyệt hồ sơ trước khi gửi duyệt tour.",
        )
    if body.price_per_person <= 0:
        raise AppError(422, "VALIDATION_ERROR", "Giá tour phải lớn hơn 0 VND.")

    category_id = _ensure_category(db, body.craft)
    slug = f"{slugify(body.title)}-{uuid.uuid4().hex[:6]}"
    addons = [
        {
            "id": a.id or f"addon-{uuid.uuid4().hex[:6]}",
            "name": a.name.strip(),
            "price": a.price,
            "description": a.description,
        }
        for a in body.addons
    ]
    status = "pending_review" if body.submit_for_review else "draft"
    tour = Tour(
        provider_id=provider.id,
        category_id=category_id,
        craft=body.craft,
        title=body.title.strip(),
        slug=slug,
        description=body.description.strip(),
        price_per_person=body.price_per_person,
        max_capacity=body.max_capacity,
        duration_minutes=body.duration_minutes,
        status=status,
        is_active=True,
        image_url=(body.image_url or "").strip() or DEFAULT_IMAGE_BY_CRAFT.get(body.craft),
        highlights=[h.strip() for h in body.highlights if h.strip()],
        addons=addons,
        group_discount_min_guests=body.group_discount_min_guests,
        group_discount_percent=body.group_discount_percent,
    )
    db.add(tour)
    db.commit()
    db.refresh(tour)
    return serialize_tour(tour, include_private=True)


def _collect_tour_changes(body: Any) -> dict[str, Any]:
    """Validate + normalise the fields the provider actually sent (JSON-serialisable)."""
    changes: dict[str, Any] = {}
    if body.title is not None:
        changes["title"] = body.title.strip()
    if body.craft is not None:
        changes["craft"] = body.craft
    if body.duration_minutes is not None:
        changes["duration_minutes"] = body.duration_minutes
    if body.price_per_person is not None:
        if body.price_per_person <= 0:
            raise AppError(422, "VALIDATION_ERROR", "Giá tour phải lớn hơn 0 VND.")
        changes["price_per_person"] = body.price_per_person
    if body.max_capacity is not None:
        changes["max_capacity"] = body.max_capacity
    if body.description is not None:
        changes["description"] = body.description.strip()
    if body.highlights is not None:
        changes["highlights"] = [h.strip() for h in body.highlights if h.strip()]
    if body.image_url is not None:
        changes["image_url"] = body.image_url.strip() or None
    if body.group_discount_min_guests is not None or body.group_discount_percent is not None:
        changes["group_discount_min_guests"] = body.group_discount_min_guests
        changes["group_discount_percent"] = body.group_discount_percent
    if body.addons is not None:
        changes["addons"] = [
            {
                "id": a.id or f"addon-{uuid.uuid4().hex[:6]}",
                "name": a.name.strip(),
                "price": a.price,
                "description": a.description,
            }
            for a in body.addons
        ]
    return changes


def apply_tour_changes(db: Session, tour: Tour, changes: dict[str, Any]) -> None:
    for field, value in changes.items():
        setattr(tour, field, value)
    if "craft" in changes:
        tour.category_id = _ensure_category(db, changes["craft"])


# Published (or suspended) tours keep selling their reviewed version; edits wait for moderation.
REVISION_GATED_STATUSES = ("published", "suspended")


def update_provider_tour(
    db: Session, provider: Provider, tour_id: str, body: Any
) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền sửa tour của làng nghề khác.")
    if tour.status == "archived":
        raise AppError(409, "TOUR_ARCHIVED", "Tour đã lưu trữ ở chế độ chỉ đọc.")

    changes = _collect_tour_changes(body)

    if tour.status in REVISION_GATED_STATUSES:
        revision = (
            db.query(TourRevision)
            .filter(TourRevision.tour_id == tour.id, TourRevision.status == "pending")
            .first()
        )
        if revision:
            revision.payload = {**revision.payload, **changes}
        else:
            revision = TourRevision(tour_id=tour.id, provider_id=provider.id, payload=changes)
            db.add(revision)
        db.commit()
        db.refresh(revision)
        return {
            "tour": serialize_tour(tour, include_private=True),
            "revision": serialize_revision(revision),
        }

    apply_tour_changes(db, tour, changes)
    db.commit()
    db.refresh(tour)
    return {"tour": serialize_tour(tour, include_private=True)}


def submit_tour_for_review(db: Session, provider: Provider, tour_id: str) -> dict[str, Any]:
    if provider.verification_status != "approved":
        raise AppError(403, "FORBIDDEN", "Làng nghề phải được duyệt trước khi gửi duyệt tour.")
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    if tour.status != "draft":
        raise AppError(409, "BAD_STATE", f"Không thể gửi duyệt tour từ trạng thái {tour.status}.")
    tour.status = "pending_review"
    db.commit()
    return serialize_tour(tour, include_private=True)


def toggle_tour_active(db: Session, provider: Provider, tour_id: str) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    tour.is_active = not tour.is_active
    db.commit()
    return serialize_tour(tour, include_private=True)


def _parse_future_slot_start(date_str: str, start_time: str) -> datetime:
    """Strict VN-time parse (422 on impossible dates/times) and reject slots that are not in the future."""
    try:
        start_at = parse_vn_slot_datetime(date_str, start_time)
    except ValueError as exc:
        raise AppError(422, "VALIDATION_ERROR", "Ngày hoặc giờ của suất không hợp lệ.") from exc
    if start_at <= utc_now():
        raise AppError(422, "VALIDATION_ERROR", "Không thể tạo suất trong quá khứ.")
    return start_at


def _check_slot_capacity(tour: Tour, capacity: int) -> None:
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
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")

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
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")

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
    if not tour or tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu suất trải nghiệm này.")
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
    if not tour or tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu suất trải nghiệm này.")
    next_cap = max(slot.booked_count, min(tour.max_capacity, slot.capacity + delta))
    slot.capacity = next_cap
    if slot.status == "full" and slot.booked_count < slot.capacity:
        slot.status = "open"
    elif slot.status == "open" and slot.booked_count >= slot.capacity:
        slot.status = "full"
    db.commit()
    return serialize_session(slot)
