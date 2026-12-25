import logging
import threading
import time
from collections import deque

from src.common.cache import cache_store
from src.common.config import get_settings
from src.common.errors import AppError

logger = logging.getLogger("disansong.rate_limit")
security_logger = logging.getLogger("disansong.security")


class SlidingWindowRateLimiter:
    """Rate limiter for auth endpoints: distributed via Redis/Upstash when configured, in-memory fallback otherwise."""

    MAX_BUCKETS = 4096

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}
        self._bucket_expiry: dict[str, float] = {}

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._bucket_expiry.clear()

    def _evict_if_full_locked(self, now: float) -> None:
        if len(self._buckets) < self.MAX_BUCKETS:
            return
        expired = [k for k, exp in self._bucket_expiry.items() if exp <= now]
        for k in expired:
            self._buckets.pop(k, None)
            self._bucket_expiry.pop(k, None)
        while len(self._buckets) >= self.MAX_BUCKETS:
            oldest = next(iter(self._buckets))
            self._buckets.pop(oldest, None)
            self._bucket_expiry.pop(oldest, None)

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
                    security_logger.warning(
                        "security_event action=RATE_LIMITED key=%s limit=%d window=%d",
                        key,
                        limit,
                        window_seconds,
                    )
                    raise AppError(429, "RATE_LIMITED", message)
                return
            except AppError:
                raise
            except Exception as exc:
                logger.warning("distributed rate_limit.check fallback: %s", exc)
                if get_settings().rate_limit_fail_closed:
                    raise AppError(
                        503,
                        "SERVICE_UNAVAILABLE",
                        "Hệ thống kiểm soát truy cập tạm thời gián đoạn. Vui lòng thử lại sau.",
                    ) from exc

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets.get(key)
            if dq is not None:
                self._prune(dq, cutoff)
                if not dq:
                    self._buckets.pop(key, None)
                    self._bucket_expiry.pop(key, None)
                elif len(dq) >= limit:
                    security_logger.warning(
                        "security_event action=RATE_LIMITED key=%s limit=%d window=%d",
                        key,
                        limit,
                        window_seconds,
                    )
                    raise AppError(429, "RATE_LIMITED", message)

    def record(self, key: str, *, window_seconds: int) -> None:
        if cache_store.is_distributed:
            try:
                cache_store.rate_incr(self._window_key(key, window_seconds), window_seconds)
                return
            except Exception as exc:
                logger.warning("distributed rate_limit.record fallback: %s", exc)

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if key not in self._buckets:
                self._evict_if_full_locked(now)
            dq = self._buckets.setdefault(key, deque())
            self._prune(dq, cutoff)
            dq.append(now)
            self._bucket_expiry[key] = now + max(1, window_seconds)

    def hit(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            try:
                cnt = cache_store.rate_incr(self._window_key(key, window_seconds), window_seconds)
                if cnt > limit:
                    security_logger.warning(
                        "security_event action=RATE_LIMITED key=%s limit=%d window=%d",
                        key,
                        limit,
                        window_seconds,
                    )
                    raise AppError(429, "RATE_LIMITED", message)
                return
            except AppError:
                raise
            except Exception as exc:
                logger.warning("distributed rate_limit.hit fallback: %s", exc)
                if get_settings().rate_limit_fail_closed:
                    raise AppError(
                        503,
                        "SERVICE_UNAVAILABLE",
                        "Hệ thống kiểm soát truy cập tạm thời gián đoạn. Vui lòng thử lại sau.",
                    ) from exc

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if key not in self._buckets:
                self._evict_if_full_locked(now)
            dq = self._buckets.setdefault(key, deque())
            self._prune(dq, cutoff)
            if len(dq) >= limit:
                security_logger.warning(
                    "security_event action=RATE_LIMITED key=%s limit=%d window=%d",
                    key,
                    limit,
                    window_seconds,
                )
                raise AppError(429, "RATE_LIMITED", message)
            dq.append(now)
            self._bucket_expiry[key] = now + max(1, window_seconds)

    def clear(self, key: str, *, window_seconds: int = 300) -> None:
        if cache_store.is_distributed:
            try:
                cache_store.rate_delete(self._window_key(key, window_seconds))
            except Exception as exc:
                logger.warning("distributed rate_limit.clear fallback: %s", exc)
        with self._lock:
            self._buckets.pop(key, None)
            self._bucket_expiry.pop(key, None)


rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    rate_limiter.reset()
