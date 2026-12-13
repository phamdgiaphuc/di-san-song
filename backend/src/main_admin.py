from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.admin.router import dev_router as admin_dev_router
from src.admin.router import router as admin_router
from src.common.config import get_settings
from src.common.db import SessionLocal, init_db
from src.common.errors import register_exception_handlers
from src.seed import seed_if_dev


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_if_dev(db)
    yield


def create_admin_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Di Sản Sống — Admin API",
        version="1.0.0",
        description="Isolated Admin Application Layer (:8001) with IP allowlist, MFA TOTP, 30-min single session, integrated Super Admin + Analyst.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.ADMIN_WEB_URL, "http://localhost:3001", "http://127.0.0.1:3001"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    app.include_router(admin_router)
    if settings.APP_ENV == "dev":
        app.include_router(admin_dev_router)

    @app.get("/health")
    def health():
        return {"status": "ok", "service": "admin-api", "port": 8001}

    return app


app = create_admin_app()
