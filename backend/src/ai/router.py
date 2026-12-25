import anyio
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    extract_client_ip,
    get_optional_principal,
    require_customer,
    require_provider,
)
from src.common.config import get_settings
from src.common.db import get_db, get_read_db
from src.common.errors import AppError
from src.common.rate_limit import rate_limiter
from src.tour.models import Provider

from .chat_service import ChatRequest, arun_chat_sync, astream_chat_sse
from .guard import ensure_enabled, ensure_quota
from .insights_service import aget_passport_recommendations, aget_tour_review_summary
from .provider_service import (
    ReviewReplyRequest,
    TourDraftRequest,
    agenerate_tour_draft,
    asuggest_review_replies,
)
from .search import asemantic_search_tours

router = APIRouter(prefix="/api/v1/ai", tags=["AI Assistant"])

AI_FEATURES = [
    "provider_tour_draft",
    "provider_review_reply",
    "search",
    "chat",
    "review_summary",
    "recommendations",
]


@router.get("/status")
def ai_status():
    s = get_settings()
    return {
        "enabled": bool(s.AI_ENABLED),
        "features": AI_FEATURES if s.AI_ENABLED else [],
    }


@router.post("/provider/tour-draft")
async def provider_tour_draft(
    body: TourDraftRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    ensure_enabled()
    principal, provider = ctx
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:draft:{provider.id}",
            limit=5,
            window_seconds=60,
            message="Bạn gọi gợi ý AI quá nhanh. Vui lòng thử lại sau 1 phút.",
        )
    )
    return await agenerate_tour_draft(db, user_id=principal.user.id, provider=provider, req=body)


@router.post("/provider/review-reply")
async def provider_review_reply(
    body: ReviewReplyRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    ensure_enabled()
    principal, provider = ctx
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:reply:{provider.id}",
            limit=5,
            window_seconds=60,
            message="Bạn gọi gợi ý AI quá nhanh. Vui lòng thử lại sau 1 phút.",
        )
    )
    return await asuggest_review_replies(
        db,
        user_id=principal.user.id,
        provider=provider,
        review_id=body.review_id,
    )


@router.get("/search")
async def ai_search(
    request: Request,
    q: str = Query(default="", max_length=500),
    limit: int = Query(default=8, ge=1, le=20),
    craft: str | None = Query(default=None),
    principal: AuthPrincipal | None = Depends(get_optional_principal),
    db: Session = Depends(get_read_db),
):
    ensure_enabled()
    client_ip = extract_client_ip(request)
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:search:{client_ip}",
            limit=20,
            window_seconds=60,
            message="Bạn tìm kiếm quá nhanh. Vui lòng thử lại sau giây lát.",
        )
    )
    return await asemantic_search_tours(
        db,
        q,
        limit=limit,
        user_id=principal.user.id if principal else None,
        craft=craft,
    )


@router.post("/chat")
async def ai_chat(
    body: ChatRequest,
    stream: bool = Query(default=True),
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    ensure_enabled()
    if body.messages[-1].role != "user":
        raise AppError(422, "VALIDATION_ERROR", "Tin nhắn cuối cùng phải từ người dùng.")
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:chat:{principal.user.id}",
            limit=10,
            window_seconds=60,
            message="Bạn gửi tin nhắn cho trợ lý AI quá nhanh. Vui lòng chờ giây lát.",
        )
    )
    await anyio.to_thread.run_sync(ensure_quota, db, principal.user.id)
    # Release request OLTP session before any LLM network I/O or streaming begins.
    await anyio.to_thread.run_sync(db.close)
    if not stream:
        return await arun_chat_sync(principal, body)
    return StreamingResponse(
        astream_chat_sse(principal, body),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/tours/{tour_id}/review-summary")
async def ai_tour_review_summary(
    tour_id: str,
    request: Request,
    principal: AuthPrincipal | None = Depends(get_optional_principal),
    db: Session = Depends(get_read_db),
):
    ensure_enabled()
    client_ip = extract_client_ip(request)
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:revsum:{client_ip}",
            limit=20,
            window_seconds=60,
            message="Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.",
        )
    )
    return await aget_tour_review_summary(
        db,
        tour_id=tour_id,
        user_id=principal.user.id if principal else None,
    )


@router.get("/recommendations")
async def ai_recommendations(
    limit: int = Query(default=4, ge=1, le=8),
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_read_db),
):
    ensure_enabled()
    await anyio.to_thread.run_sync(
        lambda: rate_limiter.hit(
            f"ai:rec:{principal.user.id}",
            limit=20,
            window_seconds=60,
            message="Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.",
        )
    )
    return await aget_passport_recommendations(db, user_id=principal.user.id, limit=limit)
