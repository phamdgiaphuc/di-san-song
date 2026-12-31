import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Pin the test environment BEFORE any src import so a developer's local backend/.env
# (e.g. APP_ENV=staging with a real Neon DATABASE_URL) can never leak into the suite.
os.environ.update(
    APP_ENV="dev",
    PAYMENT_GATEWAY="mock",
    SERVERLESS="false",
    BACKGROUND_SCHEDULER_ENABLED="false",
    AI_ENABLED="false",
    DATABASE_URL="sqlite:///./.pytest_unused.db",
    DATABASE_READ_URL="",
    DATABASE_ADMIN_URL="",
    REDIS_URL="",
    UPSTASH_REDIS_REST_URL="",
    UPSTASH_REDIS_REST_TOKEN="",
)
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from src.common import db as db_mod  # noqa: E402
from src.common.cache import reset_cache  # noqa: E402
from src.common.db import create_db_engine, init_db  # noqa: E402
from src import main_admin, main_api  # noqa: E402
from src.main_admin import create_admin_app  # noqa: E402
from src.main_api import create_public_app  # noqa: E402
from src.seed import seed_database  # noqa: E402


@pytest.fixture()
def test_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    # Set TEST_DATABASE_URL to run the suite on a real (empty, disposable) Postgres.
    test_url = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{(tmp_path / 'test_disansong.db').as_posix()}"
    eng = create_db_engine(test_url)
    if eng.dialect.name == "postgresql":
        with eng.begin() as conn:
            conn.execute(text("DROP SCHEMA public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    TestingSession = sessionmaker(
        bind=eng, autoflush=False, autocommit=False, expire_on_commit=False
    )

    monkeypatch.setattr(db_mod, "engine", eng)
    monkeypatch.setattr(db_mod, "read_engine", None)
    monkeypatch.setattr(db_mod, "admin_engine", None)
    monkeypatch.setattr(db_mod, "SessionLocal", TestingSession)
    monkeypatch.setattr(db_mod, "ReadSessionLocal", None)
    monkeypatch.setattr(db_mod, "AdminSessionLocal", None)
    # Prevent get_read_db()/get_admin_db() from lazily spawning extra Postgres pools per test
    # (which would use settings.DATABASE_URL or leak open connections across DROP SCHEMA CASCADE).
    # Tests that explicitly patch db_mod.ReadSessionLocal / AdminSessionLocal still take effect.
    monkeypatch.setattr(db_mod, "_ensure_read_session_factory", lambda: db_mod.ReadSessionLocal)
    monkeypatch.setattr(db_mod, "_ensure_admin_session_factory", lambda: db_mod.AdminSessionLocal)
    # The app lifespans and the scheduler loop import SessionLocal by name: patch those too,
    # otherwise running the suite writes into the developer's real disansong.db.
    monkeypatch.setattr(main_api, "SessionLocal", TestingSession)
    monkeypatch.setattr(main_admin, "SessionLocal", TestingSession)
    reset_cache()

    async def override_get_db():
        async for s in db_mod.get_db():
            yield s

    init_db(eng)
    with TestingSession() as s:
        seed_database(s)

    pub_app = create_public_app()
    adm_app = create_admin_app()
    pub_app.dependency_overrides[db_mod.get_db] = override_get_db
    adm_app.dependency_overrides[db_mod.get_db] = override_get_db

    with TestClient(pub_app) as pub_client, TestClient(adm_app) as adm_client:
        yield {
            "public": pub_client,
            "admin": adm_client,
            "SessionLocal": TestingSession,
            "engine": eng,
        }
    if db_mod.read_engine is not None and db_mod.read_engine is not eng:
        db_mod.read_engine.dispose()
    if db_mod.admin_engine is not None and db_mod.admin_engine is not eng:
        db_mod.admin_engine.dispose()
    eng.dispose()


def login_public(
    client: TestClient,
    identifier: str,
    password: str,
    role: str | None = None,
) -> dict:
    eff_role = role or ("provider" if password == "provider123" else "customer")
    res = client.post(
        "/api/v1/auth/login",
        json={"identifier": identifier, "password": password, "role": eff_role},
    )
    assert res.status_code == 200, res.text
    return res.json()


def login_admin(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/v1/admin/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


__all__ = ["login_public", "login_admin"]
