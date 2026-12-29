import json
import uuid

import anyio
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    extract_client_ip,
    require_customer,
    require_provider,
)
from src.common import db as db_mod
from src.common.config import get_settings
from src.common.db import get_db
from src.common.errors import AppError
from src.common.rate_limit import rate_limiter
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.outbox.service import relay_pending_events
from src.payment.adapter import get_payment_adapter
from src.payment.models import Payment
from src.scheduler.jobs import (
    expire_booking_if_past_hold,
    expire_bookings_in_list,
    sweep_expired_holds,
)
from src.security.checkin_qr import get_public_checkin_keys
from src.tour.models import Provider, TourSession

from .models import Booking, ensure_booking_schema
from .schemas import (
    CheckInRequest,
    CompleteBookingRequest,
    CreateBookingRequest,
    RescheduleRequest,
    UpdateCraftStatusRequest,
)
from .service import (
    cancel_booking_by_user,
    create_booking,
    list_booking_reschedule_slots,
    reschedule_booking_by_user,
    retry_booking_payment,
    serialize_booking,
    serialize_bookings_batch,
)
from .webhook import (
    handle_payment_webhook,
)
from .provider_ops import (
    provider_checkin_booking,
    provider_complete_booking,
    provider_update_craft_status,
)

router = APIRouter(tags=["Bookings & Check-in"])
# Mounted by main_api ONLY when APP_ENV == "dev".
dev_router = APIRouter(tags=["Dev only"])


@router.get("/api/v1/bookings/me")
def list_my_bookings(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    ensure_booking_schema(db.get_bind())
    base_q = db.query(Booking).filter(Booking.user_id == principal.user.id)
    total = base_q.count()
    q = base_q.order_by(Booking.created_at.desc())
    if offset:
        q = q.offset(offset)
    rows = q.limit(limit).all()
    if expire_bookings_in_list(db, rows) > 0:
        relay_pending_events(db)
        db.commit()
    return {
        "bookings": serialize_bookings_batch(
            db,
            rows,
            checkin_token_predicate=lambda b: b.status == "confirmed",
            payment_url_predicate=lambda b: b.status == "pending",
        ),
        "total": total,
    }


@router.get("/api/v1/bookings/{booking_id}")
def get_booking_detail(
    booking_id: str,
    response: Response,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    ensure_booking_schema(db.get_bind())
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != principal.user.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền xem đơn của người khác.")
    if expire_booking_if_past_hold(db, booking):
        relay_pending_events(db)
        db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {
        "booking": serialize_booking(
            db,
            booking,
            include_checkin_token=True,
            include_payment_url=True,
        )
    }


@router.post("/api/v1/bookings", status_code=201)
async def post_booking(
    body: CreateBookingRequest,
    request: Request,
    response: Response,
    principal: AuthPrincipal = Depends(require_customer),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    client_ip = extract_client_ip(request)
    await rate_limiter.ahit(
        f"bk_create:{principal.user.id}",
        limit=15,
        window_seconds=60,
        message="Bạn gửi yêu cầu đặt chỗ quá nhanh. Vui lòng thử lại sau giây lát.",
    )
    await rate_limiter.ahit(
        f"bk_create_ip:{client_ip}",
        limit=30,
        window_seconds=60,
        message="Quá nhiều yêu cầu đặt chỗ từ địa chỉ IP này. Vui lòng thử lại sau giây lát.",
    )
    idem = (idempotency_key or "").strip() or f"auto-{uuid.uuid4().hex}"

    def _run() -> tuple[dict, bool]:
        with db_mod.open_oltp_session() as db:
            ensure_booking_schema(db.get_bind())
            return create_booking(
                db,
                user_id=principal.user.id,
                idempotency_key=idem,
                body=body,
            )

    booking_out, is_replay = await anyio.to_thread.run_sync(_run)
    if is_replay:
        response.status_code = 200
    return {"booking": booking_out, "idempotent_replay": is_replay}


@router.post("/api/v1/bookings/{booking_id}/cancel")
def post_cancel_booking(
    booking_id: str,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    return cancel_booking_by_user(db, booking_id=booking_id, user_id=principal.user.id)


@router.get("/api/v1/bookings/{booking_id}/reschedule-slots")
def get_booking_reschedule_slots(
    booking_id: str,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    return {
        "slots": list_booking_reschedule_slots(
            db,
            booking_id=booking_id,
            user_id=principal.user.id,
        )
    }


@router.post("/api/v1/bookings/{booking_id}/reschedule")
def post_reschedule_booking(
    booking_id: str,
    body: RescheduleRequest,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    return reschedule_booking_by_user(
        db,
        booking_id=booking_id,
        user_id=principal.user.id,
        new_slot_id=body.new_slot_id,
    )


@router.post("/api/v1/bookings/{booking_id}/retry-payment", status_code=201)
def post_retry_booking_payment(
    booking_id: str,
    response: Response,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    booking_out, created = retry_booking_payment(
        db,
        booking_id=booking_id,
        user_id=principal.user.id,
    )
    if not created:
        response.status_code = 200
    return {
        "ok": True,
        "created": created,
        "order_ref": booking_out["order_ref"],
        "payment_url": booking_out["payment_url"],
        "booking": booking_out,
    }


@router.post("/api/v1/bookings/{booking_id}/demo-pay")
def post_demo_pay_booking(
    booking_id: str,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    if not settings.demo_pay_allowed:
        raise AppError(404, "NOT_FOUND", "Endpoint không khả dụng.")

    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != principal.user.id:
        raise AppError(403, "NOT_OWNER", "Bạn không có quyền thanh toán đơn của người khác.")
    if booking.status == "confirmed":
        return {
            "ok": True,
            "outcome": "confirmed",
            "booking_id": booking.id,
            "booking": serialize_booking(
                db,
                booking,
                include_checkin_token=True,
                include_payment_url=True,
            ),
        }
    if booking.status == "expired":
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã hết hạn giữ chỗ và đã bị khóa thanh toán. Vui lòng chọn lại trải nghiệm và thanh toán lại.",
        )
    if booking.status != "pending":
        raise AppError(409, "BAD_STATE", "Đơn không còn ở trạng thái chờ thanh toán.")
    if ensure_utc(booking.hold_expires_at) <= utc_now():
        if expire_booking_if_past_hold(db, booking):
            relay_pending_events(db)
            db.commit()
        raise AppError(
            409,
            "BAD_STATE",
            "Đơn đặt suất đã quá hạn giữ chỗ và lập tức bị khóa thanh toán. Vui lòng chọn lại trải nghiệm và thanh toán lại.",
        )

    session = db.query(TourSession).filter(TourSession.id == booking.session_id).first()
    from src.booking.service import _eff_booking_start

    eff_start = _eff_booking_start(booking, session)
    if not session or session.status == "cancelled" or (eff_start is not None and eff_start <= utc_now()):
        raise AppError(409, "BAD_STATE", "Suất trải nghiệm đã bắt đầu hoặc đã bị hủy.")

    payment = (
        db.query(Payment)
        .filter(Payment.booking_id == booking.id, Payment.status == "pending")
        .order_by(Payment.created_at.desc())
        .first()
    )
    if not payment:
        has_failed = (
            db.query(Payment.id)
            .filter(Payment.booking_id == booking.id, Payment.status == "failed")
            .first()
            is not None
        )
        if has_failed:
            raise AppError(
                409,
                "BAD_STATE",
                "Giao dịch thanh toán gần nhất đã thất bại. Vui lòng tạo giao dịch thanh toán mới để thử lại.",
            )
        raise AppError(404, "NOT_FOUND", "Không tìm thấy giao dịch.")

    payload = {
        "order_ref": payment.order_ref,
        "transaction_code": f"DEMOTXN-{uuid.uuid4().hex[:10].upper()}",
        "amount": payment.amount,
        "currency": payment.currency,
        "status": "PAID",
        "event_type": "payment.paid",
    }
    raw_body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    adapter = get_payment_adapter()
    sig = adapter.sign_webhook_bytes(raw_body)
    wh_res = handle_payment_webhook(
        db,
        signature=sig,
        raw_body=raw_body,
        simulate_late=False,
    )
    db.refresh(booking)
    return {
        **wh_res,
        "booking": serialize_booking(
            db,
            booking,
            include_checkin_token=(booking.status == "confirmed"),
            include_payment_url=(booking.status == "pending"),
        ),
    }


@router.get("/api/v1/checkin/keys")
async def checkin_public_keys():
    return get_public_checkin_keys()


@router.get("/api/v1/provider/bookings")
def provider_list_bookings(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    ensure_booking_schema(db.get_bind())
    _, provider = ctx
    base_q = db.query(Booking).filter(Booking.provider_id == provider.id)
    total = base_q.count()
    q = base_q.order_by(Booking.created_at.desc())
    if offset:
        q = q.offset(offset)
    rows = q.limit(limit).all()
    if expire_bookings_in_list(db, rows) > 0:
        relay_pending_events(db)
        db.commit()
    return {
        "bookings": serialize_bookings_batch(db, rows, mask_provider_pii=True),
        "total": total,
    }


@router.post("/api/v1/provider/checkin")
def provider_checkin(
    body: CheckInRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return provider_checkin_booking(
        db, provider=provider, token=body.token, code=body.code
    )


@router.post("/api/v1/provider/bookings/{booking_id_or_code}/complete")
def provider_complete(
    booking_id_or_code: str,
    body: CompleteBookingRequest | None = None,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return provider_complete_booking(
        db,
        provider=provider,
        booking_id_or_code=booking_id_or_code,
        artisan_notes=body.artisan_notes if body else None,
    )


@router.patch("/api/v1/provider/bookings/{booking_id}/craft-status")
def provider_craft_status(
    booking_id: str,
    body: UpdateCraftStatusRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return provider_update_craft_status(
        db,
        provider=provider,
        booking_id=booking_id,
        craft_status=body.craft_status,
        craft_note=body.craft_note,
    )


MAX_WEBHOOK_BODY_BYTES = 64 * 1024
WEBHOOK_RATE_LIMIT = 120
WEBHOOK_INVALID_SIG_LIMIT = 30
WEBHOOK_RATE_WINDOW_SECONDS = 60


@router.post("/api/v1/payments/webhook")
async def payment_webhook(
    request: Request,
    x_webhook_signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
):
    client_ip = extract_client_ip(request)
    invalid_key = f"webhook_invalid_sig:{client_ip}"

    await rate_limiter.acheck(
        invalid_key,
        limit=WEBHOOK_INVALID_SIG_LIMIT,
        window_seconds=WEBHOOK_RATE_WINDOW_SECONDS,
        message="Quá nhiều yêu cầu webhook sai chữ ký. Vui lòng thử lại sau.",
    )
    await rate_limiter.ahit(
        f"webhook_ip:{client_ip}",
        limit=WEBHOOK_RATE_LIMIT,
        window_seconds=WEBHOOK_RATE_WINDOW_SECONDS,
        message="Quá nhiều yêu cầu webhook. Vui lòng thử lại sau.",
    )

    content_len_hdr = request.headers.get("content-length")
    if content_len_hdr:
        try:
            if int(content_len_hdr) > MAX_WEBHOOK_BODY_BYTES:
                raise AppError(
                    413,
                    "PAYLOAD_TOO_LARGE",
                    "Nội dung webhook vượt quá giới hạn cho phép.",
                )
        except ValueError:
            pass

    chunks: list[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_WEBHOOK_BODY_BYTES:
            raise AppError(
                413,
                "PAYLOAD_TOO_LARGE",
                "Nội dung webhook vượt quá giới hạn cho phép.",
            )
        chunks.append(chunk)
    raw_body = b"".join(chunks)

    def _process() -> dict:
        with db_mod.open_oltp_session() as db:
            return handle_payment_webhook(
                db,
                signature=x_webhook_signature,
                raw_body=raw_body,
            )

    try:
        return await anyio.to_thread.run_sync(_process)
    except AppError as exc:
        if exc.status_code == 401:
            await rate_limiter.arecord(invalid_key, window_seconds=WEBHOOK_RATE_WINDOW_SECONDS)
        raise


@dev_router.get("/api/v1/dev/mock-gateway/{order_ref}")
def get_mock_gateway_order(order_ref: str, db: Session = Depends(get_db)):
    settings = get_settings()
    if settings.APP_ENV == "production" or settings.PAYMENT_GATEWAY != "mock":
        raise AppError(404, "NOT_FOUND", "Endpoint không khả dụng.")
    payment = db.query(Payment).filter(Payment.order_ref == order_ref).first()
    if not payment:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy giao dịch.")
    booking = db.query(Booking).filter(Booking.id == payment.booking_id).first()
    if booking and expire_booking_if_past_hold(db, booking):
        relay_pending_events(db)
        db.commit()
    session = (
        db.query(TourSession).filter(TourSession.id == booking.session_id).first()
        if booking
        else None
    )
    now = utc_now()
    is_expired = bool(
        booking
        and (
            booking.status == "expired"
            or (booking.status == "pending" and ensure_utc(booking.hold_expires_at) <= now)
        )
    )
    return {
        "order_ref": payment.order_ref,
        "amount": payment.amount,
        "currency": payment.currency,
        "payment_status": payment.status,
        "booking_id": booking.id if booking else None,
        "booking_code": booking.code if booking else None,
        "booking_status": booking.status if booking else None,
        "tour_id": booking.tour_id if booking else None,
        "slot_date": (booking.slot_date if booking and booking.slot_date else (session.date if session else None)),
        "slot_start_time": (
            booking.slot_start_time
            if booking and booking.slot_start_time
            else (session.start_time if session else None)
        ),
        "slot_start_at": to_utc_iso(
            booking.slot_start_at
            if booking and booking.slot_start_at
            else (session.start_at if session else None)
        ),
        "is_expired": is_expired,
        "hold_expires_at": to_utc_iso(booking.hold_expires_at) if booking else None,
    }


@dev_router.post("/api/v1/dev/mock-gateway/{order_ref}/complete")
def complete_mock_gateway_order(
    order_ref: str,
    status: str = Query(default="PAID", pattern="^(PAID|FAILED)$"),
    simulate_late: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """Architecture §9.1 dev-only mock gateway route signing the webhook server-side."""
    settings = get_settings()
    if settings.APP_ENV == "production" or settings.PAYMENT_GATEWAY != "mock":
        raise AppError(404, "NOT_FOUND", "Endpoint không khả dụng.")

    payment = db.query(Payment).filter(Payment.order_ref == order_ref).first()
    if not payment:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy giao dịch.")

    payload = {
        "order_ref": payment.order_ref,
        "transaction_code": f"MOCKTXN-{uuid.uuid4().hex[:10].upper()}",
        "amount": payment.amount,
        "currency": payment.currency,
        "status": status,
        "event_type": f"payment.{status.lower()}",
    }
    raw_body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    adapter = get_payment_adapter()
    sig = adapter.sign_webhook_bytes(raw_body)
    return handle_payment_webhook(
        db,
        signature=sig,
        raw_body=raw_body,
        simulate_late=simulate_late,
    )
