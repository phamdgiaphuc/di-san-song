import logging
import os
import uuid
from pathlib import Path

import anyio
from fastapi import APIRouter, Depends, File, Header, Query, Request, Response, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session
from vercel.api import session as vercel_session
from vercel.blob import (
    BlobCredentials,
    BlobCredentialsError,
    BlobError,
    BlobServiceOptions,
    CredentialKind,
    put_blob,
)
from vercel.headers import HeadersContext
from vercel.oidc import VercelOidcTokenError
from vercel.oidc.aio import get_vercel_oidc_token

from src.auth.deps import (
    AuthPrincipal,
    extract_client_ip,
    guard_public_fresh_bypass,
    require_provider,
    require_provider_profile,
)
from src.auth.models import User
from src.common.cache import (
    PUBLIC_CATALOG_NS,
    PUBLIC_SLOTS_NS,
    apply_public_cache_headers,
    cache_store,
)
from src.common.config import get_settings
from src.common.db import get_db, get_read_db
from src.common.errors import AppError
from src.common.rate_limit import rate_limiter
from src.common.telemetry import mark_cache_status

from .deletion import purge_expired_rejected_tours
from .models import Provider, Tour, TourRevision, TourSession
from .schemas import (
    CreateRecurringSlotsRequest,
    CreateSlotRequest,
    CreateTourRequest,
    RescheduleSlotRequest,
    UpdateProviderProfileRequest,
    UpdateSlotCapacityRequest,
    UpdateTourRequest,
)
from .service import (
    create_provider_tour,
    get_provider_craft_status_counts,
    get_provider_stamp_stats_map,
    list_public_catalog,
    serialize_provider,
    serialize_session,
    serialize_tour,
    submit_tour_for_review,
    toggle_tour_active,
    update_provider_profile,
    update_provider_tour,
)
from .slots import (
    create_provider_slot,
    create_recurring_slots,
    reschedule_provider_slot,
    toggle_slot_locked,
    update_slot_capacity,
)

router = APIRouter(tags=["Tours & Providers"])
logger = logging.getLogger(__name__)

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
UPLOAD_CHUNK_BYTES = 64 * 1024


def _detect_image_format(data: bytes) -> tuple[str, str] | None:
    """Detect real image type from magic bytes; returns (ext, mime) or None."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return ".jpg", "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png", "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


def _is_provider_public(db: Session, provider: Provider | None) -> bool:
    if not provider or provider.verification_status != "approved" or not provider.is_active:
        return False
    owner = db.query(User).filter(User.id == provider.user_id).first()
    return owner is not None and owner.status == "active" and owner.deleted_at is None


def _is_public_tour(db: Session, tour: Tour, provider: Provider | None) -> bool:
    return (
        tour.status == "published"
        and tour.is_active
        and _is_provider_public(db, provider)
    )


def _cached_public_catalog(db: Session, *, q: str, craft: str | None, fresh: bool):
    if q.strip():
        mark_cache_status("BYPASS")
        return list_public_catalog(db, q=q, craft=craft)
    ttl = getattr(get_settings(), "CACHE_PUBLIC_TTL_SECONDS", 30)
    subkey = f"catalog:{craft or '*'}"
    return cache_store.get_or_load(
        PUBLIC_CATALOG_NS,
        subkey,
        ttl,
        lambda: list_public_catalog(db, q="", craft=craft),
        bypass=fresh,
    )


def _guard_public_search(request: Request, q: str) -> None:
    if not q.strip():
        return
    client_ip = extract_client_ip(request)
    rate_limiter.hit(
        f"pub_search:{client_ip}",
        limit=30,
        window_seconds=60,
        message="Bạn tìm kiếm quá nhanh. Vui lòng thử lại sau giây lát.",
    )


@router.get("/api/v1/catalog")
def get_catalog(
    request: Request,
    response: Response,
    q: str = Query(default="", max_length=200),
    craft: str | None = Query(default=None, max_length=80),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    guard_public_fresh_bypass(request, fresh)
    _guard_public_search(request, q)
    apply_public_cache_headers(response, fresh=fresh or bool(q.strip()))
    return _cached_public_catalog(db, q=q, craft=craft, fresh=fresh)


@router.get("/api/v1/tours")
def list_tours(
    request: Request,
    response: Response,
    q: str = Query(default="", max_length=200),
    craft: str | None = Query(default=None, max_length=80),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    guard_public_fresh_bypass(request, fresh)
    _guard_public_search(request, q)
    apply_public_cache_headers(response, fresh=fresh or bool(q.strip()))
    return _cached_public_catalog(db, q=q, craft=craft, fresh=fresh)


@router.get("/api/v1/tours/{tour_id}")
def get_tour_detail(
    tour_id: str,
    request: Request,
    response: Response,
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    if not tour_id or len(tour_id) > 64:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm này.")
    guard_public_fresh_bypass(request, fresh)
    apply_public_cache_headers(response, fresh=fresh, s_maxage=10, swr=60)

    def _load():
        tour = db.query(Tour).filter(Tour.id == tour_id).first()
        provider = (
            db.query(Provider).filter(Provider.id == tour.provider_id).first() if tour else None
        )
        if not tour or not _is_public_tour(db, tour, provider):
            raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm này.")
        slots = (
            db.query(TourSession)
            .filter(TourSession.tour_id == tour.id)
            .order_by(TourSession.date.asc(), TourSession.start_time.asc())
            .all()
        )
        return {
            "tour": serialize_tour(tour),
            "provider": serialize_provider(provider) if provider else None,
            "slots": [serialize_session(s) for s in slots],
        }

    return cache_store.get_or_load(
        PUBLIC_SLOTS_NS,
        f"tour_detail:{tour_id}",
        10,
        _load,
        bypass=fresh,
    )


@router.get("/api/v1/tours/{tour_id}/slots")
def get_tour_slots(
    tour_id: str,
    request: Request,
    response: Response,
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    guard_public_fresh_bypass(request, fresh)
    apply_public_cache_headers(response, fresh=fresh, s_maxage=5, swr=30)

    def _load_slots():
        tour = db.query(Tour).filter(Tour.id == tour_id).first()
        provider = (
            db.query(Provider).filter(Provider.id == tour.provider_id).first() if tour else None
        )
        if not tour or not _is_public_tour(db, tour, provider):
            raise AppError(404, "NOT_FOUND", "Không tìm thấy trải nghiệm này.")
        slots = (
            db.query(TourSession)
            .filter(TourSession.tour_id == tour.id)
            .order_by(TourSession.date.asc(), TourSession.start_time.asc())
            .all()
        )
        return {
            "tour_id": tour.id,
            "slots": [serialize_session(s) for s in slots],
        }

    return cache_store.get_or_load(
        PUBLIC_SLOTS_NS,
        f"tour_slots:{tour_id}",
        5,
        _load_slots,
        bypass=fresh,
    )


@router.get("/api/v1/providers/{provider_id}")
def get_provider_public(
    provider_id: str,
    request: Request,
    response: Response,
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    if not provider_id or len(provider_id) > 64:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
    guard_public_fresh_bypass(request, fresh)
    apply_public_cache_headers(response, fresh=fresh)
    ttl = getattr(get_settings(), "CACHE_PUBLIC_TTL_SECONDS", 30)

    def _load():
        provider = db.query(Provider).filter(Provider.id == provider_id).first()
        if not _is_provider_public(db, provider):
            raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
        tours = (
            db.query(Tour)
            .filter(
                Tour.provider_id == provider.id,
                Tour.status == "published",
                Tour.is_active.is_(True),
            )
            .all()
        )
        stamp_stats = get_provider_stamp_stats_map(db, [provider.id]).get(provider.id, (0, 0))
        return {
            "provider": serialize_provider(provider, stamp_stats=stamp_stats),
            "tours": [serialize_tour(t) for t in tours],
        }

    return cache_store.get_or_load(
        PUBLIC_CATALOG_NS,
        f"provider_public:{provider_id}",
        ttl,
        _load,
        bypass=fresh,
    )


@router.get("/api/v1/provider/me")
def get_my_provider_dashboard_data(
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider_profile),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    settings = get_settings()
    if getattr(settings, "sync_housekeeping_on_read", not getattr(settings, "SERVERLESS", False)):
        purge_expired_rejected_tours(db)
    tours = (
        db.query(Tour)
        .filter(Tour.provider_id == provider.id, Tour.status != "deleted")
        .order_by(Tour.created_at.desc())
        .all()
    )
    tour_ids = [t.id for t in tours]
    slots = (
        db.query(TourSession)
        .filter(TourSession.tour_id.in_(tour_ids))
        .order_by(TourSession.date.asc(), TourSession.start_time.asc())
        .all()
        if tour_ids
        else []
    )
    pending_revs = {
        r.tour_id: r.payload
        for r in db.query(TourRevision)
        .filter(TourRevision.provider_id == provider.id, TourRevision.status == "pending")
        .all()
    }
    stamp_stats = get_provider_stamp_stats_map(db, [provider.id]).get(provider.id, (0, 0))
    craft_counts = get_provider_craft_status_counts(db, provider.id)

    return {
        "provider": serialize_provider(
            provider,
            include_private=True,
            stamp_stats=stamp_stats,
            craft_status_counts=craft_counts,
        ),
        "tours": [
            {
                **serialize_tour(t, include_private=True),
                "has_pending_revision": t.id in pending_revs,
                "pending_changes": pending_revs.get(t.id),
            }
            for t in tours
        ],
        "slots": [serialize_session(s) for s in slots],
    }


@router.patch("/api/v1/provider/me")
def update_my_provider_profile(
    body: UpdateProviderProfileRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider_profile),
    db: Session = Depends(get_db),
):
    principal, provider = ctx
    if get_settings().APP_ENV == "production" and not principal.user.email_verified:
        raise AppError(
            403,
            "NOT_VERIFIED",
            "Vui lòng xác thực tài khoản qua mã OTP trước khi thực hiện thao tác này.",
        )
    rate_limiter.hit(
        f"prov_profile:{principal.user.id}",
        limit=30,
        window_seconds=300,
        message="Bạn thao tác cập nhật quá nhanh. Vui lòng thử lại sau ít phút.",
    )
    return update_provider_profile(db, provider, body)


@router.post("/api/v1/provider/tours", status_code=201)
def provider_create_tour(
    body: CreateTourRequest,
    response: Response,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    tour_out, is_replay = create_provider_tour(
        db, provider, body, idempotency_key=idempotency_key
    )
    if is_replay:
        response.status_code = 200
    return {"tour": tour_out, "idempotent_replay": is_replay}


@router.patch("/api/v1/provider/tours/{tour_id}")
def provider_update_tour(
    tour_id: str,
    body: UpdateTourRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return update_provider_tour(db, provider, tour_id, body)


@router.post("/api/v1/provider/tours/{tour_id}/submit")
def provider_submit_tour(
    tour_id: str,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"tour": submit_tour_for_review(db, provider, tour_id)}


@router.post("/api/v1/provider/tours/{tour_id}/toggle-active")
def provider_toggle_tour_active(
    tour_id: str,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"tour": toggle_tour_active(db, provider, tour_id)}


@router.post("/api/v1/provider/slots", status_code=201)
def provider_create_slot(
    body: CreateSlotRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {
        "slot": create_provider_slot(
            db,
            provider,
            tour_id=body.tour_id,
            date_str=body.date,
            start_time=body.start_time,
            capacity=body.capacity,
        )
    }


@router.post("/api/v1/provider/slots/recurring", status_code=201)
def provider_create_recurring_slots(
    body: CreateRecurringSlotsRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    slots = create_recurring_slots(
        db,
        provider,
        tour_id=body.tour_id,
        start_date=body.start_date,
        end_date=body.end_date,
        weekdays=body.weekdays,
        start_time=body.start_time,
        capacity=body.capacity,
    )
    return {"slots": slots}


@router.post("/api/v1/provider/slots/{slot_id}/toggle-lock")
def provider_toggle_slot_lock(
    slot_id: str,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"slot": toggle_slot_locked(db, provider, slot_id)}


@router.patch("/api/v1/provider/slots/{slot_id}/capacity")
def provider_update_slot_capacity(
    slot_id: str,
    body: UpdateSlotCapacityRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"slot": update_slot_capacity(db, provider, slot_id, body.delta)}


@router.patch("/api/v1/provider/slots/{slot_id}/reschedule")
def provider_reschedule_slot(
    slot_id: str,
    body: RescheduleSlotRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {
        "slot": reschedule_provider_slot(
            db,
            provider,
            slot_id,
            date_str=body.date,
            start_time=body.start_time,
            capacity=body.capacity,
        )
    }


async def _put_blob(
    content: bytes,
    pathname: str,
    content_type: str,
    *,
    oidc_token: str | None = None,
) -> str:
    """Store via the official Vercel Blob Python SDK (OIDC or read-write token)."""
    settings = get_settings()
    store_id = settings.BLOB_STORE_ID.strip() or os.environ.get("BLOB_STORE_ID", "").strip()
    rw_token = (
        settings.BLOB_READ_WRITE_TOKEN.strip()
        or os.environ.get("BLOB_READ_WRITE_TOKEN", "").strip()
        or os.environ.get("VERCEL_BLOB_READ_WRITE_TOKEN", "").strip()
    )
    if not store_id and not rw_token:
        raise AppError(
            503,
            "STORAGE_NOT_CONFIGURED",
            "Chưa cấu hình lưu trữ ảnh (BLOB_STORE_ID hoặc BLOB_READ_WRITE_TOKEN).",
        )

    async def _resolve_credentials() -> BlobCredentials:
        if store_id:
            token = (oidc_token or "").strip()
            if not token:
                try:
                    token = await get_vercel_oidc_token()
                except VercelOidcTokenError:
                    token = ""
            if token:
                return BlobCredentials(
                    token=token,
                    store_id=store_id,
                    kind=CredentialKind.OIDC,
                )
        if rw_token:
            if not rw_token.startswith("vercel_blob_rw_"):
                raise BlobCredentialsError("BLOB_READ_WRITE_TOKEN has an invalid format")
            embedded_store, sep, _ = rw_token[len("vercel_blob_rw_") :].partition("_")
            if not sep or not embedded_store.strip():
                raise BlobCredentialsError("BLOB_READ_WRITE_TOKEN has an invalid format")
            return BlobCredentials(
                token=rw_token,
                store_id=embedded_store.strip(),
                kind=CredentialKind.READ_WRITE,
            )
        raise BlobCredentialsError("Thiếu Vercel OIDC token hoặc BLOB_READ_WRITE_TOKEN.")

    try:
        async with vercel_session(
            service_options=[BlobServiceOptions(credentials_factory=_resolve_credentials)]
        ):
            result = await put_blob(
                pathname,
                content,
                access="public",
                content_type=content_type,
                add_random_suffix=False,
                allow_overwrite=False,
            )
    except BlobError as exc:
        logger.warning("Vercel Blob upload failed: %s", exc)
        raise AppError(
            502,
            "STORAGE_UPLOAD_FAILED",
            "Không thể tải ảnh lên hệ thống lưu trữ. Vui lòng thử lại sau.",
        ) from exc
    return result.url


@router.post("/api/v1/uploads/images")
async def upload_image(
    request: Request,
    file: UploadFile = File(...),
    _ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
):
    """Store uploaded tour image instead of bloating localStorage with base64.

    Serverless: Vercel Blob (filesystem is ephemeral). Local dev: disk under UPLOADS_DIR.
    """
    principal, _provider = _ctx
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"upload_img:{principal.user.id}",
            limit=30,
            window_seconds=600,
            message="Bạn tải ảnh lên quá nhanh. Vui lòng thử lại sau ít phút.",
        )
    )
    ext = Path(file.filename or "upload.jpg").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise AppError(422, "VALIDATION_ERROR", "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.")

    chunks: list[bytes] = []
    total_len = 0
    while True:
        chunk = await file.read(UPLOAD_CHUNK_BYTES)
        if not chunk:
            break
        total_len += len(chunk)
        if total_len > MAX_UPLOAD_BYTES:
            raise AppError(422, "VALIDATION_ERROR", "Ảnh tải lên không được vượt quá 5MB.")
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise AppError(422, "VALIDATION_ERROR", "Tệp ảnh trống.")

    detected = _detect_image_format(content)
    if not detected:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Nội dung tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ.",
        )
    safe_ext, safe_mime = detected

    settings = get_settings()
    filename = f"{uuid.uuid4().hex}{safe_ext}"
    if settings.SERVERLESS:
        oidc_token = request.headers.get("x-vercel-oidc-token")
        with HeadersContext(dict(request.headers)).use():
            url = await _put_blob(
                content,
                f"uploads/{filename}",
                safe_mime,
                oidc_token=oidc_token,
            )
        return {"url": url}

    def _write_local() -> None:
        uploads_dir = Path(settings.UPLOADS_DIR)
        uploads_dir.mkdir(parents=True, exist_ok=True)
        (uploads_dir / filename).write_bytes(content)

    await anyio.to_thread.run_sync(_write_local)
    return {"url": f"/uploads/{filename}"}
