import re
import unicodedata
import uuid
from collections.abc import Iterable
from datetime import timedelta
from typing import Any

from sqlalchemy import case, func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.auth.models import User
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now

from .models import Category, Provider, Tour, TourRevision, TourSession, ensure_tour_schema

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


def get_provider_stamp_stats_map(
    db: Session, provider_ids: Iterable[str]
) -> dict[str, tuple[int, int]]:
    """Return {provider_id: (total_stamps_issued, distinct_stamped_visitors)} in one batched query."""
    ids = list(dict.fromkeys(pid for pid in provider_ids if pid))
    if not ids:
        return {}
    from src.passport.models import PassportStamp

    rows = (
        db.query(
            PassportStamp.provider_id,
            func.count(PassportStamp.id),
            func.count(func.distinct(PassportStamp.user_id)),
        )
        .join(User, User.id == PassportStamp.user_id)
        .filter(
            PassportStamp.provider_id.in_(ids),
            User.deleted_at.is_(None),
        )
        .group_by(PassportStamp.provider_id)
        .all()
    )
    return {str(pid): (int(total or 0), int(distinct_users or 0)) for pid, total, distinct_users in rows}


def get_provider_craft_status_counts(db: Session, provider_id: str) -> dict[str, int]:
    from src.booking.models import Booking

    craft_counts = {
        "none": 0,
        "crafting": 0,
        "ready_pickup": 0,
        "shipped": 0,
        "delivered": 0,
    }
    for st, cnt in (
        db.query(Booking.craft_status, func.count(Booking.id))
        .filter(
            Booking.provider_id == provider_id,
            Booking.status.in_(["checked_in", "completed"]),
        )
        .group_by(Booking.craft_status)
        .all()
    ):
        key = str(st or "none")
        craft_counts[key] = int(cnt or 0)
    return craft_counts


def serialize_provider(
    p: Provider,
    include_private: bool = False,
    *,
    stamp_stats: tuple[int, int] | None = None,
    craft_status_counts: dict[str, int] | None = None,
) -> dict[str, Any]:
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
        "description": p.description or "",
        "verification_status": p.verification_status,
        "community_score": p.community_score,
        "experience_score": p.experience_score,
        "stamp_title": p.stamp_title,
        "stamp_location": p.stamp_location,
        "total_stamps_issued": int(stamp_stats[0]) if stamp_stats else 0,
        "stamped_visitors_count": int(stamp_stats[1]) if stamp_stats else 0,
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
        if craft_status_counts is not None:
            data["craft_status_counts"] = craft_status_counts
    return data


def update_provider_profile(
    db: Session,
    provider: Provider,
    body: Any,
) -> dict[str, Any]:
    if provider.verification_status == "rejected":
        raise AppError(
            403,
            "FORBIDDEN",
            "Hồ sơ làng nghề đã bị từ chối nên không thể cập nhật nội dung giới thiệu.",
        )
    managed = db.query(Provider).filter(Provider.id == provider.id).first()
    if not managed or not managed.is_active:
        raise AppError(
            403,
            "FORBIDDEN",
            "Hồ sơ làng nghề không tồn tại hoặc đã bị vô hiệu hóa.",
        )
    if managed.verification_status == "rejected":
        raise AppError(
            403,
            "FORBIDDEN",
            "Hồ sơ làng nghề đã bị từ chối nên không thể cập nhật nội dung giới thiệu.",
        )
    if body.description is not None:
        normalized = (
            body.description.replace("\x00", "")
            .replace("\r\n", "\n")
            .replace("\r", "\n")
            .strip()
        )
        managed.description = normalized or None
    managed.updated_at = utc_now()
    db.commit()
    db.refresh(managed)

    stamp_stats = get_provider_stamp_stats_map(db, [managed.id]).get(managed.id, (0, 0))
    craft_counts = get_provider_craft_status_counts(db, managed.id)
    return {
        "provider": serialize_provider(
            managed,
            include_private=True,
            stamp_stats=stamp_stats,
            craft_status_counts=craft_counts,
        )
    }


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
        data["auto_delete_at"] = to_utc_iso(t.auto_delete_at)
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
        .join(User, User.id == Provider.user_id)
        .filter(
            Provider.verification_status == "approved",
            Provider.is_active.is_(True),
            User.status == "active",
            User.deleted_at.is_(None),
        )
        .all()
    )
    approved_ids = {p.id for p in providers}
    tours = (
        db.query(Tour)
        .filter(
            Tour.status == "published",
            Tour.is_active.is_(True),
            Tour.provider_id.in_(approved_ids),
        )
        .order_by(Tour.created_at.desc())
        .all()
        if approved_ids
        else []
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
    slot_cutoff = utc_now() - timedelta(days=7)
    slots = (
        db.query(TourSession)
        .filter(
            TourSession.tour_id.in_(tour_ids),
            TourSession.start_at >= slot_cutoff,
        )
        .order_by(TourSession.date.asc(), TourSession.start_time.asc())
        .all()
        if tour_ids
        else []
    )
    stamp_map = get_provider_stamp_stats_map(db, approved_ids)
    return {
        "providers": [serialize_provider(p, stamp_stats=stamp_map.get(p.id)) for p in providers],
        "tours": [serialize_tour(t) for t in tours],
        "slots": [serialize_session(s) for s in slots],
    }


def _expire_cached_session(db: Session, session_id: str) -> None:
    """Expire an already-loaded TourSession in the identity map without extra SELECT queries."""
    key = db.identity_key(TourSession, (session_id,))
    cached = db.identity_map.get(key)
    if cached is not None:
        db.expire(cached)


def reserve_seats(db: Session, session_id: str, guests: int) -> None:
    """Single-SQL atomic conditional UPDATE preventing oversell (Constitution I)."""
    if guests <= 0:
        raise AppError(422, "VALIDATION_ERROR", "Số khách phải lớn hơn 0.")

    now_ts = utc_now()
    new_booked = TourSession.booked_count + guests
    stmt = (
        update(TourSession)
        .where(
            TourSession.id == session_id,
            TourSession.status == "open",
            TourSession.is_locked.is_(False),
            TourSession.start_at > now_ts,
            (TourSession.capacity - TourSession.booked_count) >= guests,
        )
        .values(
            booked_count=new_booked,
            status=case(
                (new_booked >= TourSession.capacity, "full"),
                else_=TourSession.status,
            ),
            updated_at=now_ts,
        )
        .execution_options(synchronize_session=False, skip_catalog_invalidation=True)
    )
    res = db.execute(stmt)
    if res.rowcount != 1:
        raise AppError(
            409,
            "SLOT_UNAVAILABLE",
            "Suất trải nghiệm đã đủ chỗ hoặc không còn mở đặt.",
        )

    _expire_cached_session(db, session_id)
    db.flush()


def _validate_image_url(url: str | None) -> str | None:
    cleaned = (url or "").strip()
    if not cleaned:
        return None
    if len(cleaned) > 500 or any(ord(ch) < 32 for ch in cleaned):
        raise AppError(422, "VALIDATION_ERROR", "Đường dẫn ảnh không hợp lệ.")
    lower = cleaned.lower()
    if lower.startswith("//"):
        raise AppError(422, "VALIDATION_ERROR", "Đường dẫn ảnh không hợp lệ.")
    allowed_prefixes = ("https://", "http://", "/uploads/", "/src/assets/")
    if not any(lower.startswith(prefix) for prefix in allowed_prefixes):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Đường dẫn ảnh chỉ chấp nhận https://, http:// hoặc ảnh đã tải lên hệ thống.",
        )
    return cleaned


def release_seats(db: Session, session_id: str, guests: int) -> None:
    """Single-SQL atomic seat release without going negative or extra SELECTs."""
    if guests <= 0:
        return
    now = utc_now()
    new_booked = case(
        (TourSession.booked_count > guests, TourSession.booked_count - guests),
        else_=0,
    )
    db.execute(
        update(TourSession)
        .where(TourSession.id == session_id)
        .values(
            booked_count=new_booked,
            status=case(
                (
                    (TourSession.status == "full") & (new_booked < TourSession.capacity),
                    "open",
                ),
                else_=TourSession.status,
            ),
            updated_at=now,
        )
        .execution_options(synchronize_session=False, skip_catalog_invalidation=True)
    )
    _expire_cached_session(db, session_id)
    db.flush()


def _ensure_category(db: Session, craft: str) -> str:
    code = CRAFT_TO_CATEGORY.get(craft) or slugify(craft).replace("-", "_")[:35]
    if not db.query(Category).filter(Category.code == code).first():
        db.add(Category(code=code, name=craft, display_order=99, is_active=True))
        db.flush()
    return code


def _validate_tour_values(
    *,
    title: str | None = None,
    craft: str | None = None,
    description: str | None = None,
    price_per_person: int | None = None,
    duration_minutes: int | None = None,
    max_capacity: int | None = None,
    group_discount_min_guests: int | None = None,
    group_discount_percent: int | None = None,
    addons: list[Any] | None = None,
) -> None:
    if title is not None and len(title.strip()) < 3:
        raise AppError(422, "VALIDATION_ERROR", "Tên trải nghiệm cần có ít nhất 3 ký tự.")
    if craft is not None and not craft.strip():
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng chọn nhóm nghề thủ công.")
    if description is not None and len(description.strip()) < 5:
        raise AppError(422, "VALIDATION_ERROR", "Mô tả chi tiết cần có ít nhất 5 ký tự.")
    if price_per_person is not None and price_per_person <= 0:
        raise AppError(422, "VALIDATION_ERROR", "Giá trải nghiệm phải lớn hơn 0 VND.")
    if duration_minutes is not None and not (1 <= duration_minutes <= 720):
        raise AppError(422, "VALIDATION_ERROR", "Thời lượng trải nghiệm phải từ 1 đến 720 phút.")
    if max_capacity is not None and not (1 <= max_capacity <= 100):
        raise AppError(422, "VALIDATION_ERROR", "Sức chứa tối đa của tour phải từ 1 đến 100 khách.")
    if group_discount_min_guests is not None and not (2 <= group_discount_min_guests <= 50):
        raise AppError(422, "VALIDATION_ERROR", "Số khách áp dụng ưu đãi nhóm phải từ 2 đến 50.")
    if group_discount_percent is not None and not (1 <= group_discount_percent <= 50):
        raise AppError(422, "VALIDATION_ERROR", "Mức giảm giá nhóm phải từ 1% đến 50%.")
    if addons is not None:
        for addon in addons:
            if not addon.name.strip():
                raise AppError(422, "VALIDATION_ERROR", "Tên dịch vụ bổ sung không được để trống.")
            if addon.price < 0:
                raise AppError(422, "VALIDATION_ERROR", "Giá dịch vụ bổ sung không được âm.")


def create_provider_tour(
    db: Session,
    provider: Provider,
    body: Any,
    *,
    idempotency_key: str | None = None,
) -> tuple[dict[str, Any], bool]:
    ensure_tour_schema(db.get_bind())
    if body.submit_for_review and provider.verification_status != "approved":
        raise AppError(
            403,
            "FORBIDDEN",
            "Làng nghề cần được Admin duyệt hồ sơ trước khi gửi duyệt tour.",
        )
    _validate_tour_values(
        title=body.title,
        craft=body.craft,
        description=body.description,
        price_per_person=body.price_per_person,
        duration_minutes=body.duration_minutes,
        max_capacity=body.max_capacity,
        group_discount_min_guests=body.group_discount_min_guests,
        group_discount_percent=body.group_discount_percent,
        addons=body.addons,
    )

    idem = (idempotency_key or "").strip()[:64] or None
    if idem:
        existing_idem = (
            db.query(Tour)
            .filter(
                Tour.provider_id == provider.id,
                Tour.idempotency_key == idem,
                Tour.status != "deleted",
            )
            .first()
        )
        if existing_idem:
            return serialize_tour(existing_idem, include_private=True), True

    # Anti-spam dedupe window: identical tour submitted within 15s returns the existing one.
    clean_title = body.title.strip()
    clean_craft = body.craft.strip()
    clean_desc = body.description.strip()
    recent_cutoff = utc_now() - timedelta(seconds=15)
    recent_tours = (
        db.query(Tour)
        .filter(
            Tour.provider_id == provider.id,
            Tour.status.in_(["draft", "pending_review"]),
            Tour.created_at >= recent_cutoff,
        )
        .order_by(Tour.created_at.desc())
        .all()
    )
    for rt in recent_tours:
        if (
            rt.title.strip().lower() == clean_title.lower()
            and rt.craft == clean_craft
            and rt.price_per_person == body.price_per_person
            and rt.duration_minutes == body.duration_minutes
            and rt.max_capacity == body.max_capacity
            and rt.description.strip() == clean_desc
        ):
            return serialize_tour(rt, include_private=True), True

    category_id = _ensure_category(db, clean_craft)
    slug = f"{slugify(clean_title)}-{uuid.uuid4().hex[:6]}"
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
        craft=clean_craft,
        title=clean_title,
        slug=slug,
        description=clean_desc,
        price_per_person=body.price_per_person,
        max_capacity=body.max_capacity,
        duration_minutes=body.duration_minutes,
        status=status,
        idempotency_key=idem,
        is_active=True,
        image_url=_validate_image_url(body.image_url) or DEFAULT_IMAGE_BY_CRAFT.get(clean_craft),
        highlights=[h.strip() for h in body.highlights if h.strip()],
        addons=addons,
        group_discount_min_guests=body.group_discount_min_guests,
        group_discount_percent=body.group_discount_percent,
    )
    db.add(tour)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idem:
            existing_after = (
                db.query(Tour)
                .filter(
                    Tour.provider_id == provider.id,
                    Tour.idempotency_key == idem,
                    Tour.status != "deleted",
                )
                .first()
            )
            if existing_after:
                return serialize_tour(existing_after, include_private=True), True
        raise
    db.refresh(tour)
    return serialize_tour(tour, include_private=True), False


def _collect_tour_changes(body: Any) -> dict[str, Any]:
    """Validate + normalise the fields the provider actually sent (JSON-serialisable)."""
    _validate_tour_values(
        title=body.title,
        craft=body.craft,
        description=body.description,
        price_per_person=body.price_per_person,
        duration_minutes=body.duration_minutes,
        max_capacity=body.max_capacity,
        group_discount_min_guests=body.group_discount_min_guests,
        group_discount_percent=body.group_discount_percent,
        addons=body.addons,
    )
    changes: dict[str, Any] = {}
    if body.title is not None:
        changes["title"] = body.title.strip()
    if body.craft is not None:
        changes["craft"] = body.craft.strip()
    if body.duration_minutes is not None:
        changes["duration_minutes"] = body.duration_minutes
    if body.price_per_person is not None:
        changes["price_per_person"] = body.price_per_person
    if body.max_capacity is not None:
        changes["max_capacity"] = body.max_capacity
    if body.description is not None:
        changes["description"] = body.description.strip()
    if body.highlights is not None:
        changes["highlights"] = [h.strip() for h in body.highlights if h.strip()]
    if body.image_url is not None:
        changes["image_url"] = _validate_image_url(body.image_url)
    if body.group_discount_min_guests is not None:
        changes["group_discount_min_guests"] = body.group_discount_min_guests
    if body.group_discount_percent is not None:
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
    if "duration_minutes" in changes and changes["duration_minutes"] is not None:
        from src.booking.models import Booking

        now = utc_now()
        new_dur = timedelta(minutes=max(1, int(changes["duration_minutes"])))
        future_sessions = (
            db.query(TourSession)
            .filter(
                TourSession.tour_id == tour.id,
                TourSession.status.in_(["open", "full"]),
                TourSession.start_at > now,
            )
            .all()
        )
        for sess in future_sessions:
            sess_start = ensure_utc(sess.start_at)
            new_end = sess_start + new_dur
            sess.end_at = new_end
            for bk in (
                db.query(Booking)
                .filter(
                    Booking.session_id == sess.id,
                    Booking.status.in_(["pending", "confirmed"]),
                )
                .all()
            ):
                if bk.slot_start_at is None or ensure_utc(bk.slot_start_at) == sess_start:
                    bk.slot_end_at = new_end


def assert_tour_max_capacity_allows_open_slots(
    db: Session, tour_id: str, new_max_capacity: int, *, now: Any = None
) -> None:
    """Block lowering tour.max_capacity below any open/full upcoming slot's capacity."""
    ts = now or utc_now()
    blocking_slot = (
        db.query(TourSession)
        .filter(
            TourSession.tour_id == tour_id,
            TourSession.status.in_(["open", "full"]),
            TourSession.start_at > ts,
            TourSession.capacity > new_max_capacity,
        )
        .order_by(TourSession.capacity.desc())
        .first()
    )
    if blocking_slot:
        raise AppError(
            409,
            "BAD_STATE",
            f"Không thể giảm sức chứa tối đa xuống {new_max_capacity} vì đang có suất mở tương lai ({blocking_slot.date} {blocking_slot.start_time}) có sức chứa {blocking_slot.capacity} khách.",
        )


# Published (or suspended) tours move to pending_review on edit until Admin approves or rejects.
REVISION_GATED_STATUSES = ("published", "suspended")


def tour_honors_holds(db: Session, tour: Tour) -> bool:
    """True for published tours, including ones hidden only while an edit awaits Admin review."""
    if tour.status == "published":
        return True
    if tour.status != "pending_review":
        return False
    return (
        db.query(TourRevision.id)
        .filter(
            TourRevision.tour_id == tour.id,
            TourRevision.status == "pending",
            TourRevision.previous_status == "published",
        )
        .first()
        is not None
    )


def update_provider_tour(
    db: Session, provider: Provider, tour_id: str, body: Any
) -> dict[str, Any]:
    ensure_tour_schema(db.get_bind())
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền sửa tour của làng nghề khác.")
    if tour.status == "archived":
        raise AppError(409, "TOUR_ARCHIVED", "Tour đã lưu trữ ở chế độ chỉ đọc.")
    if tour.status == "rejected":
        raise AppError(
            409,
            "BAD_STATE",
            "Tour đã bị từ chối và đang chờ xóa tự động.",
        )
    if tour.status == "pending_review":
        raise AppError(
            409,
            "BAD_STATE",
            "Tour đang chờ Admin duyệt, không thể chỉnh sửa trong lúc chờ xét duyệt.",
        )

    changes = _collect_tour_changes(body)
    if "max_capacity" in changes:
        assert_tour_max_capacity_allows_open_slots(db, tour.id, int(changes["max_capacity"]))

    if tour.status in REVISION_GATED_STATUSES:
        effective_changes = {k: v for k, v in changes.items() if getattr(tour, k) != v}
        if not effective_changes:
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Chưa có thay đổi nào so với nội dung hiện tại của tour.",
            )
        previous_status = tour.status
        revision = (
            db.query(TourRevision)
            .filter(TourRevision.tour_id == tour.id, TourRevision.status == "pending")
            .first()
        )
        if revision:
            revision.payload = {**revision.payload, **effective_changes}
            revision.previous_status = previous_status
        else:
            revision = TourRevision(
                tour_id=tour.id,
                provider_id=provider.id,
                payload=effective_changes,
                status="pending",
                previous_status=previous_status,
            )
            db.add(revision)
        # Hide tour from Users immediately while waiting for Admin review of the update.
        tour.status = "pending_review"
        tour.review_notes = None
        tour.auto_delete_at = None
        db.commit()
        db.refresh(tour)
        db.refresh(revision)
        return {
            "tour": serialize_tour(tour, include_private=True),
            "revision": serialize_revision(revision),
        }

    apply_tour_changes(db, tour, changes)
    if getattr(body, "submit_for_review", False) and provider.verification_status == "approved":
        tour.status = "pending_review"
        tour.auto_delete_at = None
    db.commit()
    db.refresh(tour)
    return {"tour": serialize_tour(tour, include_private=True)}


def submit_tour_for_review(db: Session, provider: Provider, tour_id: str) -> dict[str, Any]:
    ensure_tour_schema(db.get_bind())
    if provider.verification_status != "approved":
        raise AppError(403, "FORBIDDEN", "Làng nghề phải được duyệt trước khi gửi duyệt tour.")
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    if tour.status != "draft":
        raise AppError(409, "BAD_STATE", f"Không thể gửi duyệt tour từ trạng thái {tour.status}.")
    tour.status = "pending_review"
    tour.auto_delete_at = None
    db.commit()
    db.refresh(tour)
    return serialize_tour(tour, include_private=True)


def toggle_tour_active(db: Session, provider: Provider, tour_id: str) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if tour.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu tour này.")
    if tour.status in ("archived", "suspended", "rejected"):
        raise AppError(
            409,
            "BAD_STATE",
            f"Không thể bật/tắt tour đang ở trạng thái {tour.status}.",
        )
    tour.is_active = not tour.is_active
    db.commit()
    db.refresh(tour)
    return serialize_tour(tour, include_private=True)


