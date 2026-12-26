from datetime import timedelta
from typing import Any
from sqlalchemy import update
from sqlalchemy.orm import Session
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.time_utils import ensure_utc, utc_now
from src.outbox.service import enqueue_event, relay_pending_events
from src.security.checkin_qr import verify_checkin_token
from src.tour.models import Provider, Tour, TourSession
from .models import Booking
from .state_machine import assert_booking_transition
from src.booking.service import serialize_booking


def provider_checkin_booking(
    db: Session, *, provider: Provider, token: str | None, code: str | None
) -> dict[str, Any]:
    """Fix Bug #2: Strictly requires Provider ownership + valid ES256 token or booking code + single-use jti."""
    booking: Booking | None = None
    if token and token.strip():
        payload = verify_checkin_token(token.strip())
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
    elif code and code.strip():
        clean = code.strip().upper()
        booking = (
            db.query(Booking)
            .filter((Booking.code == clean) | (Booking.id == code.strip()))
            .first()
        )
        if not booking:
            raise AppError(404, "NOT_FOUND", "Không tìm thấy mã đặt suất.")
        if booking.provider_id != provider.id:
            raise AppError(403, "NOT_OWNER", "Đơn đặt suất này thuộc một làng nghề khác.")
    else:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng cung cấp mã QR hoặc mã đơn đặt suất.")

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
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    rescheduled_forward = (
        session is not None
        and booking.slot_start_at is not None
        and ensure_utc(session.start_at) > ensure_utc(booking.slot_start_at)
    )
    eff_start = (
        ensure_utc(booking.slot_start_at)
        if rescheduled_forward or session is None and booking.slot_start_at is not None
        else (ensure_utc(session.start_at) if session is not None else None)
    )
    eff_end = (
        ensure_utc(booking.slot_end_at)
        if (rescheduled_forward or session is None) and booking.slot_end_at is not None
        else (ensure_utc(session.end_at) if session is not None else None)
    )
    if eff_start is not None and eff_end is not None:
        grace = timedelta(minutes=int(get_config_value(db, "checkin_grace_minutes", 60)))
        if not (eff_start - grace <= now <= eff_end + grace):
            raise AppError(
                409,
                "CHECKIN_WINDOW",
                "Chỉ check-in được trong khoảng từ trước giờ bắt đầu đến sau giờ kết thúc suất (có thời gian ân hạn).",
            )
    update_vals: dict[str, Any] = {
        "status": "checked_in",
        "checked_in_at": now,
        "checkin_jti_used": True,
        "updated_at": now,
    }
    if booking.craft_status == "none":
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
    now = utc_now()
    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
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
    if eff_start is not None and now < eff_start:
        raise AppError(409, "COMPLETE_WINDOW", "Chưa thể hoàn tất khi suất trải nghiệm chưa bắt đầu.")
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
