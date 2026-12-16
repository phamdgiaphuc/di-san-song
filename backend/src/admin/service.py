import uuid
from typing import Any

from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import User
from src.auth.service import build_user_profile, get_user_roles
from src.booking.models import Booking
from src.booking.service import confirm_booking_in_txn, serialize_booking
from src.common.errors import AppError
from src.common.models import get_all_latest_configs, get_config_value, set_config_value
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.outbox.service import relay_pending_events
from src.payment.models import Payment, RefundPolicy
from src.tour.models import Provider, Tour
from src.tour.models import TourRevision
from src.tour.service import apply_tour_changes, serialize_provider, serialize_revision, serialize_tour

ALLOWED_CONFIG_KEYS = {
    "default_commission_rate",
    "booking_hold_minutes",
    "booking_max_pending_holds_per_user",
    "refund_large_threshold_vnd",
    "refund_preview_ttl_minutes",
    "checkin_grace_minutes",
}


# key -> (min, max) inclusive. Every configurable value is a whole number.
CONFIG_BOUNDS: dict[str, tuple[int, int]] = {
    "default_commission_rate": (0, 50),
    "booking_hold_minutes": (1, 1440),
    "booking_max_pending_holds_per_user": (1, 50),
    "refund_large_threshold_vnd": (0, 10_000_000_000),
    "refund_preview_ttl_minutes": (1, 1440),
    "checkin_grace_minutes": (0, 1440),
}


def _validate_config_value(key: str, value: Any) -> None:
    low, high = CONFIG_BOUNDS[key]
    if isinstance(value, bool) or not isinstance(value, int) or not (low <= value <= high):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            f"Giá trị của '{key}' phải là số nguyên từ {low} đến {high}.",
        )


def verify_provider_action(
    db: Session,
    *,
    provider_id: str,
    admin_id: str,
    action: str,
    notes: str | None = None,
    commission_rate: int | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    provider = db.query(Provider).filter(Provider.id == provider_id).first()
    if not provider:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy hồ sơ làng nghề.")
    if action not in ("approve", "reject"):
        raise AppError(422, "VALIDATION_ERROR", "Hành động chỉ nhận 'approve' hoặc 'reject'.")
    if action == "reject" and not (notes or "").strip():
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do từ chối hồ sơ.")

    old_val = {
        "verification_status": provider.verification_status,
        "commission_rate": provider.commission_rate,
    }
    provider.verification_status = "approved" if action == "approve" else "rejected"
    provider.verification_notes = (notes or "").strip() or None
    provider.verified_by = admin_id
    provider.verified_at = utc_now()
    if commission_rate is not None:
        if not (0 <= commission_rate <= 50):
            raise AppError(422, "VALIDATION_ERROR", "Tỷ lệ chiết khấu phải từ 0% đến 50%.")
        provider.commission_rate = commission_rate

    write_audit_log(
        db,
        actor_id=admin_id,
        action="APPROVE" if action == "approve" else "REJECT",
        entity_type="provider",
        entity_id=provider.id,
        old_value=old_val,
        new_value={
            "verification_status": provider.verification_status,
            "commission_rate": provider.commission_rate,
            "notes": provider.verification_notes,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(provider)
    return serialize_provider(provider, include_private=True)


def moderate_tour_action(
    db: Session,
    *,
    tour_id: str,
    admin_id: str,
    action: str,
    notes: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")

    old_status = tour.status
    audit_action_map = {
        "publish": "APPROVE",
        "reject": "REJECT",
        "suspend": "SUSPEND",
        "reinstate": "REINSTATE",
        "archive": "ARCHIVE",
    }
    if action not in audit_action_map:
        raise AppError(422, "VALIDATION_ERROR", "Hành động kiểm duyệt tour không hợp lệ.")

    if action == "publish":
        if tour.status not in ("pending_review", "draft"):
            raise AppError(409, "BAD_STATE", f"Không thể duyệt xuất bản từ trạng thái {tour.status}.")
        tour.status = "published"
        tour.is_active = True  # approval puts it live, even if the provider had hidden the draft
        tour.published_at = utc_now()
    elif action == "reject":
        if not (notes or "").strip():
            raise AppError(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối tour.")
        tour.status = "draft"
    elif action == "suspend":
        if tour.status != "published":
            raise AppError(409, "BAD_STATE", "Chỉ có thể tạm đình chỉ tour đang published.")
        tour.status = "suspended"
    elif action == "reinstate":
        if tour.status != "suspended":
            raise AppError(409, "BAD_STATE", "Chỉ có thể khôi phục tour đang suspended.")
        tour.status = "published"
    elif action == "archive":
        tour.status = "archived"
        tour.is_active = False

    if notes is not None:
        tour.review_notes = notes.strip() or None

    write_audit_log(
        db,
        actor_id=admin_id,
        action=audit_action_map[action],
        entity_type="tour",
        entity_id=tour.id,
        old_value={"status": old_status},
        new_value={"status": tour.status, "review_notes": tour.review_notes},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(tour)
    return serialize_tour(tour, include_private=True)


def review_tour_revision(
    db: Session,
    *,
    tour_id: str,
    admin_id: str,
    action: str,
    notes: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    if action not in ("approve", "reject"):
        raise AppError(422, "VALIDATION_ERROR", "Hành động duyệt bản sửa không hợp lệ.")
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    revision = (
        db.query(TourRevision)
        .filter(TourRevision.tour_id == tour_id, TourRevision.status == "pending")
        .first()
    )
    if not revision:
        raise AppError(409, "BAD_STATE", "Tour này không có bản sửa nào đang chờ duyệt.")
    if action == "reject" and not (notes or "").strip():
        raise AppError(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối bản sửa.")

    old_value = {"title": tour.title, "price_per_person": tour.price_per_person}
    if action == "approve":
        apply_tour_changes(db, tour, revision.payload)
    revision.status = "approved" if action == "approve" else "rejected"
    revision.review_notes = (notes or "").strip() or None
    revision.reviewed_by = admin_id
    revision.reviewed_at = utc_now()

    write_audit_log(
        db,
        actor_id=admin_id,
        action="TOUR_REVISION_" + action.upper(),
        entity_type="tour",
        entity_id=tour.id,
        old_value=old_value,
        new_value={"revision_id": revision.id, "changes": revision.payload, "notes": revision.review_notes},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(tour)
    return {"tour": serialize_tour(tour, include_private=True), "revision": serialize_revision(revision)}


def admin_user_action(
    db: Session,
    *,
    target_user_id: str,
    admin_id: str,
    admin_roles: list[str],
    action: str,
    reason: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    if action == "delete" and "super_admin" not in admin_roles:
        raise AppError(403, "FORBIDDEN", "Chỉ Super Admin mới được phép xóa tài khoản.")
    if action not in ("lock", "unlock", "delete"):
        raise AppError(422, "VALIDATION_ERROR", "Hành động tài khoản không hợp lệ.")

    user = db.query(User).filter(User.id == target_user_id).first()
    if not user:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tài khoản.")
    if user.id == admin_id and action in ("lock", "delete"):
        raise AppError(
            409,
            "SELF_ACTION",
            "Không thể tự khóa hoặc tự xóa tài khoản Super Admin đang đăng nhập.",
        )

    if "super_admin" not in admin_roles and "super_admin" in get_user_roles(db, user.id):
        raise AppError(403, "FORBIDDEN", "Chỉ Super Admin mới được thao tác trên tài khoản Super Admin.")

    old_val = {"status": user.status}
    if action == "lock":
        user.status = "locked"
    elif action == "unlock":
        user.status = "active"
    elif action == "delete":
        user.status = "deleted"
        user.deleted_at = utc_now()
    write_audit_log(
        db,
        actor_id=admin_id,
        action=action.upper(),
        entity_type="user",
        entity_id=user.id,
        old_value=old_val,
        new_value={"status": user.status, "reason": reason},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {"user": build_user_profile(db, user)}


def admin_confirm_booking_payment(
    db: Session,
    *,
    booking_id: str,
    admin_id: str,
    note: str | None = None,
    allow_expired_override: bool = False,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    """Fix Bug #1: Only Super Admin (via admin-api) may manually confirm payment."""
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.status != "pending":
        raise AppError(
            409,
            "BAD_STATE",
            f"Chỉ có thể xác nhận thanh toán cho đơn pending (hiện tại: {booking.status}).",
        )
    now = utc_now()
    if ensure_utc(booking.hold_expires_at) < now and not allow_expired_override:
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đã quá hạn giữ chỗ 15 phút. Bật xác nhận ngoại lệ hoặc chạy sweeper.",
        )

    payment = (
        db.query(Payment)
        .filter(Payment.booking_id == booking.id)
        .order_by(Payment.created_at.desc())
        .first()
    )
    txn_code = f"ADMIN-CONF-{uuid.uuid4().hex[:8].upper()}"
    confirm_booking_in_txn(
        db,
        booking=booking,
        payment=payment,
        transaction_code=txn_code,
        gateway_response={"confirmed_by_admin": admin_id, "note": note or ""},
    )
    write_audit_log(
        db,
        actor_id=admin_id,
        action="ADMIN_CONFIRM_PAYMENT",
        entity_type="booking",
        entity_id=booking.id,
        old_value={"status": "pending"},
        new_value={"status": "confirmed", "transaction_code": txn_code, "note": note},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    relay_pending_events(db)
    db.commit()
    db.refresh(booking)
    return serialize_booking(db, booking)


def get_system_configs_list(db: Session) -> list[dict[str, Any]]:
    latest = get_all_latest_configs(db)
    return [
        {
            "key": k,
            "version": cfg.version,
            "value": cfg.value,
            "changed_by": cfg.changed_by,
            "updated_at": to_utc_iso(cfg.created_at),
        }
        for k, cfg in sorted(latest.items())
    ]


def update_system_config_value(
    db: Session,
    *,
    key: str,
    value: Any,
    reason: str,
    admin_id: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    if key not in ALLOWED_CONFIG_KEYS:
        raise AppError(422, "VALIDATION_ERROR", f"Khóa cấu hình '{key}' không được phép sửa.")
    if not reason.strip():
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập lý do thay đổi cấu hình.")
    _validate_config_value(key, value)
    old_val = get_config_value(db, key, None)
    entry = set_config_value(db, key, value, changed_by=admin_id)
    write_audit_log(
        db,
        actor_id=admin_id,
        action="CONFIG_UPDATE",
        entity_type="system_config",
        entity_id=key,
        old_value={"value": old_val},
        new_value={"value": value, "version": entry.version, "reason": reason.strip()},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {
        "key": entry.key,
        "version": entry.version,
        "value": entry.value,
        "changed_by": entry.changed_by,
        "updated_at": to_utc_iso(entry.created_at),
    }


def replace_refund_policies(
    db: Session,
    *,
    policies: list[dict[str, Any]],
    admin_id: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> list[dict[str, Any]]:
    old_rows = [
        {"hours_before": p.hours_before, "refund_percent": p.refund_percent}
        for p in db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
    ]
    db.query(RefundPolicy).delete()
    for p in policies:
        db.add(
            RefundPolicy(
                hours_before=int(p["hours_before"]),
                refund_percent=int(p["refund_percent"]),
                description=p.get("description"),
                is_default=True,
            )
        )
    write_audit_log(
        db,
        actor_id=admin_id,
        action="REFUND_POLICY_UPDATE",
        entity_type="refund_policy",
        old_value={"policies": old_rows},
        new_value={"policies": policies},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return [
        {
            "id": p.id,
            "hours_before": p.hours_before,
            "refund_percent": p.refund_percent,
            "description": p.description,
        }
        for p in db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
    ]
