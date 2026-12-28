import anyio
from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    extract_client_ip,
    get_optional_principal,
    require_customer,
    require_provider,
)
from src.common import db as db_mod
from src.common.cache import apply_public_cache_headers
from src.common.config import get_settings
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
async def ai_status(response: Response):
    apply_public_cache_headers(response, fresh=False, s_maxage=60, swr=600)
    s = get_settings()
    return {
        "enabled": bool(s.AI_ENABLED),
        "features": AI_FEATURES if s.AI_ENABLED else [],
    }


@router.post("/provider/tour-draft")
async def provider_tour_draft(
    body: TourDraftRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
):
    ensure_enabled()
    principal, provider = ctx
    await rate_limiter.ahit(
        f"ai:draft:{provider.id}",
        limit=5,
        window_seconds=60,
        message="Bạn gọi gợi ý AI quá nhanh. Vui lòng thử lại sau 1 phút.",
    )
    return await agenerate_tour_draft(None, user_id=principal.user.id, provider=provider, req=body)


@router.post("/provider/review-reply")
async def provider_review_reply(
    body: ReviewReplyRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
):
    ensure_enabled()
    principal, provider = ctx
    await rate_limiter.ahit(
        f"ai:reply:{provider.id}",
        limit=5,
        window_seconds=60,
        message="Bạn gọi gợi ý AI quá nhanh. Vui lòng thử lại sau 1 phút.",
    )
    return await asuggest_review_replies(
        None,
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
):
    ensure_enabled()
    client_ip = extract_client_ip(request)
    await rate_limiter.ahit(
        f"ai:search:{client_ip}",
        limit=20,
        window_seconds=60,
        message="Bạn tìm kiếm quá nhanh. Vui lòng thử lại sau giây lát.",
    )
    if principal is None:
        anon_day_limit = int(getattr(get_settings(), "AI_ANONYMOUS_IP_DAILY_SEARCH_LIMIT", 60))
        await rate_limiter.ahit(
            f"ai:search_anon_day:{client_ip}",
            limit=anon_day_limit,
            window_seconds=86400,
            message="Bạn đã dùng hết lượt tìm kiếm AI miễn phí trong ngày. Vui lòng đăng nhập để tiếp tục sử dụng.",
        )
    return await asemantic_search_tours(
        None,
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
):
    ensure_enabled()
    if body.messages[-1].role != "user":
        raise AppError(422, "VALIDATION_ERROR", "Tin nhắn cuối cùng phải từ người dùng.")
    await rate_limiter.ahit(
        f"ai:chat:{principal.user.id}",
        limit=10,
        window_seconds=60,
        message="Bạn gửi tin nhắn cho trợ lý AI quá nhanh. Vui lòng chờ giây lát.",
    )

    def _check_quota() -> None:
        with db_mod.open_oltp_session(mark_route=False) as qdb:
            ensure_quota(qdb, principal.user.id)

    await anyio.to_thread.run_sync(_check_quota)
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
):
    ensure_enabled()
    client_ip = extract_client_ip(request)
    await rate_limiter.ahit(
        f"ai:revsum:{client_ip}",
        limit=20,
        window_seconds=60,
        message="Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.",
    )
    if principal is None:
        anon_day_limit = int(getattr(get_settings(), "AI_ANONYMOUS_IP_DAILY_SEARCH_LIMIT", 60))
        await rate_limiter.ahit(
            f"ai:revsum_anon_day:{client_ip}",
            limit=anon_day_limit,
            window_seconds=86400,
            message="Bạn đã dùng hết lượt tóm tắt AI miễn phí trong ngày. Vui lòng đăng nhập để tiếp tục sử dụng.",
        )
    return await aget_tour_review_summary(
        None,
        tour_id=tour_id,
        user_id=principal.user.id if principal else None,
    )


@router.get("/recommendations")
async def ai_recommendations(
    limit: int = Query(default=4, ge=1, le=8),
    principal: AuthPrincipal = Depends(require_customer),
):
    ensure_enabled()
    await rate_limiter.ahit(
        f"ai:rec:{principal.user.id}",
        limit=20,
        window_seconds=60,
        message="Bạn thao tác quá nhanh. Vui lòng thử lại sau giây lát.",
    )
    return await aget_passport_recommendations(None, user_id=principal.user.id, limit=limit)
