"""HTTP CDN cache headers + Stage 2 shared CacheStore (Upstash REST / Redis / Memory fallback)."""

from __future__ import annotations

import copy
import json
import logging
import threading
import time
from typing import Any, Callable

import httpx
from fastapi import Response

from .config import get_settings
from .telemetry import mark_cache_status, trace_span

logger = logging.getLogger("disansong.cache")

PUBLIC_CATALOG_NS = "public_catalog"
PUBLIC_SLOTS_NS = "public_slots"
SYSTEM_CONFIG_NS = "system_config"
ADMIN_ANALYTICS_NS = "admin_analytics"


class _InFlight:
    """Singleflight rendezvous object for coalescing concurrent cache misses."""

    __slots__ = ("event", "value", "error")

    def __init__(self) -> None:
        self.event = threading.Event()
        self.value: Any = None
        self.error: BaseException | None = None


def apply_public_cache_headers(
    response: Response,
    *,
    fresh: bool = False,
    s_maxage: int = 30,
    swr: int = 300,
) -> None:
    """Apply Vercel Edge CDN cache headers on public read endpoints, or bypass when fresh=True."""
    if fresh:
        response.headers["Cache-Control"] = "no-store"
        return
    response.headers["Cache-Control"] = (
        f"public, max-age=0, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )
    response.headers["CDN-Cache-Control"] = (
        f"public, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )
    response.headers["Vercel-CDN-Cache-Control"] = (
        f"public, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )


class _MemoryBackend:
    """Thread-safe bounded in-memory TTL store used when Redis/Upstash is not configured."""

    MAX_ENTRIES = 512

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._data: dict[str, tuple[float, str]] = {}
        self._counters: dict[str, tuple[float | None, int]] = {}

    @property
    def name(self) -> str:
        return "memory"

    def get(self, key: str) -> str | None:
        now = time.monotonic()
        with self._lock:
            entry = self._data.get(key)
            if entry is None:
                return None
            exp, val = entry
            if exp <= now:
                self._data.pop(key, None)
                return None
            return val

    def setex(self, key: str, ttl: int, value: str) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._data) >= self.MAX_ENTRIES and key not in self._data:
                expired = [k for k, (e, _) in self._data.items() if e <= now]
                for k in expired:
                    self._data.pop(k, None)
                if len(self._data) >= self.MAX_ENTRIES:
                    oldest = next(iter(self._data))
                    self._data.pop(oldest, None)
            self._data[key] = (now + max(1, ttl), value)

    def delete(self, key: str) -> None:
        with self._lock:
            self._data.pop(key, None)
            self._counters.pop(key, None)

    def get_int(self, key: str) -> int:
        now = time.monotonic()
        with self._lock:
            entry = self._counters.get(key)
            if entry is None:
                return 0
            exp, val = entry
            if exp is not None and exp <= now:
                self._counters.pop(key, None)
                return 0
            return val

    def incr(self, key: str, ttl: int | None = None) -> int:
        now = time.monotonic()
        with self._lock:
            entry = self._counters.get(key)
            if entry is None or (entry[0] is not None and entry[0] <= now):
                exp = (now + ttl) if ttl is not None else None
                self._counters[key] = (exp, 1)
                return 1
            exp, val = entry
            nxt = val + 1
            self._counters[key] = (exp, nxt)
            return nxt

    def clear(self) -> None:
        with self._lock:
            self._data.clear()
            self._counters.clear()


class _UpstashRestBackend:
    """Serverless-friendly Upstash Redis REST backend using httpx (zero persistent TCP sockets)."""

    def __init__(self, base_url: str, token: str) -> None:
        self._url = base_url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}"}
        self._client = httpx.Client(timeout=httpx.Timeout(1.5, connect=1.0))

    @property
    def name(self) -> str:
        return "upstash"

    def _cmd(self, *args: Any) -> Any:
        resp = self._client.post(self._url, headers=self._headers, json=list(args))
        resp.raise_for_status()
        body = resp.json()
        return body.get("result")

    def _pipeline(self, commands: list[list[Any]]) -> list[Any]:
        resp = self._client.post(f"{self._url}/pipeline", headers=self._headers, json=commands)
        resp.raise_for_status()
        body = resp.json()
        if not isinstance(body, list):
            raise ValueError("Unexpected Upstash pipeline response")
        return [item.get("result") if isinstance(item, dict) else item for item in body]

    def get(self, key: str) -> str | None:
        res = self._cmd("GET", key)
        return str(res) if res is not None else None

    def setex(self, key: str, ttl: int, value: str) -> None:
        self._cmd("SETEX", key, max(1, int(ttl)), value)

    def delete(self, key: str) -> None:
        self._cmd("DEL", key)

    def get_int(self, key: str) -> int:
        res = self._cmd("GET", key)
        try:
            return int(res) if res is not None else 0
        except (TypeError, ValueError):
            return 0

    def incr(self, key: str, ttl: int | None = None) -> int:
        if ttl is not None:
            safe_ttl = max(1, int(ttl))
            try:
                results = self._pipeline([["INCR", key], ["EXPIRE", key, safe_ttl, "NX"]])
                return int(results[0] or 1)
            except Exception:
                # Fallback for mocks/proxies without /pipeline support
                val = int(self._cmd("INCR", key) or 1)
                if val == 1:
                    self._cmd("EXPIRE", key, safe_ttl)
                return val
        return int(self._cmd("INCR", key) or 1)

    def clear(self) -> None:
        # Never FLUSHDB a shared remote Redis instance from app code.
        pass


class _RedisClientBackend:
    """Standard Redis TCP/TLS backend (Docker Redis / Redis Cloud) when `redis` package is installed."""

    def __init__(self, redis_url: str) -> None:
        import redis  # type: ignore[import-not-found]

        self._client = redis.Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=1.5,
            health_check_interval=30,
        )

    @property
    def name(self) -> str:
        return "redis"

    def get(self, key: str) -> str | None:
        res = self._client.get(key)
        return str(res) if res is not None else None

    def setex(self, key: str, ttl: int, value: str) -> None:
        self._client.setex(key, max(1, int(ttl)), value)

    def delete(self, key: str) -> None:
        self._client.delete(key)

    def get_int(self, key: str) -> int:
        res = self._client.get(key)
        try:
            return int(res) if res is not None else 0
        except (TypeError, ValueError):
            return 0

    def incr(self, key: str, ttl: int | None = None) -> int:
        val = int(self._client.incr(key))
        if ttl is not None and val == 1:
            self._client.expire(key, max(1, int(ttl)))
        return val

    def clear(self) -> None:
        pass


class CacheStore:
    """Fail-open application cache with atomic namespace version invalidation."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._memory = _MemoryBackend()
        self._remote: _UpstashRestBackend | _RedisClientBackend | None = None
        self._initialized = False
        self._flights_lock = threading.Lock()
        self._flights: dict[tuple[str, int, str], _InFlight] = {}

    def _ensure_backend(self) -> _UpstashRestBackend | _RedisClientBackend | _MemoryBackend:
        if not self._initialized:
            with self._lock:
                if not self._initialized:
                    self._init_remote_locked()
                    self._initialized = True
        return self._remote if self._remote is not None else self._memory

    def _init_remote_locked(self) -> None:
        settings = get_settings()
        upstash_url = (settings.UPSTASH_REDIS_REST_URL or "").strip()
        upstash_tok = (settings.UPSTASH_REDIS_REST_TOKEN or "").strip()
        redis_url = (settings.REDIS_URL or "").strip()

        if upstash_url and upstash_tok:
            try:
                self._remote = _UpstashRestBackend(upstash_url, upstash_tok)
                logger.info("CacheStore initialized with Upstash Redis REST backend")
                return
            except Exception as exc:
                logger.warning("Upstash Redis init failed; falling back to memory cache: %s", exc)

        if redis_url:
            try:
                self._remote = _RedisClientBackend(redis_url)
                logger.info("CacheStore initialized with Redis TCP backend")
                return
            except Exception as exc:
                logger.warning("Redis init failed; falling back to memory cache: %s", exc)

        self._remote = None

    @property
    def backend_name(self) -> str:
        return self._ensure_backend().name

    @property
    def is_distributed(self) -> bool:
        return self.backend_name in ("redis", "upstash")

    def reconfigure(self) -> None:
        """Reset backend selection (used in tests or after env change)."""
        with self._lock:
            self._remote = None
            self._initialized = False
            self._memory.clear()

    def clear_local(self) -> None:
        self._memory.clear()

    def _ns_key(self, namespace: str) -> str:
        return f"dss:v1:ns:{namespace}"

    def _get_ns_version(self, namespace: str) -> int:
        backend = self._ensure_backend()
        try:
            return backend.get_int(self._ns_key(namespace))
        except Exception as exc:
            logger.debug("cache ns_version fallback (%s): %s", namespace, exc)
            return self._memory.get_int(self._ns_key(namespace))

    def invalidate_namespace(self, namespace: str) -> int:
        """Atomically bump namespace version so all keys in that namespace miss immediately."""
        local_ver = self._memory.incr(self._ns_key(namespace))
        backend = self._ensure_backend()
        if backend is self._memory:
            return local_ver
        try:
            return backend.incr(self._ns_key(namespace))
        except Exception as exc:
            logger.warning("cache invalidate_namespace(%s) remote error: %s", namespace, exc)
            return local_ver

    def _get_json_with_version(self, namespace: str, subkey: str) -> tuple[Any | None, int]:
        ver = self._get_ns_version(namespace)
        full_key = f"dss:v1:{namespace}:v{ver}:{subkey}"
        backend = self._ensure_backend()
        try:
            raw = backend.get(full_key)
        except Exception as exc:
            logger.debug("cache get_json error (%s): %s", full_key, exc)
            raw = self._memory.get(full_key)
        if raw is None:
            return None, ver
        try:
            return json.loads(raw), ver
        except Exception:
            return None, ver

    def get_json(self, namespace: str, subkey: str) -> Any | None:
        if not get_settings().CACHE_ENABLED:
            return None
        val, _ = self._get_json_with_version(namespace, subkey)
        return val

    def set_json(
        self,
        namespace: str,
        subkey: str,
        value: Any,
        ttl: int,
        *,
        _ns_version: int | None = None,
    ) -> None:
        if not get_settings().CACHE_ENABLED or ttl <= 0:
            return
        ver = self._get_ns_version(namespace) if _ns_version is None else _ns_version
        full_key = f"dss:v1:{namespace}:v{ver}:{subkey}"
        try:
            encoded = json.dumps(value, separators=(",", ":"), ensure_ascii=False, default=str)
        except Exception as exc:
            logger.debug("cache serialize skipped (%s): %s", full_key, exc)
            return
        backend = self._ensure_backend()
        try:
            backend.setex(full_key, ttl, encoded)
        except Exception as exc:
            logger.debug("cache set_json error (%s): %s", full_key, exc)
            self._memory.setex(full_key, ttl, encoded)

    def get_or_load(
        self,
        namespace: str,
        subkey: str,
        ttl: int,
        loader: Callable[[], Any],
        *,
        bypass: bool = False,
        track_metrics: bool = True,
    ) -> Any:
        if bypass or not get_settings().CACHE_ENABLED:
            if track_metrics:
                mark_cache_status("BYPASS")
            with trace_span(f"load_{namespace}"):
                return loader()

        with trace_span("cache_lookup", desc=f"{namespace}:{self.backend_name}"):
            hit, ver = self._get_json_with_version(namespace, subkey)
        if hit is not None:
            if track_metrics:
                mark_cache_status("HIT")
            return hit

        flight_key = (namespace, ver, subkey)
        with self._flights_lock:
            existing = self._flights.get(flight_key)
            if existing is None:
                flight = _InFlight()
                self._flights[flight_key] = flight
                is_leader = True
            else:
                flight = existing
                is_leader = False

        if not is_leader:
            flight.event.wait()
            if flight.error is not None:
                raise flight.error
            if track_metrics:
                mark_cache_status("HIT")
            return copy.deepcopy(flight.value)

        if track_metrics:
            mark_cache_status("MISS")
        try:
            with trace_span(f"load_{namespace}"):
                data = loader()
            self.set_json(namespace, subkey, data, ttl, _ns_version=ver)
            flight.value = data
            return data
        except BaseException as exc:
            flight.error = exc
            raise
        finally:
            with self._flights_lock:
                if self._flights.get(flight_key) is flight:
                    self._flights.pop(flight_key, None)
            flight.event.set()

    # Low-level counter primitives for distributed rate limiting
    def rate_get(self, key: str) -> int:
        backend = self._ensure_backend()
        if backend is self._memory:
            return 0
        return backend.get_int(f"dss:v1:rl:{key}")

    def rate_incr(self, key: str, window_seconds: int) -> int:
        backend = self._ensure_backend()
        if backend is self._memory:
            return 0
        return backend.incr(f"dss:v1:rl:{key}", ttl=window_seconds)

    def rate_delete(self, key: str) -> None:
        backend = self._ensure_backend()
        if backend is self._memory:
            return
        backend.delete(f"dss:v1:rl:{key}")


cache_store = CacheStore()


def invalidate_public_catalog_cache() -> None:
    cache_store.invalidate_namespace(PUBLIC_CATALOG_NS)


def invalidate_public_slots_cache() -> None:
    cache_store.invalidate_namespace(PUBLIC_SLOTS_NS)


def invalidate_system_config_cache() -> None:
    cache_store.invalidate_namespace(SYSTEM_CONFIG_NS)


def invalidate_admin_analytics_cache() -> None:
    cache_store.invalidate_namespace(ADMIN_ANALYTICS_NS)


def reset_cache() -> None:
    cache_store.clear_local()
