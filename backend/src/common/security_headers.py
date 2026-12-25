"""Pure-ASGI HTTP security headers middleware (streaming-safe for SSE responses)."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI

from .config import STRICT_ENVS, get_settings

_DOCS_PATHS = frozenset({"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"})
_PRIVATE_EXACT_PATHS = frozenset(
    {
        "/api/v1/auth/me",
        "/api/v1/bookings/me",
        "/api/v1/provider/me",
        "/api/v1/provider/bookings",
        "/api/v1/passport/me",
    }
)


def _is_private_path(path: str) -> bool:
    return path.startswith("/api/v1/admin/") or path in _PRIVATE_EXACT_PATHS


class SecurityHeadersMiddleware:
    """Apply baseline security headers without buffering request or response streams."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        path = str(scope.get("path") or "")

        async def send_wrapper(message: dict[str, Any]) -> None:
            if message.get("type") == "http.response.start":
                settings = get_settings()
                is_strict = settings.APP_ENV in STRICT_ENVS
                headers = list(message.get("headers") or [])
                existing = {k.lower() for k, _ in headers}

                def _add(name: bytes, value: bytes) -> None:
                    if name not in existing:
                        headers.append((name, value))
                        existing.add(name)

                _add(b"x-content-type-options", b"nosniff")
                _add(b"x-frame-options", b"DENY")
                _add(b"referrer-policy", b"strict-origin-when-cross-origin")
                _add(b"permissions-policy", b"camera=(), microphone=(), geolocation=()")

                if is_strict or path not in _DOCS_PATHS:
                    _add(
                        b"content-security-policy",
                        b"default-src 'none'; frame-ancestors 'none'",
                    )
                if is_strict:
                    _add(
                        b"strict-transport-security",
                        b"max-age=31536000; includeSubDomains",
                    )
                if _is_private_path(path):
                    _add(b"cache-control", b"no-store")

                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_wrapper)


def register_security_headers_middleware(app: FastAPI) -> None:
    app.add_middleware(SecurityHeadersMiddleware)
