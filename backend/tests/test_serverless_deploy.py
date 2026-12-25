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


def _patch_upload_settings(monkeypatch, *, store_id: str = "", rw_token: str = ""):
    from src.tour import router as tour_router

    stub = SimpleNamespace(
        SERVERLESS=True,
        BLOB_STORE_ID=store_id,
        BLOB_READ_WRITE_TOKEN=rw_token,
        UPLOADS_DIR="uploads",
    )
    monkeypatch.setattr(tour_router, "get_settings", lambda: stub)
    return tour_router


def test_serverless_upload_unconfigured_returns_503(test_env, monkeypatch):
    from tests.conftest import login_public

    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL_BLOB_READ_WRITE_TOKEN", raising=False)
    _patch_upload_settings(monkeypatch)

    pub = test_env["public"]
    token = login_public(pub, "0987654321", "provider123")["access_token"]
    res = pub.post(
        "/api/v1/uploads/images",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": ("tour.jpg", b"\xff\xd8\xff\xe0fake-jpeg-bytes", "image/jpeg")},
    )
    assert res.status_code == 503
    assert res.json()["code"] == "STORAGE_NOT_CONFIGURED"


def test_serverless_upload_uses_oidc_with_blob_store_id(test_env, monkeypatch):
    from vercel.blob import CredentialKind, PutResult

    from tests.conftest import login_public

    tour_router = _patch_upload_settings(monkeypatch, store_id="store_vPWyMn4GI5AG4JBN")
    captured = {}

    async def fake_put_blob(pathname, body, *, access, content_type=None, **_kwargs):
        from vercel.blob import get_active_session, get_blob_service

        creds = await get_blob_service(get_active_session())._get_credentials()
        captured["creds"] = creds
        captured["access"] = access
        captured["pathname"] = pathname
        captured["content_type"] = content_type
        captured["body"] = body
        return PutResult(
            url=f"https://vpwyMn4gi5ag4jbn.public.blob.vercel-storage.com/{pathname}",
            download_url=f"https://vpwyMn4gi5ag4jbn.public.blob.vercel-storage.com/{pathname}?download=1",
            pathname=pathname,
            content_type=content_type or "image/jpeg",
            content_disposition="inline",
            etag='"etag-1"',
        )

    monkeypatch.setattr(tour_router, "put_blob", fake_put_blob)

    pub = test_env["public"]
    token = login_public(pub, "0987654321", "provider123")["access_token"]
    res = pub.post(
        "/api/v1/uploads/images",
        headers={
            "Authorization": f"Bearer {token}",
            "x-vercel-oidc-token": "oidc-jwt-from-header",
        },
        files={"file": ("craft.png", b"\x89PNG\r\n\x1a\npng-bytes", "image/png")},
    )
    assert res.status_code == 200, res.text
    assert res.json()["url"].startswith("https://")
    assert captured["access"] == "public"
    assert captured["creds"].kind == CredentialKind.OIDC
    assert captured["creds"].store_id == "vPWyMn4GI5AG4JBN"
    assert captured["creds"].token == "oidc-jwt-from-header"


def test_serverless_upload_falls_back_to_rw_token(test_env, monkeypatch):
    from vercel.blob import CredentialKind, PutResult

    from tests.conftest import login_public

    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    tour_router = _patch_upload_settings(
        monkeypatch,
        rw_token="vercel_blob_rw_vPWyMn4GI5AG4JBN_secret123",
    )
    captured = {}

    async def fake_put_blob(pathname, body, *, access, content_type=None, **_kwargs):
        from vercel.blob import get_active_session, get_blob_service

        creds = await get_blob_service(get_active_session())._get_credentials()
        captured["creds"] = creds
        captured["access"] = access
        return PutResult(
            url=f"https://vpwyMn4gi5ag4jbn.public.blob.vercel-storage.com/{pathname}",
            download_url=f"https://vpwyMn4gi5ag4jbn.public.blob.vercel-storage.com/{pathname}?download=1",
            pathname=pathname,
            content_type=content_type or "image/jpeg",
            content_disposition="inline",
            etag='"etag-2"',
        )

    monkeypatch.setattr(tour_router, "put_blob", fake_put_blob)

    pub = test_env["public"]
    token = login_public(pub, "0987654321", "provider123")["access_token"]
    res = pub.post(
        "/api/v1/uploads/images",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": ("craft.webp", b"RIFF\x00\x00\x00\x00WEBPwebp-bytes", "image/webp")},
    )
    assert res.status_code == 200, res.text
    assert captured["access"] == "public"
    assert captured["creds"].kind == CredentialKind.READ_WRITE
    assert captured["creds"].store_id == "vPWyMn4GI5AG4JBN"


def test_serverless_upload_blob_error_returns_502(test_env, monkeypatch):
    from vercel.blob import BlobError

    from tests.conftest import login_public

    tour_router = _patch_upload_settings(monkeypatch, store_id="store_vPWyMn4GI5AG4JBN")

    async def failing_put_blob(*_args, **_kwargs):
        raise BlobError("upstream error", status_code=500, code="internal")

    monkeypatch.setattr(tour_router, "put_blob", failing_put_blob)

    pub = test_env["public"]
    token = login_public(pub, "0987654321", "provider123")["access_token"]
    res = pub.post(
        "/api/v1/uploads/images",
        headers={
            "Authorization": f"Bearer {token}",
            "x-vercel-oidc-token": "oidc-jwt-from-header",
        },
        files={"file": ("craft.jpg", b"\xff\xd8\xff\xe0jpg-bytes", "image/jpeg")},
    )
    assert res.status_code == 502
    assert res.json()["code"] == "STORAGE_UPLOAD_FAILED"


def test_runtime_requirements_cover_all_non_optional_imports():
    """Ensure Vercel runtime installs every non-optional third-party module imported by api/ and src/."""
    import ast
    import re
    import sys
    from pathlib import Path

    backend_root = Path(__file__).resolve().parents[1]
    req_lines = (backend_root / "requirements.txt").read_text(encoding="utf-8").splitlines()
    declared: set[str] = set()
    for line in req_lines:
        stripped = line.split("#", 1)[0].strip()
        if not stripped:
            continue
        name = re.split(r"[<>=!~;\[]", stripped, maxsplit=1)[0].strip().lower()
        declared.add(name.replace("_", "-"))

    import_to_dist = {
        "jwt": "pyjwt",
        "pydantic_settings": "pydantic-settings",
        "pydantic_core": "pydantic",
        "vercel": "vercel",
    }
    optional_imports = {"opentelemetry"}
    stdlib = set(sys.stdlib_module_names)

    missing: set[str] = set()
    py_files = list((backend_root / "api").rglob("*.py")) + list(
        (backend_root / "src").rglob("*.py")
    )
    for py_file in py_files:
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            mod = None
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    if top not in stdlib and top != "src" and top not in optional_imports:
                        dist = import_to_dist.get(top, top.lower().replace("_", "-"))
                        if dist not in declared:
                            missing.add(f"{top} (dist '{dist}', imported in {py_file.relative_to(backend_root)})")
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                top = node.module.split(".")[0]
                if top not in stdlib and top != "src" and top not in optional_imports:
                    dist = import_to_dist.get(top, top.lower().replace("_", "-"))
                    if dist not in declared:
                        missing.add(f"{top} (dist '{dist}', imported in {py_file.relative_to(backend_root)})")

    assert "vercel" in declared
    assert not missing, "Missing from backend/requirements.txt: " + ", ".join(sorted(missing))


def test_strict_env_normalizes_trailing_slash_in_cors_origins_but_rejects_paths():
    cfg = Settings(
        _env_file=None,
        APP_ENV="staging",
        SERVERLESS=True,
        JOBS_SECRET="j" * 32,
        PUBLIC_WEB_URL="https://app.disansong.vn/",
        ADMIN_WEB_URL="https://admin.disansong.vn/",
        **STRONG,
    )
    assert cfg.PUBLIC_WEB_URL == "https://app.disansong.vn"
    assert cfg.ADMIN_WEB_URL == "https://admin.disansong.vn"

    with pytest.raises(ValueError, match="Unsafe CORS origins"):
        Settings(
            _env_file=None,
            APP_ENV="staging",
            SERVERLESS=True,
            JOBS_SECRET="j" * 32,
            PUBLIC_WEB_URL="https://app.disansong.vn/subpath",
            **STRONG,
        )
