import logging
import threading
import time
from collections import deque

from src.common.cache import cache_store
from src.common.errors import AppError

logger = logging.getLogger("disansong.rate_limit")


class SlidingWindowRateLimiter:
    """Rate limiter for auth endpoints: distributed via Redis/Upstash when configured, in-memory fallback otherwise."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    @staticmethod
    def _prune(dq: deque[float], cutoff: float) -> None:
        while dq and dq[0] <= cutoff:
            dq.popleft()

    @staticmethod
    def _window_key(key: str, window_seconds: int) -> str:
        bucket_id = int(time.time() // max(1, window_seconds))
        return f"{key}:{bucket_id}"

    def check(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            try:
                cnt = cache_store.rate_get(self._window_key(key, window_seconds))
                if cnt >= limit:
                    raise AppError(429, "RATE_LIMITED", message)
                return
            except AppError:
                raise
            except Exception as exc:
                logger.debug("distributed rate_limit.check fallback: %s", exc)

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets.get(key)
            if dq is not None:
                self._prune(dq, cutoff)
                if len(dq) >= limit:
                    raise AppError(429, "RATE_LIMITED", message)

    def record(self, key: str, *, window_seconds: int) -> None:
        if cache_store.is_distributed:
            try:
                cache_store.rate_incr(self._window_key(key, window_seconds), window_seconds)
                return
            except Exception as exc:
                logger.debug("distributed rate_limit.record fallback: %s", exc)

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets.setdefault(key, deque())
            self._prune(dq, cutoff)
            dq.append(now)

    def hit(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            try:
                cnt = cache_store.rate_incr(self._window_key(key, window_seconds), window_seconds)
                if cnt > limit:
                    raise AppError(429, "RATE_LIMITED", message)
                return
            except AppError:
                raise
            except Exception as exc:
                logger.debug("distributed rate_limit.hit fallback: %s", exc)

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets.setdefault(key, deque())
            self._prune(dq, cutoff)
            if len(dq) >= limit:
                raise AppError(429, "RATE_LIMITED", message)
            dq.append(now)

    def clear(self, key: str) -> None:
        if cache_store.is_distributed:
            try:
                # Best-effort clear current login window key (300s default)
                cache_store.rate_delete(self._window_key(key, 300))
            except Exception as exc:
                logger.debug("distributed rate_limit.clear fallback: %s", exc)
        with self._lock:
            self._buckets.pop(key, None)


rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    rate_limiter.reset()
