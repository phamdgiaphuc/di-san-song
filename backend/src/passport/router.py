from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.auth.deps import (
    AuthPrincipal,
    guard_public_fresh_bypass,
    require_customer,
    require_provider,
    require_verified_principal,
)
from src.common.cache import PUBLIC_CATALOG_NS, apply_public_cache_headers, cache_store
from src.common.config import get_settings
from src.common.db import get_db, get_read_db
from src.tour.models import Provider

from .service import (
    compute_passport_summary,
    get_ranking_snapshot,
    list_public_reviews,
    record_provider_interaction,
    reply_to_review,
    submit_review,
)

router = APIRouter(tags=["Passport, Reviews & Rankings"])


class CreateReviewRequest(BaseModel):
    booking_id: str
    rating: int = Field(ge=1, le=5)
    comment: str = Field(max_length=2000)


class ReplyReviewRequest(BaseModel):
    reply: str = Field(max_length=2000)


class InteractionRequest(BaseModel):
    provider_id: str
    action_type: Literal["like", "comment", "share", "follow", "click"]


@router.get("/api/v1/passport/me")
def get_my_passport(
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    return compute_passport_summary(db, principal.user.id)


@router.get("/api/v1/rankings")
def get_leaderboard(
    request: Request,
    response: Response,
    week_start: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    guard_public_fresh_bypass(request, fresh)
    apply_public_cache_headers(response, fresh=fresh)
    ttl = getattr(get_settings(), "CACHE_PUBLIC_TTL_SECONDS", 30)
    return cache_store.get_or_load(
        PUBLIC_CATALOG_NS,
        f"rankings:{week_start or 'current'}",
        ttl,
        lambda: get_ranking_snapshot(db, week_start=week_start),
        bypass=fresh,
    )


@router.post("/api/v1/interactions", status_code=201)
def create_interaction(
    body: InteractionRequest,
    principal: AuthPrincipal = Depends(require_verified_principal),
    db: Session = Depends(get_db),
):
    return record_provider_interaction(
        db,
        user_id=principal.user.id,
        provider_id=body.provider_id,
        action_type=body.action_type,
    )


@router.get("/api/v1/reviews")
def list_reviews(
    request: Request,
    response: Response,
    tour_id: str | None = Query(default=None, max_length=64),
    provider_id: str | None = Query(default=None, max_length=64),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    fresh: bool = Query(default=False),
    db: Session = Depends(get_read_db),
):
    guard_public_fresh_bypass(request, fresh)
    apply_public_cache_headers(response, fresh=fresh)
    ttl = getattr(get_settings(), "CACHE_PUBLIC_TTL_SECONDS", 30)
    return cache_store.get_or_load(
        PUBLIC_CATALOG_NS,
        f"reviews:{tour_id or '*'}:{provider_id or '*'}:{limit}:{offset}",
        ttl,
        lambda: {
            "reviews": list_public_reviews(
                db,
                tour_id=tour_id,
                provider_id=provider_id,
                limit=limit,
                offset=offset,
            )
        },
        bypass=fresh,
    )


@router.post("/api/v1/reviews", status_code=201)
def post_review(
    body: CreateReviewRequest,
    principal: AuthPrincipal = Depends(require_customer),
    db: Session = Depends(get_db),
):
    return {
        "review": submit_review(
            db,
            booking_id=body.booking_id,
            user_id=principal.user.id,
            user_name=principal.user.full_name,
            rating=body.rating,
            comment=body.comment,
        )
    }


@router.post("/api/v1/provider/reviews/{review_id}/reply")
def provider_reply_review(
    review_id: str,
    body: ReplyReviewRequest,
    ctx: tuple[AuthPrincipal, Provider] = Depends(require_provider),
    db: Session = Depends(get_db),
):
    _, provider = ctx
    return {"review": reply_to_review(db, review_id=review_id, provider=provider, reply_text=body.reply)}
