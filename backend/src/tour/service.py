import re
import unicodedata
import uuid
from typing import Any

from sqlalchemy import case, update
from sqlalchemy.orm import Session

from src.auth.models import User
from src.common.errors import AppError
from src.common.time_utils import to_utc_iso, utc_now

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


def _validate_image_url(url: str | None) -> str | None:
    cleaned = (url or "").strip()
    if not cleaned:
        return None
    if len(cleaned) > 1000 or any(ord(ch) < 32 for ch in cleaned):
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
    """Atomically release seats back to tour_sessions without going negative."""
    if guests <= 0:
        return
    now = utc_now()
    db.execute(
        update(TourSession)
        .where(TourSession.id == session_id)
        .values(
            booked_count=case(
                (TourSession.booked_count > guests, TourSession.booked_count - guests),
                else_=0,
            ),
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    db.execute(
        update(TourSession)
        .where(
            TourSession.id == session_id,
            TourSession.status == "full",
            TourSession.booked_count < TourSession.capacity,
        )
        .values(status="open", updated_at=now)
        .execution_options(synchronize_session=False)
    )
    session = db.get(TourSession, session_id)
    if session is not None:
        db.refresh(session)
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
        image_url=_validate_image_url(body.image_url) or DEFAULT_IMAGE_BY_CRAFT.get(body.craft),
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
        changes["image_url"] = _validate_image_url(body.image_url)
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
    if tour.status == "pending_review":
        raise AppError(
            409,
            "BAD_STATE",
            "Tour đang chờ Admin duyệt, không thể chỉnh sửa trong lúc chờ xét duyệt.",
        )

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
    if tour.status in ("archived", "suspended"):
        raise AppError(
            409,
            "BAD_STATE",
            f"Không thể bật/tắt tour đang ở trạng thái {tour.status}.",
        )
    tour.is_active = not tour.is_active
    db.commit()
    return serialize_tour(tour, include_private=True)


