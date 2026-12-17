import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from src.auth.router import router as auth_router
from src.booking.router import dev_router as booking_dev_router
from src.booking.router import router as booking_router
from src.common.cache import apply_public_cache_headers
from src.common.config import get_settings
from src.common.db import SessionLocal, get_db, init_db
from src.common.errors import register_exception_handlers
from src.common.time_utils import get_current_week_start_vn

logger = logging.getLogger(__name__)
from src.passport.models import Review, WeeklyRanking
from src.passport.router import router as passport_router
from src.passport.service import serialize_review
from src.scheduler.jobs import run_all_jobs
from src.seed import seed_if_dev
from src.tour.models import Provider, Tour, TourSession
from src.tour.router import router as tour_router
from src.tour.service import serialize_provider, serialize_session, serialize_tour


async def _scheduler_loop() -> None:
    while True:
        try:
            with SessionLocal() as db:
                run_all_jobs(db)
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
        task = asyncio.create_task(_scheduler_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()


def create_public_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Di Sản Sống — Public API",
        version="1.0.0",
        description="Public API (:8000) for Customer, Provider, Webhooks, Check-in, Passport & Rankings",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.PUBLIC_WEB_URL, "http://localhost:3000", "http://127.0.0.1:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    if not settings.SERVERLESS:
        uploads_dir = Path(settings.UPLOADS_DIR)
        uploads_dir.mkdir(parents=True, exist_ok=True)
        app.mount("/uploads", StaticFiles(directory=str(uploads_dir)), name="uploads")

    app.include_router(auth_router)
    app.include_router(tour_router)
    app.include_router(booking_router)
    app.include_router(passport_router)
    if settings.APP_ENV == "dev":
        app.include_router(booking_dev_router)

    @app.post("/internal/run-jobs")
    def run_jobs(
        x_jobs_secret: str | None = Header(default=None),
        db: Session = Depends(get_db),
    ):
        """External trigger replacing the in-process scheduler on serverless.

        Ping every 1-5 minutes with header `X-Jobs-Secret: <JOBS_SECRET>`.
        Fail-closed: 503 when JOBS_SECRET is not configured.
        """
        settings = get_settings()
        if not settings.JOBS_SECRET:
            raise HTTPException(503, "JOBS_SECRET is not configured")
        if not x_jobs_secret or not hmac.compare_digest(x_jobs_secret, settings.JOBS_SECRET):
            raise HTTPException(401, "invalid jobs secret")
        # Serialize concurrent pings: transaction-scoped advisory lock works on
        # Postgres/PgBouncer and is released by the commit inside run_all_jobs.
        if db.get_bind().dialect.name == "postgresql":
            acquired = db.execute(
                text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": 918273645}
            ).scalar()
            if not acquired:
                db.rollback()
                return {"status": "skipped", "reason": "jobs already running"}
        result = run_all_jobs(db)
        logger.info("run-jobs completed: %s", result)
        return {"status": "ok", **result}

    @app.get("/api/v1/bootstrap")
    def get_public_bootstrap(
        response: Response,
        fresh: bool = Query(default=False),
        db: Session = Depends(get_db),
    ):
        apply_public_cache_headers(response, fresh=fresh)
        providers = (
            db.query(Provider)
            .filter(Provider.verification_status == "approved", Provider.is_active.is_(True))
            .all()
        )
        approved_ids = {p.id for p in providers}
        serialized_providers = {p.id: serialize_provider(p) for p in providers}

        tours = (
            db.query(Tour)
            .filter(
                Tour.status == "published",
                Tour.is_active.is_(True),
                Tour.provider_id.in_(approved_ids) if approved_ids else False,
            )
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
        reviews = db.query(Review).order_by(Review.created_at.desc()).all()

        target_week = get_current_week_start_vn()
        ranking_rows = (
            db.query(WeeklyRanking)
            .filter(
                WeeklyRanking.subject_type == "provider",
                WeeklyRanking.week_start == target_week,
                WeeklyRanking.subject_id.in_(approved_ids) if approved_ids else False,
            )
            .order_by(WeeklyRanking.rank_position.asc())
            .all()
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
            "reviews": [serialize_review(r) for r in reviews],
            "rankings": {"week_start": target_week, "entries": ranking_entries},
        }

    @app.get("/")
    def root():
        return {
            "status": "ok",
            "service": "public-api",
            "health": "/health",
            "docs": "/docs",
        }

    @app.get("/health")
    def health():
        return {
            "status": "ok",
            "service": "public-api",
            "port": 8000,
            "serverless": get_settings().SERVERLESS,
        }

    return app


app = create_public_app()
