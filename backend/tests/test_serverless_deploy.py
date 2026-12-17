"""Serverless deploy wiring: Settings validation + POST /internal/run-jobs."""

from types import SimpleNamespace

import pytest
import pydantic

from src import main_api
from src.common.config import Settings

STRONG = {
    "JWT_SECRET_KEY": "a" * 40,
    "ADMIN_JWT_SECRET_KEY": "b" * 40,
    "REFUND_PREVIEW_SECRET": "c" * 40,
    "MOCK_GATEWAY_SECRET": "d" * 40,
    "CHECKIN_SIGNING_PRIVATE_KEY_PEM": "dummy-pem-present",
}


def test_staging_serverless_requires_jobs_secret(monkeypatch):
    monkeypatch.delenv("JOBS_SECRET", raising=False)
    with pytest.raises(pydantic.ValidationError):
        Settings(_env_file=None, APP_ENV="staging", SERVERLESS=True, **STRONG)
    # With a jobs secret it validates.
    Settings(_env_file=None, APP_ENV="staging", SERVERLESS=True, JOBS_SECRET="j" * 32, **STRONG)


def _patch_settings(monkeypatch, jobs_secret: str):
    stub = SimpleNamespace(
        JOBS_SECRET=jobs_secret,
        SERVERLESS=True,
        PUBLIC_WEB_URL="http://localhost:3000",
        UPLOADS_DIR="uploads",
    )
    monkeypatch.setattr(main_api, "get_settings", lambda: stub)


def test_run_jobs_unconfigured_is_503(test_env, monkeypatch):
    _patch_settings(monkeypatch, "")
    res = test_env["public"].post("/internal/run-jobs", headers={"X-Jobs-Secret": "x" * 32})
    assert res.status_code == 503


def test_run_jobs_rejects_wrong_secret(test_env, monkeypatch):
    _patch_settings(monkeypatch, "s" * 32)
    assert test_env["public"].post("/internal/run-jobs").status_code == 401
    res = test_env["public"].post("/internal/run-jobs", headers={"X-Jobs-Secret": "wrong"})
    assert res.status_code == 401


def test_run_jobs_with_correct_secret(test_env, monkeypatch):
    _patch_settings(monkeypatch, "s" * 32)
    res = test_env["public"].post("/internal/run-jobs", headers={"X-Jobs-Secret": "s" * 32})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "ok"
    assert "expired_holds" in body


def test_vercel_json_uses_zero_config_fastapi_without_path_rewriting():
    """Vercel Zero-Config FastAPI routes all paths to api/index.py natively; adding a catch-all rewrite
    to /api/index rewrites scope['path'] to '/api/index' and causes FastAPI 404 on every route."""
    import json
    from pathlib import Path

    cfg = json.loads((Path(__file__).resolve().parents[1] / "vercel.json").read_text(encoding="utf-8"))
    assert "api/index.py" in cfg.get("functions", {})
    assert "rewrites" not in cfg
    assert cfg.get("regions") == ["sin1"]
    assert cfg.get("fluid") is True


def test_public_bootstrap_and_cache_headers(test_env):
    pub = test_env["public"]

    boot = pub.get("/api/v1/bootstrap")
    assert boot.status_code == 200, boot.text
    assert "s-maxage=" in boot.headers.get("cache-control", "")
    assert "s-maxage=" in boot.headers.get("cdn-cache-control", "")

    cat = pub.get("/api/v1/catalog")
    rev = pub.get("/api/v1/reviews")
    rnk = pub.get("/api/v1/rankings")
    for res in (cat, rev, rnk):
        assert res.status_code == 200
        assert "s-maxage=" in res.headers.get("cache-control", "")
        assert "s-maxage=" in res.headers.get("cdn-cache-control", "")

    body = boot.json()
    assert body["providers"] == cat.json()["providers"]
    assert body["tours"] == cat.json()["tours"]
    assert body["slots"] == cat.json()["slots"]
    assert body["reviews"] == rev.json()["reviews"]
    assert body["rankings"] == rnk.json()

    boot_fresh = pub.get("/api/v1/bootstrap?fresh=1")
    cat_fresh = pub.get("/api/v1/catalog?fresh=1")
    assert boot_fresh.status_code == 200
    assert boot_fresh.headers.get("cache-control") == "no-store"
    assert cat_fresh.status_code == 200
    assert cat_fresh.headers.get("cache-control") == "no-store"


def test_gen_secrets_output_is_valid_for_staging_serverless():
    from cryptography.hazmat.primitives import serialization

    from src.gen_secrets import SECRET_NAMES, generate

    values = generate()
    assert len({values[n] for n in SECRET_NAMES}) == len(SECRET_NAMES)  # all distinct
    # Single-line PEM with literal \n (as pasted into .env / Vercel) must load as a real key.
    cfg = Settings(_env_file=None, APP_ENV="staging", SERVERLESS=True, **values)
    key = serialization.load_pem_private_key(cfg.CHECKIN_SIGNING_PRIVATE_KEY_PEM.encode(), password=None)
    assert key.curve.name == "secp256r1"
