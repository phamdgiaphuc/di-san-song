import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import User, UserRole
from src.auth.service import build_user_profile, get_user_roles, revoke_user_sessions
from src.booking.models import Booking
from src.booking.service import confirm_booking_in_txn, serialize_booking
from src.common.errors import AppError
from src.common.models import get_all_latest_configs, get_config_value, set_config_value
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.passport.models import Review, WeeklyRanking
from src.payment.models import Payment, Refund, RefundPolicy
from src.payment.service import create_cancellation_refunds_for_booking
from src.scheduler.jobs import expire_booking_if_past_hold
from src.security.pii import mask_email, mask_phone
from src.tour.deletion import (
    cancel_provider_active_bookings,
    cancel_tour_active_bookings,
    delete_tour_cascade,
)
from src.tour.models import Provider, Tour, TourRevision, TourSession, Wishlist, ensure_tour_schema
from src.tour.service import (
    apply_tour_changes,
    assert_tour_max_capacity_allows_open_slots,
    release_seats,
    serialize_provider,
    serialize_revision,
    serialize_tour,
    tour_honors_holds,
)

REJECTED_TOUR_AUTO_DELETE_SECONDS = 10

ALLOWED_CONFIG_KEYS = {
    "default_commission_rate",
    "booking_hold_minutes",
    "booking_max_pending_holds_per_user",
    "refund_large_threshold_vnd",
    "refund_preview_ttl_minutes",
    "checkin_grace_minutes",
    "unpaid_booking_cleanup_hours",
}


# key -> (min, max) inclusive. Every configurable value is a whole number.
CONFIG_BOUNDS: dict[str, tuple[int, int]] = {
    "default_commission_rate": (0, 50),
    "booking_hold_minutes": (1, 1440),
    "booking_max_pending_holds_per_user": (1, 50),
    "refund_large_threshold_vnd": (0, 10_000_000_000),
    "refund_preview_ttl_minutes": (1, 1440),
    "checkin_grace_minutes": (0, 1440),
    "unpaid_booking_cleanup_hours": (24, 720),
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
    owner = db.query(User).filter(User.id == provider.user_id).first()
    if not owner or owner.status == "deleted" or owner.deleted_at is not None:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy hồ sơ làng nghề.")
    if owner.status != "active" and action == "approve":
        raise AppError(409, "BAD_STATE", "Không thể phê duyệt hồ sơ của tài khoản đang bị khóa.")
    if action not in ("approve", "reject"):
        raise AppError(422, "VALIDATION_ERROR", "Hành động chỉ nhận 'approve' hoặc 'reject'.")
    if action == "reject" and provider.verification_status == "approved":
        raise AppError(
            409,
            "BAD_STATE",
            "Không thể từ chối hồ sơ làng nghề đã được phê duyệt. Vui lòng sử dụng chức năng Khóa hoặc Xóa tài khoản.",
        )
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
    ensure_tour_schema(db.get_bind())
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()
    owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if not provider or not owner or owner.status == "deleted" or owner.deleted_at is not None:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if action in ("publish", "reinstate") and (not provider.is_active or owner.status != "active"):
        raise AppError(409, "BAD_STATE", "Tài khoản làng nghề đang bị khóa hoặc đã vô hiệu hóa.")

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

    # If this tour has a pending update revision, publish/reject delegates to review_tour_revision
    # so approving applies the update and rejecting restores the original tour intact.
    pending_rev = (
        db.query(TourRevision)
        .filter(TourRevision.tour_id == tour.id, TourRevision.status == "pending")
        .first()
    )
    if pending_rev and action in ("publish", "reject"):
        res = review_tour_revision(
            db,
            tour_id=tour.id,
            admin_id=admin_id,
            action="approve" if action == "publish" else "reject",
            notes=notes,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return res["tour"]

    if action == "publish":
        if provider.verification_status != "approved":
            raise AppError(
                409,
                "BAD_STATE",
                "Không thể duyệt xuất bản tour của làng nghề chưa được phê duyệt.",
            )
        if tour.status not in ("pending_review", "draft"):
            raise AppError(409, "BAD_STATE", f"Không thể duyệt xuất bản từ trạng thái {tour.status}.")
        tour.status = "published"
        tour.is_active = True  # approval puts it live, even if the provider had hidden the draft
        tour.published_at = utc_now()
        tour.auto_delete_at = None
    elif action == "reject":
        if tour.status not in ("pending_review", "draft"):
            raise AppError(409, "BAD_STATE", f"Không thể từ chối tour từ trạng thái {tour.status}.")
        if not (notes or "").strip():
            raise AppError(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối tour.")
        tour.status = "rejected"
        tour.is_active = False
        tour.auto_delete_at = utc_now() + timedelta(seconds=REJECTED_TOUR_AUTO_DELETE_SECONDS)
    elif action == "suspend":
        if tour.status != "published":
            raise AppError(409, "BAD_STATE", "Chỉ có thể tạm đình chỉ tour đang published.")
        tour.status = "suspended"
        tour.auto_delete_at = None
        cancel_tour_active_bookings(
            db,
            tour,
            actor_id=admin_id,
            reason=(notes or "").strip() or "Tour bị tạm đình chỉ bởi Quản trị viên.",
            cancelled_reason="tour_suspended",
            include_confirmed=True,
            lock_sessions=False,
        )
    elif action == "reinstate":
        if provider.verification_status != "approved":
            raise AppError(
                409,
                "BAD_STATE",
                "Không thể khôi phục tour của làng nghề chưa được phê duyệt.",
            )
        if tour.status != "suspended":
            raise AppError(409, "BAD_STATE", "Chỉ có thể khôi phục tour đang suspended.")
        tour.status = "published"
        tour.auto_delete_at = None
    elif action == "archive":
        if tour.status == "archived":
            raise AppError(409, "BAD_STATE", "Tour đã ở trạng thái lưu trữ.")
        tour.status = "archived"
        tour.is_active = False
        tour.auto_delete_at = None
        if pending_rev:
            pending_rev.status = "rejected"
            pending_rev.review_notes = "Tour đã được lưu trữ bởi Quản trị viên."
            pending_rev.reviewed_by = admin_id
            pending_rev.reviewed_at = utc_now()
        cancel_tour_active_bookings(
            db,
            tour,
            actor_id=admin_id,
            reason=(notes or "").strip() or "Tour đã bị lưu trữ bởi Quản trị viên.",
            cancelled_reason="tour_archived",
            include_confirmed=True,
            lock_sessions=True,
        )

    if notes is not None:
        tour.review_notes = notes.strip() or None

    new_val: dict[str, Any] = {"status": tour.status, "review_notes": tour.review_notes}
    if tour.status == "rejected" and tour.auto_delete_at is not None:
        new_val["auto_delete_at"] = to_utc_iso(tour.auto_delete_at)

    write_audit_log(
        db,
        actor_id=admin_id,
        action=audit_action_map[action],
        entity_type="tour",
        entity_id=tour.id,
        old_value={"status": old_status},
        new_value=new_val,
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
    ensure_tour_schema(db.get_bind())
    if action not in ("approve", "reject"):
        raise AppError(422, "VALIDATION_ERROR", "Hành động duyệt bản sửa không hợp lệ.")
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()
    owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if not provider or not owner or owner.status == "deleted" or owner.deleted_at is not None:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    if action == "approve" and (
        not provider.is_active
        or provider.verification_status != "approved"
        or owner.status != "active"
    ):
        raise AppError(
            409,
            "BAD_STATE",
            "Tài khoản làng nghề chưa được phê duyệt, đang bị khóa hoặc đã vô hiệu hóa.",
        )
    revision = (
        db.query(TourRevision)
        .filter(TourRevision.tour_id == tour_id, TourRevision.status == "pending")
        .first()
    )
    if not revision:
        raise AppError(409, "BAD_STATE", "Tour này không có bản sửa nào đang chờ duyệt.")
    if action == "reject" and not (notes or "").strip():
        raise AppError(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối bản sửa.")

    now = utc_now()
    old_value = {
        "status": tour.status,
        "title": tour.title,
        "price_per_person": tour.price_per_person,
    }
    if action == "approve":
        if "max_capacity" in revision.payload and revision.payload["max_capacity"] is not None:
            assert_tour_max_capacity_allows_open_slots(
                db, tour.id, int(revision.payload["max_capacity"]), now=now
            )
        apply_tour_changes(db, tour, revision.payload)
        tour.status = "published"
        tour.is_active = True
        if not tour.published_at:
            tour.published_at = now
        tour.auto_delete_at = None
        tour.review_notes = (notes or "").strip() or None
    else:
        # Rejecting an update preserves the original tour info and restores its previous status.
        tour.status = revision.previous_status or "published"
        tour.auto_delete_at = None
        tour.review_notes = (notes or "").strip()

    revision.status = "approved" if action == "approve" else "rejected"
    revision.review_notes = (notes or "").strip() or None
    revision.reviewed_by = admin_id
    revision.reviewed_at = now

    write_audit_log(
        db,
        actor_id=admin_id,
        action="TOUR_REVISION_" + action.upper(),
        entity_type="tour",
        entity_id=tour.id,
        old_value=old_value,
        new_value={
            "revision_id": revision.id,
            "status": tour.status,
            "changes": revision.payload,
            "notes": revision.review_notes,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    db.refresh(tour)
    return {"tour": serialize_tour(tour, include_private=True), "revision": serialize_revision(revision)}


def delete_tour_action(
    db: Session,
    *,
    tour_id: str,
    admin_id: str,
    confirm_title: str | None = None,
    reason: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    """Delete a tour: rejected tours delete immediately; subjective deletions require exact title match."""
    ensure_tour_schema(db.get_bind())
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not tour or tour.status == "deleted":
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first()
    owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if not provider or not owner or owner.status == "deleted" or owner.deleted_at is not None:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tour.")

    if tour.status != "rejected":
        if (confirm_title or "").strip() != tour.title.strip():
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Vui lòng nhập chính xác tên tour để xác nhận xóa.",
            )

    clean_reason = (reason or "").strip() or (
        "Xóa tour đã bị từ chối kiểm duyệt."
        if tour.status == "rejected"
        else "Xóa tour theo quyết định của Quản trị viên."
    )
    res = delete_tour_cascade(
        db,
        tour,
        actor_id=admin_id,
        reason=clean_reason,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {"ok": True, **res}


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

    old_val = {
        "status": user.status,
        "email": mask_email(user.email),
        "phone": mask_phone(user.phone),
    }
    if user.status == "deleted" or user.deleted_at is not None:
        raise AppError(
            409,
            "BAD_STATE",
            "Tài khoản này đã bị xóa vĩnh viễn và không thể thao tác lại.",
        )

    now = utc_now()
    provider = db.query(Provider).filter(Provider.user_id == user.id).first()
    revoked_sessions = 0
    cancelled_bookings = 0

    if action == "lock":
        user.status = "locked"
        revoked_sessions = revoke_user_sessions(db, user.id, now=now)
        if provider:
            provider.is_active = False
            lock_reason = (reason or "").strip() or "Tài khoản làng nghề bị khóa bởi Quản trị viên."
            cancelled_bookings += cancel_provider_active_bookings(
                db,
                provider.id,
                actor_id=admin_id,
                reason=f"Làng nghề bị khóa tài khoản: {lock_reason}",
                cancelled_reason="provider_locked",
                lock_sessions=False,
            )
    elif action == "unlock":
        if user.status != "locked":
            raise AppError(409, "BAD_STATE", "Chỉ có thể mở khóa tài khoản đang bị khóa.")
        user.status = "active"
        if provider:
            provider.is_active = True
    elif action == "delete":
        user.status = "deleted"
        user.deleted_at = now
        # Destroy credentials and scrub login identifiers so the deleted account can never log in
        # and its email/phone are no longer tied to a zombie record.
        user.password_hash = f"!deleted:{uuid.uuid4().hex}"
        user.email = f"deleted+{user.id}@deleted.invalid"
        user.phone = None
        user.cccd = None
        user.avatar_url = None
        user.mfa_enabled = False
        user.mfa_secret = None
        user.email_verified = False
        user.phone_verified = False

        # Past bookings & reviews keep their money/rating trail but scrub all personal & health notes.
        for bk in db.query(Booking).filter(Booking.user_id == user.id).all():
            bk.visitor_name = "Đã xóa"
            bk.visitor_cccd = ""
            bk.visitor_phone = ""
            bk.visitor_email = None
            bk.companions = []
            bk.special_requests = None

        for rev in db.query(Review).filter(Review.user_id == user.id).all():
            rev.visitor_name = "Đã xóa"

        revoked_sessions = revoke_user_sessions(db, user.id, now=now)
        db.query(UserRole).filter(UserRole.user_id == user.id).delete()
        db.query(Wishlist).filter(Wishlist.user_id == user.id).delete()

        # Release seats for pending holds AND cancel future confirmed bookings created by this user.
        active_user_bookings = (
            db.query(Booking)
            .filter(
                Booking.user_id == user.id,
                Booking.status.in_(["pending", "confirmed"]),
            )
            .all()
        )
        user_session_ids = {bk.session_id for bk in active_user_bookings}
        user_session_map = (
            {
                s.id: s
                for s in db.query(TourSession)
                .filter(TourSession.id.in_(user_session_ids))
                .all()
            }
            if user_session_ids
            else {}
        )
        for bk in active_user_bookings:
            sess = user_session_map.get(bk.session_id)
            rescheduled_forward = (
                sess is not None
                and bk.slot_start_at is not None
                and ensure_utc(sess.start_at) > ensure_utc(bk.slot_start_at)
            )
            eff_end = (
                bk.slot_end_at
                if (rescheduled_forward or sess is None) and bk.slot_end_at is not None
                else (sess.end_at if sess is not None else None)
            )
            on_live_cycle = sess is not None and not rescheduled_forward
            if bk.status == "pending":
                claim = db.execute(
                    update(Booking)
                    .where(Booking.id == bk.id, Booking.status == "pending")
                    .values(
                        status="cancelled",
                        cancelled_reason="user_deleted",
                        cancelled_by=admin_id,
                        cancelled_at=now,
                        updated_at=now,
                    )
                    .execution_options(synchronize_session=False)
                )
                if claim.rowcount != 1:
                    continue
                db.refresh(bk)
                if on_live_cycle:
                    release_seats(db, bk.session_id, bk.guest_count)
                pending_pay = (
                    db.query(Payment)
                    .filter(Payment.booking_id == bk.id, Payment.status == "pending")
                    .first()
                )
                if pending_pay:
                    pending_pay.status = "failed"
                cancelled_bookings += 1
            elif bk.status == "confirmed" and (
                eff_end is None or ensure_utc(eff_end) > now
            ):
                claim = db.execute(
                    update(Booking)
                    .where(Booking.id == bk.id, Booking.status == "confirmed")
                    .values(
                        status="cancelled",
                        cancelled_reason="user_deleted",
                        cancelled_by=admin_id,
                        cancelled_at=now,
                        refund_amount=bk.total_price,
                        updated_at=now,
                    )
                    .execution_options(synchronize_session=False)
                )
                if claim.rowcount != 1:
                    continue
                db.refresh(bk)
                if on_live_cycle:
                    release_seats(db, bk.session_id, bk.guest_count)
                if bk.total_price > 0:
                    create_cancellation_refunds_for_booking(
                        db,
                        booking=bk,
                        target_refund_amount=bk.total_price,
                        reason="customer",
                        requested_by=None,
                        notes="Tài khoản khách hàng đã bị xóa bởi Super Admin.",
                    )
                enqueue_event(
                    db,
                    topic="booking.cancelled",
                    payload={
                        "booking_id": bk.id,
                        "booking_code": bk.code,
                        "user_id": bk.user_id,
                    },
                )
                cancelled_bookings += 1

        # Cascade-deactivate the Provider profile, its tours, pending revisions, slots, and rankings.
        if provider:
            provider.is_active = False
            provider.phone = ""
            provider.bank_name = ""
            provider.bank_account = ""
            provider.bank_owner = ""

            prov_tours = db.query(Tour).filter(Tour.provider_id == provider.id).all()
            tour_ids = [t.id for t in prov_tours]
            for t in prov_tours:
                t.status = "archived"
                t.is_active = False

            pending_revs = (
                db.query(TourRevision)
                .filter(
                    TourRevision.provider_id == provider.id,
                    TourRevision.status == "pending",
                )
                .all()
            )
            for rev in pending_revs:
                rev.status = "rejected"
                rev.review_notes = "Tài khoản làng nghề đã bị xóa."
                rev.reviewed_by = admin_id
                rev.reviewed_at = now

            if tour_ids:
                from src.ai.models import TourEmbedding

                db.query(TourEmbedding).filter(
                    TourEmbedding.tour_id.in_(tour_ids)
                ).delete(synchronize_session=False)

                cancelled_bookings += cancel_provider_active_bookings(
                    db,
                    provider.id,
                    actor_id=admin_id,
                    reason="Làng nghề đã bị xóa tài khoản bởi Super Admin.",
                    cancelled_reason="provider_cancel",
                    lock_sessions=True,
                )

            db.query(WeeklyRanking).filter(
                WeeklyRanking.subject_type == "provider",
                WeeklyRanking.subject_id == provider.id,
            ).delete()

    write_audit_log(
        db,
        actor_id=admin_id,
        action=action.upper(),
        entity_type="user",
        entity_id=user.id,
        old_value=old_val,
        new_value={
            "status": user.status,
            "reason": reason,
            "revoked_sessions": revoked_sessions,
            "cancelled_bookings": cancelled_bookings,
            "provider_id": provider.id if provider else None,
        },
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if cancelled_bookings > 0:
        relay_pending_events(db)
    db.commit()
    return {
        "user": build_user_profile(db, user),
        "cancelled_bookings": cancelled_bookings,
    }


def admin_confirm_booking_payment(
    db: Session,
    *,
    booking_id: str,
    admin_id: str,
    note: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    """Fix Bug #1: Only Super Admin (via admin-api) may manually confirm payment.

    Strict policy: NEVER confirm expired bookings or holds past hold_expires_at (zero exceptions).
    """
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.status == "expired":
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã hết hạn giữ chỗ và đã bị khóa thanh toán. Không có ngoại lệ — khách hàng bắt buộc phải chọn lại trải nghiệm và thanh toán lại.",
        )
    if booking.status != "pending":
        raise AppError(
            409,
            "BAD_STATE",
            f"Chỉ có thể xác nhận thanh toán cho đơn pending (hiện tại: {booking.status}).",
        )
    now = utc_now()
    if ensure_utc(booking.hold_expires_at) <= now:
        if expire_booking_if_past_hold(db, booking):
            relay_pending_events(db)
            db.commit()
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã quá hạn giữ chỗ và lập tức bị khóa thanh toán. Không có ngoại lệ — khách hàng bắt buộc phải chọn lại trải nghiệm và thanh toán lại.",
        )
    customer = db.query(User).filter(User.id == booking.user_id).first()
    if not customer or customer.status != "active" or customer.deleted_at is not None:
        raise AppError(409, "BAD_STATE", "Tài khoản khách hàng đang bị khóa hoặc đã bị xóa.")
    provider = db.query(Provider).filter(Provider.id == booking.provider_id).first()
    prov_owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not prov_owner
        or prov_owner.status != "active"
        or prov_owner.deleted_at is not None
    ):
        raise AppError(409, "BAD_STATE", "Làng nghề chưa được duyệt, đã bị khóa hoặc xóa nên không thể xác nhận đơn.")
    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    if not tour or not tour_honors_holds(db, tour):
        raise AppError(409, "BAD_STATE", "Tour không còn hoạt động nên không thể xác nhận đơn.")
    slot = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    rescheduled_forward = (
        slot is not None
        and booking.slot_start_at is not None
        and ensure_utc(slot.start_at) > ensure_utc(booking.slot_start_at)
    )
    eff_slot_start = (
        ensure_utc(booking.slot_start_at)
        if rescheduled_forward or (slot is None and booking.slot_start_at is not None)
        else (ensure_utc(slot.start_at) if slot is not None else None)
    )
    if not slot or slot.status == "cancelled" or (eff_slot_start is not None and eff_slot_start <= now):
        raise AppError(409, "BAD_STATE", "Suất trải nghiệm đã bắt đầu hoặc đã bị hủy.")

    payment = (
        db.query(Payment)
        .filter(Payment.booking_id == booking.id, Payment.status == "pending")
        .order_by(Payment.created_at.desc())
        .first()
    )
    if payment is None:
        payment = Payment(
            booking_id=booking.id,
            gateway="manual_admin",
            order_ref=f"ADM-{uuid.uuid4().hex[:12].upper()}",
            amount=booking.total_price,
            currency="VND",
            status="pending",
        )
        db.add(payment)
        db.flush()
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
    items = [
        {
            "key": k,
            "version": cfg.version,
            "value": cfg.value,
            "changed_by": cfg.changed_by,
            "updated_at": to_utc_iso(cfg.created_at),
        }
        for k, cfg in sorted(latest.items())
    ]
    if "unpaid_booking_cleanup_hours" not in latest:
        items.append(
            {
                "key": "unpaid_booking_cleanup_hours",
                "version": 0,
                "value": 24,
                "changed_by": None,
                "updated_at": None,
            }
        )
        items.sort(key=lambda x: x["key"])
    return items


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
    if len(reason.strip()) < 2:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Vui lòng nhập lý do thay đổi cấu hình (tối thiểu 2 ký tự).",
        )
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
    if not policies:
        raise AppError(422, "VALIDATION_ERROR", "Cần ít nhất một mốc chính sách hoàn tiền.")
    seen_hours: set[int] = set()
    normalized: list[dict[str, Any]] = []
    for p in policies:
        h = int(p["hours_before"])
        pct = int(p["refund_percent"])
        if h < 0:
            raise AppError(422, "VALIDATION_ERROR", "Số giờ trước suất không được âm.")
        if not (0 <= pct <= 100):
            raise AppError(422, "VALIDATION_ERROR", "Tỷ lệ hoàn tiền phải từ 0% đến 100%.")
        if h in seen_hours:
            raise AppError(
                422,
                "VALIDATION_ERROR",
                f"Mốc thời gian {h} giờ bị trùng lặp trong chính sách hoàn tiền.",
            )
        seen_hours.add(h)
        normalized.append({"hours_before": h, "refund_percent": pct, "description": p.get("description")})
    ordered_asc = sorted(normalized, key=lambda x: x["hours_before"])
    for prev, curr in zip(ordered_asc, ordered_asc[1:]):
        if curr["refund_percent"] < prev["refund_percent"]:
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Tỷ lệ hoàn tiền phải tăng dần hoặc giữ nguyên khi số giờ hủy trước suất tăng lên.",
            )

    old_rows = [
        {"hours_before": p.hours_before, "refund_percent": p.refund_percent}
        for p in db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
    ]
    db.query(RefundPolicy).delete()
    for p in normalized:
        db.add(
            RefundPolicy(
                hours_before=p["hours_before"],
                refund_percent=p["refund_percent"],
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
