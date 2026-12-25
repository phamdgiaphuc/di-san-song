"""Lightweight request timing, SQL query counting, Server-Timing headers & optional OTel spans."""

from __future__ import annotations

import logging
import re
import time
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any, Iterator
from weakref import WeakSet

from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.engine import Engine

from .config import get_settings

logger = logging.getLogger("disansong.perf")

try:
    from opentelemetry import trace as _otel_trace  # type: ignore[import-not-found]
except Exception:  # pragma: no cover - optional dependency
    _otel_trace = None


@dataclass
class RequestMetrics:
    started_at: float = field(default_factory=time.perf_counter)
    db_queries: int = 0
    db_ms: float = 0.0
    spans: list[tuple[str, float, str | None]] = field(default_factory=list)
    cache_status: str | None = None
    db_route: str | None = None


_CURRENT_METRICS: ContextVar[RequestMetrics | None] = ContextVar(
    "disansong_request_metrics", default=None
)
_CORRELATION_ID: ContextVar[str | None] = ContextVar(
    "disansong_correlation_id", default=None
)
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


def get_correlation_id() -> str | None:
    return _CORRELATION_ID.get()


def get_request_metrics() -> RequestMetrics | None:
    return _CURRENT_METRICS.get()


def mark_cache_status(status: str) -> None:
    metrics = _CURRENT_METRICS.get()
    if metrics is not None:
        metrics.cache_status = status


def mark_db_route(route: str) -> None:
    metrics = _CURRENT_METRICS.get()
    if metrics is not None:
        metrics.db_route = route


@contextmanager
def trace_span(name: str, desc: str | None = None, **attributes: Any) -> Iterator[None]:
    """Record a named timing span into Server-Timing and OpenTelemetry (when available)."""
    t0 = time.perf_counter()
    otel_cm = None
    if _otel_trace is not None:
        try:
            tracer = _otel_trace.get_tracer("disansong.backend")
            otel_cm = tracer.start_as_current_span(name)
            span = otel_cm.__enter__()
            if span is not None and attributes:
                for k, v in attributes.items():
                    if v is not None:
                        span.set_attribute(f"disansong.{k}", str(v) if not isinstance(v, (bool, int, float, str)) else v)
        except Exception:
            otel_cm = None
    try:
        yield
    finally:
        dur_ms = (time.perf_counter() - t0) * 1000.0
        metrics = _CURRENT_METRICS.get()
        if metrics is not None:
            metrics.spans.append((name, dur_ms, desc))
        if otel_cm is not None:
            try:
                otel_cm.__exit__(None, None, None)
            except Exception:
                pass


_INSTRUMENTED_ENGINES: WeakSet[Engine] = WeakSet()


def instrument_sqlalchemy_engine(eng: Engine, role_label: str = "oltp") -> None:
    """Attach idempotent per-query timing & counter listeners to a SQLAlchemy Engine."""
    if eng in _INSTRUMENTED_ENGINES:
        return
    _INSTRUMENTED_ENGINES.add(eng)

    @event.listens_for(eng, "before_cursor_execute")
    def _before_cursor_execute(conn, _cursor, _statement, _parameters, _context, _executemany):
        if _CURRENT_METRICS.get() is not None:
            conn.info.setdefault("_q_t0", []).append(time.perf_counter())

    @event.listens_for(eng, "after_cursor_execute")
    def _after_cursor_execute(conn, _cursor, _statement, _parameters, _context, _executemany):
        stack = conn.info.get("_q_t0")
        if not stack:
            return
        t0 = stack.pop()
        metrics = _CURRENT_METRICS.get()
        if metrics is not None:
            metrics.db_queries += 1
            metrics.db_ms += (time.perf_counter() - t0) * 1000.0

    @event.listens_for(eng, "handle_error")
    def _handle_error(exception_context):
        conn = getattr(exception_context, "connection", None)
        if conn is not None:
            stack = conn.info.get("_q_t0")
            if stack:
                stack.pop()


def _sanitize_token(raw: str) -> str:
    return "".join(ch if (ch.isalnum() or ch in ("_", "-")) else "_" for ch in raw)[:48] or "span"


def _build_server_timing_header(metrics: RequestMetrics, total_ms: float) -> str:
    parts = [f"total;dur={total_ms:.1f}"]
    if metrics.db_queries > 0:
        parts.append(f'db;dur={metrics.db_ms:.1f};desc="{metrics.db_queries} queries"')
    for name, dur_ms, desc in metrics.spans[:8]:
        tok = _sanitize_token(name)
        if desc:
            safe_desc = desc.replace('"', "'")[:64]
            parts.append(f'{tok};dur={dur_ms:.1f};desc="{safe_desc}"')
        else:
            parts.append(f"{tok};dur={dur_ms:.1f}")
    return ", ".join(parts)


class ServerTimingMiddleware:
    """Pure ASGI middleware emitting Server-Timing & X-DB-Queries headers without buffering streams."""

    def __init__(self, app: Any, service_name: str = "api") -> None:
        self.app = app
        self.service_name = service_name

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        incoming_req_id = ""
        for k, v in scope.get("headers") or []:
            if k.lower() == b"x-request-id":
                try:
                    incoming_req_id = v.decode("latin-1").strip()
                except Exception:
                    incoming_req_id = ""
                break
        corr_id = (
            incoming_req_id
            if _REQUEST_ID_RE.match(incoming_req_id)
            else uuid.uuid4().hex
        )

        metrics = RequestMetrics()
        token = _CURRENT_METRICS.set(metrics)
        corr_token = _CORRELATION_ID.set(corr_id)
        status_code = 0

        async def send_wrapper(message: dict[str, Any]) -> None:
            nonlocal status_code
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 0))
                settings = get_settings()
                headers = list(message.get("headers") or [])
                if not any(k.lower() == b"x-request-id" for k, _ in headers):
                    headers.append((b"x-request-id", corr_id.encode("latin-1")))
                if settings.TIMING_HEADERS_ENABLED and settings.APP_ENV in ("dev", "test"):
                    total_ms = (time.perf_counter() - metrics.started_at) * 1000.0
                    headers.append(
                        (
                            b"server-timing",
                            _build_server_timing_header(metrics, total_ms).encode("latin-1"),
                        )
                    )
                    headers.append((b"x-db-queries", str(metrics.db_queries).encode("latin-1")))
                    headers.append((b"x-db-time-ms", f"{metrics.db_ms:.1f}".encode("latin-1")))
                    if metrics.cache_status:
                        headers.append((b"x-cache", metrics.cache_status.encode("latin-1")))
                    if metrics.db_route:
                        headers.append((b"x-db-route", metrics.db_route.encode("latin-1")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            total_ms = (time.perf_counter() - metrics.started_at) * 1000.0
            _CURRENT_METRICS.reset(token)
            _CORRELATION_ID.reset(corr_token)
            settings = get_settings()
            if (
                total_ms >= settings.SLOW_REQUEST_THRESHOLD_MS
                or metrics.db_queries >= settings.SLOW_QUERY_COUNT_THRESHOLD
            ):
                logger.warning(
                    "slow_request service=%s method=%s path=%s status=%d total_ms=%.1f db_ms=%.1f db_queries=%d cache=%s db_route=%s corr_id=%s",
                    self.service_name,
                    scope.get("method", "?"),
                    scope.get("path", "?"),
                    status_code,
                    total_ms,
                    metrics.db_ms,
                    metrics.db_queries,
                    metrics.cache_status or "-",
                    metrics.db_route or "-",
                    corr_id,
                )


def register_timing_middleware(app: FastAPI, service_name: str = "api") -> None:
    app.add_middleware(ServerTimingMiddleware, service_name=service_name)
