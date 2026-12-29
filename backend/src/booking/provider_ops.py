import re
from datetime import datetime, timedelta
from typing import Any
from sqlalchemy import update
from sqlalchemy.orm import Session
from src.auth.models import User
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.security.checkin_qr import verify_checkin_token
from src.tour.models import Provider, Tour, TourSession
from .models import Booking, ensure_booking_schema
from .state_machine import assert_booking_transition
from src.booking.service import serialize_booking

POST_CRAFT_REQUIRED_CRAFTS = {"Gốm", "Sơn mài", "Đúc đồng"}
_POST_CRAFT_ADDON_KEYWORDS = (
    "nung",
    "tráng men",
    "gửi",
    "giao tận nhà",
    "vận chuyển",
    "chuyển phát",
    "phơi",
    "sơn bóng",
    "hoàn thiện",
)
_POST_CRAFT_TOUR_KEYWORDS = (
    "nung lò",
    "gửi nung",
    "tráng men",
    "gửi chuyển phát",
    "giao tận nhà",
    "phơi khô",
    "chờ nung",
)


def _booking_requires_post_craft(booking: Booking, tour: Tour | None) -> bool:
    """Return True only when the booking/tour involves a product requiring post-session finishing or shipping."""
    for addon in booking.selected_addons or []:
        if not isinstance(addon, dict):
            continue
        blob = f"{addon.get('name', '')} {addon.get('description', '')}".lower()
        if any(kw in blob for kw in _POST_CRAFT_ADDON_KEYWORDS):
            return True
    if tour is not None:
        if tour.craft in POST_CRAFT_REQUIRED_CRAFTS:
            return True
        highlights_text = " ".join(str(h) for h in (tour.highlights or []))
        tour_blob = f"{tour.description or ''} {highlights_text}".lower()
        if any(kw in tour_blob for kw in _POST_CRAFT_TOUR_KEYWORDS):
            return True
    return False


def _resolve_booking_operating_window(
    booking: Booking,
    session: TourSession | None,
    tour: Tour | None = None,
) -> tuple[datetime | None, datetime | None]:
    """Return effective (start_at, end_at) in UTC for a booking's operating window."""
    rescheduled_forward = (
        session is not None
        and booking.slot_start_at is not None
        and ensure_utc(session.start_at) > ensure_utc(booking.slot_start_at)
    )
    eff_start = (
        ensure_utc(booking.slot_start_at)
        if rescheduled_forward or (session is None and booking.slot_start_at is not None)
        else (ensure_utc(session.start_at) if session is not None else None)
    )
    if (rescheduled_forward or session is None) and booking.slot_end_at is not None:
        eff_end: datetime | None = ensure_utc(booking.slot_end_at)
    elif session is not None and not rescheduled_forward:
        eff_end = ensure_utc(session.end_at)
    elif eff_start is not None:
        duration_min = max(1, int((tour.duration_minutes if tour else None) or 120))
        eff_end = eff_start + timedelta(minutes=duration_min)
    else:
        eff_end = None
    return eff_start, eff_end


def provider_checkin_booking(
    db: Session, *, provider: Provider, token: str | None, code: str | None = None
) -> dict[str, Any]:
    """Requires Provider ownership + either customer-held ES256 QR token or DSS-XXXXXX booking code fallback + single-use jti."""
    ensure_booking_schema(db.get_bind())
    clean_token = (token or "").strip()
    clean_code = (code or "").strip()
    checkin_method: str
    if clean_token:
        checkin_method = "qr"
        payload = verify_checkin_token(clean_token)
        booking_id = payload["sub"]
        jti = payload["jti"]
        booking = db.query(Booking).filter(Booking.id == booking_id).first()
        if not booking:
            raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất từ mã QR.")
        if booking.provider_id != provider.id:
            raise AppError(403, "NOT_OWNER", "Đơn đặt suất này thuộc một làng nghề khác.")
        if payload.get("sid") != booking.session_id:
            raise AppError(
                409,
                "TOKEN_STALE",
                "Mã QR không khớp suất học hiện tại (đơn có thể đã được đổi lịch).",
            )
        if booking.checkin_jti != jti or booking.checkin_jti_used:
            raise AppError(409, "TOKEN_REUSED", "Mã QR này đã được sử dụng để check-in trước đó.")
    elif clean_code:
        checkin_method = "code_fallback"
        norm_code = clean_code.upper()
        if not re.fullmatch(r"DSS-[A-Z0-9]{4,16}", norm_code):
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Mã đơn không hợp lệ. Vui lòng quét mã QR hoặc nhập đúng mã đơn dạng DSS-XXXXXX.",
            )
        booking = db.query(Booking).filter(Booking.code == norm_code).first()
        if not booking:
            raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất với mã đơn này.")
        if booking.provider_id != provider.id:
            raise AppError(403, "NOT_OWNER", "Đơn đặt suất này thuộc một làng nghề khác.")
    else:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Vui lòng quét mã QR hoặc nhập mã đơn DSS-XXXXXX để check-in.",
        )

    if booking.status in ("checked_in", "completed") or booking.checkin_jti_used:
        raise AppError(409, "TOKEN_REUSED", f"Đơn {booking.code} đã được check-in trước đó.")
    if booking.status != "confirmed":
        raise AppError(
            409,
            "BAD_STATE",
            f"Chỉ có thể check-in đơn đã xác nhận thanh toán (trạng thái hiện tại: {booking.status}).",
        )

    assert_booking_transition(booking.status, "checked_in")
    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    if not tour or tour.status in ("suspended", "archived", "deleted"):
        raise AppError(
            409,
            "BAD_STATE",
            "Tour đang bị tạm đình chỉ, lưu trữ hoặc đã xóa nên không thể check-in.",
        )
    if not provider.is_active or provider.verification_status != "approved":
        raise AppError(
            409,
            "BAD_STATE",
            "Tài khoản làng nghề đang bị khóa hoặc chưa được duyệt nên không thể check-in.",
        )
    customer = db.query(User).filter(User.id == booking.user_id).first()
    if not customer or customer.status != "active" or customer.deleted_at is not None:
        raise AppError(
            409,
            "BAD_STATE",
            "Tài khoản khách hàng đang bị khóa hoặc đã bị xóa nên không thể check-in.",
        )
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    if session is not None and session.status == "cancelled":
        raise AppError(
            409,
            "BAD_STATE",
            "Suất trải nghiệm đã bị hủy nên không thể check-in.",
        )
    eff_start, eff_end = _resolve_booking_operating_window(booking, session, tour)
    if eff_start is None or eff_end is None:
        raise AppError(
            409,
            "CHECKIN_WINDOW",
            "Không xác định được thời gian hoạt động của suất nên không thể check-in.",
        )
    if now < eff_start:
        raise AppError(
            409,
            "CHECKIN_WINDOW",
            "Suất trải nghiệm chưa đến thời gian hoạt động. Chỉ có thể check-in trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.",
        )
    if now > eff_end:
        raise AppError(
            409,
            "CHECKIN_WINDOW",
            "Suất trải nghiệm đã kết thúc thời gian hoạt động nên không thể check-in.",
        )
    update_vals: dict[str, Any] = {
        "status": "checked_in",
        "checked_in_at": now,
        "checkin_jti_used": True,
        "checkin_method": checkin_method,
        "updated_at": now,
    }
    if booking.craft_status == "none" and _booking_requires_post_craft(booking, tour):
        update_vals["craft_status"] = "crafting"
        update_vals["craft_updated_at"] = now
    claim = db.execute(
        update(Booking)
        .where(
            Booking.id == booking.id,
            Booking.status == "confirmed",
            Booking.checkin_jti_used.is_(False),
        )
        .values(**update_vals)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise AppError(409, "TOKEN_REUSED", f"Đơn {booking.code} đã được check-in trước đó hoặc thay đổi trạng thái.")
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Check-in thành công cho khách {booking.visitor_name} ({booking.guest_count} khách · {booking.code}).",
        "booking": serialize_booking(db, booking, mask_provider_pii=True),
    }


def provider_complete_booking(
    db: Session, *, provider: Provider, booking_id_or_code: str, artisan_notes: str | None = None
) -> dict[str, Any]:
    """Fix Bug #2: Strictly requires Provider ownership and checked_in -> completed transition."""
    ensure_booking_schema(db.get_bind())
    clean = booking_id_or_code.strip()
    booking = (
        db.query(Booking)
        .filter((Booking.id == clean) | (Booking.code == clean.upper()))
        .first()
    )
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền hoàn tất đơn của làng nghề khác.")

    assert_booking_transition(booking.status, "completed")
    tour = db.query(Tour).filter(Tour.id == booking.tour_id).first()
    if not tour or tour.status in ("suspended", "archived", "deleted"):
        raise AppError(
            409,
            "BAD_STATE",
            "Tour đang bị tạm đình chỉ, lưu trữ hoặc đã xóa nên không thể đóng dấu hoàn tất.",
        )
    customer = db.query(User).filter(User.id == booking.user_id).first()
    if not customer or customer.status != "active" or customer.deleted_at is not None:
        raise AppError(
            409,
            "BAD_STATE",
            "Tài khoản khách hàng đang bị khóa hoặc đã bị xóa nên không thể đóng dấu hoàn tất.",
        )
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    if session is not None and session.status == "cancelled":
        raise AppError(
            409,
            "BAD_STATE",
            "Suất trải nghiệm đã bị hủy nên không thể đóng dấu hoàn tất.",
        )
    eff_start, eff_end = _resolve_booking_operating_window(booking, session, tour)
    if eff_start is None or eff_end is None:
        raise AppError(
            409,
            "COMPLETE_WINDOW",
            "Không xác định được thời gian hoạt động của suất nên không thể đóng dấu hoàn tất.",
        )
    if now < eff_start:
        raise AppError(
            409,
            "COMPLETE_WINDOW",
            "Suất trải nghiệm chưa đến thời gian hoạt động. Chỉ có thể đóng dấu hoàn tất trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.",
        )
    if now > eff_end:
        raise AppError(
            409,
            "COMPLETE_WINDOW",
            "Suất trải nghiệm đã kết thúc thời gian hoạt động nên không thể đóng dấu hoàn tất.",
        )
    complete_vals: dict[str, Any] = {
        "status": "completed",
        "completed_at": now,
        "updated_at": now,
    }
    if artisan_notes:
        complete_vals["artisan_notes"] = artisan_notes.strip()
    claim = db.execute(
        update(Booking)
        .where(Booking.id == booking.id, Booking.status == "checked_in")
        .values(**complete_vals)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise AppError(409, "BAD_STATE", f"Đơn {booking.code} không còn ở trạng thái checked_in.")
    db.refresh(booking)

    enqueue_event(
        db,
        topic="booking.completed",
        payload={
            "booking_id": booking.id,
            "booking_code": booking.code,
            "user_id": booking.user_id,
            "provider_id": booking.provider_id,
            "tour_id": booking.tour_id,
        },
    )
    relay_pending_events(db)
    db.commit()
    db.refresh(booking)
    return {
        "ok": True,
        "message": f"Đã hoàn tất buổi trải nghiệm & đóng dấu Hộ chiếu Di sản cho đơn {booking.code}.",
        "booking": serialize_booking(db, booking, mask_provider_pii=True),
    }


def provider_update_craft_status(
    db: Session,
    *,
    provider: Provider,
    booking_id: str,
    craft_status: str,
    craft_note: str | None = None,
) -> dict[str, Any]:
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn không sở hữu đơn đặt suất này.")
    if booking.status not in ("checked_in", "completed"):
        raise AppError(
            409,
            "BAD_STATE",
            "Chỉ có thể cập nhật trạng thái sản phẩm khi khách đã check-in hoặc hoàn tất trải nghiệm.",
        )
    booking.craft_status = craft_status
    if craft_note is not None:
        booking.craft_note = craft_note.strip()
    booking.craft_updated_at = utc_now()
    db.commit()
    db.refresh(booking)
    return {"booking": serialize_booking(db, booking, mask_provider_pii=True)}
