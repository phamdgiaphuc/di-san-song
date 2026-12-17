import uuid
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from sqlalchemy.orm import Session

from src.auth.deps import AuthPrincipal, require_provider, require_provider_profile
from src.common.cache import apply_public_cache_headers
from src.common.config import get_settings
from src.common.db import get_db
from src.common.errors import AppError

from .models import Provider, Tour, TourRevision, TourSession
from .schemas import (
    CreateRecurringSlotsRequest,
    CreateSlotRequest,
    CreateTourRequest,
    UpdateSlotCapacityRequest,
    UpdateTourRequest,
)
from .service import (
    create_provider_tour,
    list_public_catalog,
    serialize_provider,
    serialize_session,
    serialize_tour,
    submit_tour_for_review,
    toggle_tour_active,
    update_provider_tour,
)
from .slots import (
    create_provider_slot,
    create_recurring_slots,
    toggle_slot_locked,
    update_slot_capacity,
)

router = APIRouter(tags=["Tours & Providers"])

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _is_public_tour(tour: Tour, provider: Provider | None) -> bool:
    return (
        tour.status == "published"
        and tour.is_active
        and provider is not None
        and provider.verification_status == "approved"
        and provider.is_active
    )


@router.get("/api/v1/catalog")
def get_catalog(
    response: Response,
    q: str = Query(default=""),
    craft: str | None = Query(default=None),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    apply_public_cache_headers(response, fresh=fresh or bool(q.strip()))
    return list_public_catalog(db, q=q, craft=craft)


@router.get("/api/v1/tours")
def list_tours(
    response: Response,
    q: str = Query(default=""),
    craft: str | None = Query(default=None),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    apply_public_cache_headers(response, fresh=fresh or bool(q.strip()))
    return list_public_catalog(db, q=q, craft=craft)


@router.get("/api/v1/tours/{tour_id}")
def get_tour_detail(tour_id: str, db: Session = Depends(get_db)):
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    provider = db.query(Provider).filter(Provider.id == tour.provider_id).first() if tour else None
    if not tour or not _is_public_tour(tour, provider):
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


@router.get("/api/v1/providers/{provider_id}")
def get_provider_public(provider_id: str, db: Session = Depends(get_db)):
    provider = db.query(Provider).filter(Provider.id == provider_id).first()
    if not provider or provider.verification_status != "approved" or not provider.is_active:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
    tours = (
        db.query(Tour)
        .filter(Tour.provider_id == provider.id, Tour.status == "published", Tour.is_active.is_(True))
        .all()
    )
    return {
        "provider": serialize_provider(provider),
        "tours": [serialize_tour(t) for t in tours],
    }


@router.get("/api/v1/provider/me")
def get_my_provider_dashboard_data(
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider_profile),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    tours = (
        db.query(Tour)
        .filter(Tour.provider_id == provider.id)
        .order_by(Tour.created_at.desc())
        .all()
    )
    tour_ids = [t.id for t in tours]
    slots = (
        db.query(TourSession)
        .filter(TourSession.tour_id.in_(tour_ids) if tour_ids else False)
        .order_by(TourSession.date.asc(), TourSession.start_time.asc())
        .all()
    )
    pending = {
        r.tour_id
        for r in db.query(TourRevision)
        .filter(TourRevision.provider_id == provider.id, TourRevision.status == "pending")
        .all()
    }
    return {
        "provider": serialize_provider(provider, include_private=True),
        "tours": [
            {**serialize_tour(t, include_private=True), "has_pending_revision": t.id in pending}
            for t in tours
        ],
        "slots": [serialize_session(s) for s in slots],
    }


@router.post("/api/v1/provider/tours", status_code=201)
def provider_create_tour(
    body: CreateTourRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"tour": create_provider_tour(db, provider, body)}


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


async def _put_blob(content: bytes, pathname: str, content_type: str) -> str:
    """Store via the Vercel Blob REST API (no official Python SDK exists)."""
    token = get_settings().BLOB_READ_WRITE_TOKEN
    if not token:
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Chưa cấu hình lưu trữ ảnh (BLOB_READ_WRITE_TOKEN).")
    async with httpx.AsyncClient(timeout=30) as client:
        res = await client.put(
            "https://blob.vercel-storage.com",
            params={"pathname": pathname},
            content=content,
            headers={
                "Authorization": f"Bearer {token}",
                "x-api-version": "12",
                "x-content-type": content_type,
                "x-allow-overwrite": "0",
            },
        )
    if res.status_code >= 300:
        raise AppError(502, "STORAGE_UPLOAD_FAILED", f"Blob upload failed ({res.status_code}).")
    return res.json()["url"]


@router.post("/api/v1/uploads/images")
async def upload_image(
    file: UploadFile = File(...),
    _ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
):
    """Store uploaded tour image instead of bloating localStorage with base64.

    Serverless: Vercel Blob (filesystem is ephemeral). Local dev: disk under UPLOADS_DIR.
    """
    ext = Path(file.filename or "upload.jpg").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise AppError(422, "VALIDATION_ERROR", "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise AppError(422, "VALIDATION_ERROR", "Ảnh tải lên không được vượt quá 5MB.")
    if not content:
        raise AppError(422, "VALIDATION_ERROR", "Tệp ảnh trống.")

    settings = get_settings()
    filename = f"{uuid.uuid4().hex}{ext}"
    if settings.SERVERLESS:
        url = await _put_blob(content, f"uploads/{filename}", file.content_type or "application/octet-stream")
        return {"url": url}
    uploads_dir = Path(settings.UPLOADS_DIR)
    uploads_dir.mkdir(parents=True, exist_ok=True)
    (uploads_dir / filename).write_bytes(content)
    return {"url": f"/uploads/{filename}"}
