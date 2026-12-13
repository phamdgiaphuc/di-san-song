"""Postgres-only behaviour. Skipped on SQLite; run with TEST_DATABASE_URL=postgresql://..."""

from types import SimpleNamespace

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from src import main_api

JOBS_LOCK_KEY = 918273645  # must match src/main_api.py


@pytest.fixture()
def pg(test_env):
    if test_env["engine"].dialect.name != "postgresql":
        pytest.skip("requires Postgres (set TEST_DATABASE_URL)")
    return test_env


def test_run_jobs_skips_when_another_run_holds_the_lock(pg, monkeypatch):
    stub = SimpleNamespace(
        JOBS_SECRET="s" * 32, SERVERLESS=True, PUBLIC_WEB_URL="http://localhost:3000", UPLOADS_DIR="uploads"
    )
    monkeypatch.setattr(main_api, "get_settings", lambda: stub)
    headers = {"X-Jobs-Secret": "s" * 32}
    with pg["engine"].connect() as other:
        other.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": JOBS_LOCK_KEY})
        res = pg["public"].post("/internal/run-jobs", headers=headers)
        assert res.status_code == 200 and res.json()["status"] == "skipped"
        other.rollback()  # release the lock
    res = pg["public"].post("/internal/run-jobs", headers=headers)
    assert res.json()["status"] == "ok"


@pytest.mark.parametrize("sql", ["UPDATE audit_logs SET action = 'x'", "DELETE FROM audit_logs"])
def test_audit_logs_trigger_blocks_update_and_delete(pg, sql):
    with pg["engine"].begin() as conn:
        n = conn.execute(text("SELECT count(*) FROM audit_logs")).scalar()
    if n == 0:
        pytest.skip("no audit rows to mutate")
    with pytest.raises(DBAPIError, match="append-only"):
        with pg["engine"].begin() as conn:
            conn.execute(text(sql))
