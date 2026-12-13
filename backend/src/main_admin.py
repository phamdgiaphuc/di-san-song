from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.admin.router import router as admin_router
from src.common.config import get_settings
from src.common.db import SessionLocal, init_db
from src.common.errors import register_exception_handlers
from src.common.rate_limit import reset_rate_limiter
from src.seed import seed_if_dev


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_if_dev(db)
    yield


def create_admin_app() -> FastAPI:
    reset_rate_limiter()
    settings = get_settings()
    app = FastAPI(
        title="Di Sản Sống — Admin API",
        version="1.0.0",
        description="Isolated Admin Application Layer (:8001) with IP allowlist and single active session, integrated Super Admin + Analyst. Runs only on the owner's machine.",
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
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    app.include_router(admin_router)

    @app.get("/health")
    def health():
        return {"status": "ok", "service": "admin-api", "port": 8001}

    return app


app = create_admin_app()
