"""Regression tests for cold-start lazy imports, AI status caching, and serverless schema skipping."""

from __future__ import annotations

import subprocess
import sys
from types import SimpleNamespace

from sqlalchemy import event

from src.ai import client as ai_client_mod
from src.ai import models as ai_models
from src.booking import models as booking_models
from src.common.config import get_settings
from src.tour import models as tour_models


def test_main_api_import_does_not_eagerly_import_openai():
    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys; import src.main_api; assert 'openai' not in sys.modules, 'openai was eagerly imported'",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stdout={proc.stdout!r}\nstderr={proc.stderr!r}"


def test_map_openai_error_lazy_imports_and_maps_rate_limit():
    import httpx
    import openai

    from src.ai.guard import AIUnavailable

    req = httpx.Request("POST", "https://example.com/v1/chat/completions")
    resp = httpx.Response(429, request=req)
    exc = openai.RateLimitError("rate limited", response=resp, body={})
    try:
        ai_client_mod._map_openai_error(exc)
    except AIUnavailable:
        pass
    else:
        raise AssertionError("Expected AIUnavailable to be raised for RateLimitError")


def test_ai_status_emits_public_cdn_cache_headers(test_env):
    pub = test_env["public"]
    res = pub.get("/api/v1/ai/status")
    assert res.status_code == 200
    assert "s-maxage=60" in res.headers.get("cache-control", "")
    assert "s-maxage=60" in res.headers.get("cdn-cache-control", "")
    assert "s-maxage=60" in res.headers.get("vercel-cdn-cache-control", "")


def _count_queries(eng, fn) -> int:
    count = 0

    def _before(_conn, _cursor, _statement, _parameters, _context, _executemany):
        nonlocal count
        count += 1

    event.listen(eng, "before_cursor_execute", _before)
    try:
        fn()
    finally:
        event.remove(eng, "before_cursor_execute", _before)
    return count


def test_ensure_schemas_skipped_on_serverless_strict_envs(test_env, monkeypatch):
    eng = test_env["engine"]
    for env_name in ("staging", "production"):
        stub = SimpleNamespace(SERVERLESS=True, APP_ENV=env_name)
        monkeypatch.setattr(booking_models, "get_settings", lambda _s=stub: _s)
        monkeypatch.setattr(tour_models, "get_settings", lambda _s=stub: _s)
        monkeypatch.setattr(ai_models, "get_settings", lambda _s=stub: _s)

        booking_models.reset_booking_schema_cache()
        tour_models.reset_tour_schema_cache()
        ai_models.reset_ai_schema_cache()

        assert _count_queries(eng, lambda: booking_models.ensure_booking_schema(eng)) == 0
        assert _count_queries(eng, lambda: tour_models.ensure_tour_schema(eng)) == 0
        assert _count_queries(eng, lambda: ai_models.ensure_ai_schema(eng)) == 0


def test_ensure_schemas_still_run_in_non_serverless_test_env(test_env):
    from src.common.config import STRICT_ENVS

    eng = test_env["engine"]
    settings = get_settings()
    assert settings.SERVERLESS is False
    assert settings.APP_ENV not in STRICT_ENVS

    booking_models.reset_booking_schema_cache()
    tour_models.reset_tour_schema_cache()
    ai_models.reset_ai_schema_cache()

    assert _count_queries(eng, lambda: booking_models.ensure_booking_schema(eng)) >= 1
    assert _count_queries(eng, lambda: tour_models.ensure_tour_schema(eng)) >= 1
    assert _count_queries(eng, lambda: ai_models.ensure_ai_schema(eng)) >= 1
