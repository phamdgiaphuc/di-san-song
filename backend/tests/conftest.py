import os
import sys
from pathlib import Path

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from src.common import db as db_mod  # noqa: E402
from src.common.db import create_db_engine, init_db  # noqa: E402
from src import main_admin, main_api  # noqa: E402
from src.main_admin import create_admin_app  # noqa: E402
from src.main_api import create_public_app  # noqa: E402
from src.seed import (  # noqa: E402
    CONTENT_MGR_SECRET,
    SUPER_ADMIN_1_SECRET,
    SUPER_ADMIN_2_SECRET,
    seed_database,
)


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
    monkeypatch.setattr(db_mod, "SessionLocal", TestingSession)
    # The app lifespans and the scheduler loop import SessionLocal by name: patch those too,
    # otherwise running the suite writes into the developer's real disansong.db.
    monkeypatch.setattr(main_api, "SessionLocal", TestingSession)
    monkeypatch.setattr(main_admin, "SessionLocal", TestingSession)

    def override_get_db():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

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
    eng.dispose()


def login_public(client: TestClient, identifier: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def login_admin(client: TestClient, email: str, password: str, secret: str) -> dict:
    code = pyotp.TOTP(secret).now()
    res = client.post(
        "/api/v1/admin/login",
        json={"email": email, "password": password, "mfa_code": code},
    )
    assert res.status_code == 200, res.text
    return res.json()


def totp_now(secret: str) -> str:
    return pyotp.TOTP(secret).now()


__all__ = [
    "SUPER_ADMIN_1_SECRET",
    "SUPER_ADMIN_2_SECRET",
    "CONTENT_MGR_SECRET",
    "login_public",
    "login_admin",
    "totp_now",
]
