import asyncio
import hmac
import logging
import threading
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path

import anyio
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from src.ai.models import ensure_ai_schema
from src.ai.router import router as ai_router
from src.ai.vector_store import has_pgvector_column
from src.auth.deps import extract_client_ip, guard_public_fresh_bypass
from src.auth.models import User
from src.auth.router import router as auth_router
from src.booking.router import dev_router as booking_dev_router
from src.booking.router import router as booking_router
from src.common.cache import (
    PUBLIC_CATALOG_NS,
    apply_public_cache_headers,
    cache_store,
    reset_cache,
)
from src.common import db as db_mod
from src.common.config import STRICT_ENVS, get_settings
from src.common.db import SessionLocal, get_db_topology_info, get_read_db, init_db
from src.common.errors import AppError, register_exception_handlers
from src.common.rate_limit import rate_limiter, reset_rate_limiter
from src.common.security_headers import register_security_headers_middleware
from src.common.telemetry import register_timing_middleware, trace_span
from src.common.time_utils import get_current_week_start_vn, utc_now
from src.common.uploads import register_uploads_route

logger = logging.getLogger(__name__)
security_logger = logging.getLogger("disansong.security")
from src.passport.models import WeeklyRanking
from src.passport.router import router as passport_router
from src.passport.service import list_public_reviews
from src.scheduler.jobs import run_all_jobs
from src.seed import seed_if_dev
from src.tour.models import Provider, Tour, TourSession
from src.tour.router import router as tour_router
from src.tour.service import (
    get_provider_stamp_stats_map,
    serialize_provider,
    serialize_session,
    serialize_tour,
)


_JOBS_THREAD_LOCK = threading.Lock()
_JOBS_ADVISORY_LOCK_KEY = 918273645


def execute_jobs_exclusively() -> dict:
    """Run all scheduler jobs under both an in-process lock and a dedicated Postgres advisory lock connection.

    Holding pg_try_advisory_xact_lock on a dedicated connection's transaction keeps the lock alive across
    every intermediate db.commit() inside run_all_jobs(db), while still auto-releasing safely on PgBouncer
    transaction pooling when the block exits.
    """
    if not _JOBS_THREAD_LOCK.acquire(blocking=False):
        return {"status": "skipped", "reason": "jobs already running"}
    try:
        target_eng = db_mod.engine
        if target_eng is not None and target_eng.dialect.name == "postgresql":
            with target_eng.connect() as lock_conn:
                with lock_conn.begin():
                    try:
                        lock_conn.exec_driver_sql(
                            "SET LOCAL idle_in_transaction_session_timeout = '300s'"
                        )
                    except Exception:
                        pass
                    acquired = lock_conn.execute(
                        text("SELECT pg_try_advisory_xact_lock(:k)"),
                        {"k": _JOBS_ADVISORY_LOCK_KEY},
                    ).scalar()
                    if not acquired:
                        return {"status": "skipped", "reason": "jobs already running"}
                    with db_mod.open_oltp_session() as db:
                        ensure_ai_schema(db.get_bind())
                        result = run_all_jobs(db)
                        pgvector_enabled = has_pgvector_column(db)
                    logger.info(
                        "run-jobs completed: %s (pgvector=%s)", result, pgvector_enabled
                    )
                    return {
                        "status": "ok",
                        "pgvector_enabled": pgvector_enabled,
                        **result,
                    }
        with db_mod.open_oltp_session() as db:
            ensure_ai_schema(db.get_bind())
            result = run_all_jobs(db)
            pgvector_enabled = has_pgvector_column(db)
        logger.info("run-jobs completed: %s (pgvector=%s)", result, pgvector_enabled)
        return {"status": "ok", "pgvector_enabled": pgvector_enabled, **result}
    finally:
        _JOBS_THREAD_LOCK.release()


def _run_scheduler_tick() -> None:
    execute_jobs_exclusively()


async def _scheduler_loop() -> None:
    # Let Uvicorn finish binding and serving /health before running the first background tick.
    await asyncio.sleep(2)
    while True:
        try:
            await asyncio.to_thread(_run_scheduler_tick)
        except Exception:
            logger.exception("scheduler loop failed")
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    task = None
    if not settings.SERVERLESS:
        # Local/long-lived runtime only. On serverless, tables are created by
        # seed/bootstrap ahead of time; jobs run via POST /internal/run-jobs.
        Path(settings.UPLOADS_DIR).mkdir(parents=True, exist_ok=True)
        init_db()
        with SessionLocal() as db:
            seed_if_dev(db)
        if getattr(settings, "BACKGROUND_SCHEDULER_ENABLED", True) and settings.APP_ENV != "test":
            task = asyncio.create_task(_scheduler_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()


def create_public_app() -> FastAPI:
    reset_rate_limiter()
    reset_cache()
    settings = get_settings()
    is_strict = settings.APP_ENV in STRICT_ENVS
    if is_strict:
        logging.getLogger("httpx").setLevel(logging.WARNING)
        logging.getLogger("httpcore").setLevel(logging.WARNING)
    if settings.APP_ENV == "production" and settings.SERVERLESS and not cache_store.is_distributed:
        logger.warning(
            "Running SERVERLESS production without Redis/Upstash: cache and rate limiter are per-instance only!"
        )
    app = FastAPI(
        title="Di Sản Sống — Public API",
        version="1.0.0",
        description="Public API (:8000) for Customer, Provider, Webhooks, Check-in, Passport & Rankings",
        docs_url=None if is_strict else "/docs",
        redoc_url=None if is_strict else "/redoc",
        openapi_url=None if is_strict else "/openapi.json",
        lifespan=lifespan,
    )
    allow_origins = [settings.PUBLIC_WEB_URL]
    if settings.APP_ENV in ("dev", "test"):
        for origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
            if origin not in allow_origins:
                allow_origins.append(origin)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Idempotency-Key",
            "X-Webhook-Signature",
            "X-Jobs-Secret",
            "X-Request-ID",
        ],
        expose_headers=(
            ["Server-Timing", "X-DB-Queries", "X-DB-Time-Ms", "X-Cache", "X-DB-Route"]
            if getattr(settings, "timing_headers_enabled", False)
            else []
        ),
    )
    register_timing_middleware(app, service_name="public-api")
    register_security_headers_middleware(app)
    register_exception_handlers(app)

    if not settings.SERVERLESS:
        register_uploads_route(app, Path(settings.UPLOADS_DIR))

    app.include_router(auth_router)
    app.include_router(tour_router)
    app.include_router(booking_router)
    app.include_router(passport_router)
    app.include_router(ai_router)
    if settings.APP_ENV == "dev":
        app.include_router(booking_dev_router)

    @app.post("/internal/run-jobs")
    async def run_jobs(
        request: Request,
        x_jobs_secret: str | None = Header(default=None),
    ):
        """External trigger replacing the in-process scheduler on serverless.

        Ping every 1-5 minutes with header `X-Jobs-Secret: <JOBS_SECRET>`.
        Fail-closed: 503 when JOBS_SECRET is not configured.
        """
        client_ip = extract_client_ip(request)
        try:
            await rate_limiter.acheck(
                f"internal_jobs_invalid:{client_ip}",
                limit=5,
                window_seconds=300,
                message="Quá nhiều yêu cầu khóa scheduler không hợp lệ.",
            )
            await rate_limiter.ahit(
                f"internal_jobs:{client_ip}",
                limit=10,
                window_seconds=60,
                message="Quá nhiều yêu cầu chạy scheduler.",
            )
        except AppError as exc:
            raise HTTPException(exc.status_code, exc.message) from exc

        settings = get_settings()
        if not settings.JOBS_SECRET:
            raise HTTPException(503, "JOBS_SECRET is not configured")
        if not x_jobs_secret or not hmac.compare_digest(x_jobs_secret, settings.JOBS_SECRET):
            await rate_limiter.arecord(f"internal_jobs_invalid:{client_ip}", window_seconds=300)
            security_logger.warning(
                "security_event action=JOBS_SECRET_INVALID ip=%s", client_ip
            )
            raise HTTPException(401, "invalid jobs secret")

        return await anyio.to_thread.run_sync(execute_jobs_exclusively)

    @app.get("/api/v1/bootstrap")
    def get_public_bootstrap(
        request: Request,
        response: Response,
        fresh: bool = Query(default=False),
        db: Session = Depends(get_read_db),
    ):
        guard_public_fresh_bypass(request, fresh)
        apply_public_cache_headers(response, fresh=fresh)
        ttl = getattr(get_settings(), "CACHE_PUBLIC_TTL_SECONDS", 30)

        def _load_bootstrap():
            with trace_span("public_bootstrap"):
                providers = (
                    db.query(Provider)
                    .join(User, User.id == Provider.user_id)
                    .filter(
                        Provider.verification_status == "approved",
                        Provider.is_active.is_(True),
                        User.status == "active",
                        User.deleted_at.is_(None),
                    )
                    .all()
                )
                approved_ids = {p.id for p in providers}
                stamp_map = get_provider_stamp_stats_map(db, approved_ids)
                serialized_providers = {
                    p.id: serialize_provider(p, stamp_stats=stamp_map.get(p.id))
                    for p in providers
                }

                tours = (
                    db.query(Tour)
                    .filter(
                        Tour.status == "published",
                        Tour.is_active.is_(True),
                        Tour.provider_id.in_(approved_ids),
                    )
                    .order_by(Tour.created_at.desc())
                    .all()
                    if approved_ids
                    else []
                )
                tour_ids = [t.id for t in tours]
                slot_cutoff = utc_now() - timedelta(days=7)
                slots = (
                    db.query(TourSession)
                    .filter(
                        TourSession.tour_id.in_(tour_ids),
                        TourSession.start_at >= slot_cutoff,
                    )
                    .order_by(TourSession.date.asc(), TourSession.start_time.asc())
                    .all()
                    if tour_ids
                    else []
                )
                reviews = list_public_reviews(db, limit=200) if approved_ids else []

                target_week = get_current_week_start_vn()
                ranking_rows = (
                    db.query(WeeklyRanking)
                    .filter(
                        WeeklyRanking.subject_type == "provider",
                        WeeklyRanking.week_start == target_week,
                        WeeklyRanking.subject_id.in_(approved_ids),
                    )
                    .order_by(WeeklyRanking.rank_position.asc())
                    .all()
                    if approved_ids
                    else []
                )
                ranking_entries = [
                    {
                        "rank": r.rank_position,
                        "week_start": target_week,
                        "provider": serialized_providers[r.subject_id],
                        "social_score": r.social_score,
                        "experience_score": r.experience_score,
                        "weekly_score": r.total_score,
                        "avg_rating": r.avg_rating,
                        "review_count": r.review_count,
                        "completed_bookings": r.completed_bookings,
                        "anti_cheat_flags": r.anti_cheat_flags or [],
                    }
                    for r in ranking_rows
                    if r.subject_id in serialized_providers
                ]

                return {
                    "providers": list(serialized_providers.values()),
                    "tours": [serialize_tour(t) for t in tours],
                    "slots": [serialize_session(s) for s in slots],
                    "reviews": reviews,
                    "rankings": {"week_start": target_week, "entries": ranking_entries},
                }

        return cache_store.get_or_load(
            PUBLIC_CATALOG_NS,
            "bootstrap",
            ttl,
            _load_bootstrap,
            bypass=fresh,
        )

    @app.get("/")
    async def root():
        payload = {
            "status": "ok",
            "service": "public-api",
            "health": "/health",
        }
        if get_settings().APP_ENV not in STRICT_ENVS:
            payload["docs"] = "/docs"
        return payload

    @app.get("/health")
    async def health():
        s = get_settings()
        if s.APP_ENV in STRICT_ENVS:
            return {"status": "ok", "service": "public-api"}
        return {
            "status": "ok",
            "service": "public-api",
            "port": 8000,
            "serverless": s.SERVERLESS,
            "topology": get_db_topology_info(),
        }

    return app


app = create_public_app()
