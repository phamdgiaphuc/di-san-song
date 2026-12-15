import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from src.auth.router import router as auth_router
from src.booking.router import dev_router as booking_dev_router
from src.booking.router import router as booking_router
from src.common.config import get_settings
from src.common.db import SessionLocal, get_db, init_db
from src.common.errors import register_exception_handlers

logger = logging.getLogger(__name__)
from src.passport.router import router as passport_router
from src.scheduler.jobs import run_all_jobs
from src.seed import seed_if_dev
from src.tour.router import router as tour_router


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
