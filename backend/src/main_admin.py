import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.admin.router import router as admin_router
from src.auth.deps import check_admin_source_ip
from src.common.cache import reset_cache
from src.common.config import STRICT_ENVS, get_settings
from src.common.db import SessionLocal, get_db_topology_info, init_db
from src.common.errors import register_exception_handlers
from src.common.rate_limit import reset_rate_limiter
from src.common.security_headers import register_security_headers_middleware
from src.common.telemetry import register_timing_middleware
from src.common.uploads import register_uploads_route
from src.seed import seed_if_dev


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_if_dev(db)
    yield


def create_admin_app() -> FastAPI:
    reset_rate_limiter()
    reset_cache()
    settings = get_settings()
    is_strict = settings.APP_ENV in STRICT_ENVS
    if is_strict:
        logging.getLogger("httpx").setLevel(logging.WARNING)
        logging.getLogger("httpcore").setLevel(logging.WARNING)
    app = FastAPI(
        title="Di Sản Sống — Admin API",
        version="1.0.0",
        description="Isolated Admin Application Layer (:8001) with IP allowlist and single active session, integrated Super Admin + Analyst. Runs only on the owner's machine.",
        docs_url=None if is_strict else "/docs",
        redoc_url=None if is_strict else "/redoc",
        openapi_url=None if is_strict else "/openapi.json",
        lifespan=lifespan,
    )
    allow_origins = [settings.ADMIN_WEB_URL]
    if settings.APP_ENV in ("dev", "test"):
        for origin in ("http://localhost:3001", "http://127.0.0.1:3001"):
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
    register_timing_middleware(app, service_name="admin-api")
    register_security_headers_middleware(app)
    register_exception_handlers(app)

    if not settings.SERVERLESS:
        register_uploads_route(
            app,
            Path(settings.UPLOADS_DIR),
            dependencies=[Depends(check_admin_source_ip)],
        )

    app.include_router(admin_router)

    @app.get("/health")
    async def health():
        s = get_settings()
        if s.APP_ENV in STRICT_ENVS:
            return {"status": "ok", "service": "admin-api"}
        return {
            "status": "ok",
            "service": "admin-api",
            "port": 8001,
            "topology": get_db_topology_info(),
        }

    return app


app = create_admin_app()
