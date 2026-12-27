import logging
import threading
import time
from collections import deque

import anyio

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

    @staticmethod
    def _sliding_window_coords(key: str, window_seconds: int) -> tuple[str, str, float, int]:
        win = max(1, int(window_seconds))
        now = time.time()
        curr_bucket = int(now // win)
        prev_bucket = curr_bucket - 1
        elapsed = now - (curr_bucket * win)
        prev_weight = max(0.0, min(1.0, (win - elapsed) / win))
        return f"{key}:{curr_bucket}", f"{key}:{prev_bucket}", prev_weight, win * 2

    def _check_memory(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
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

    def _record_memory(self, key: str, *, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if key not in self._buckets:
                self._evict_if_full_locked(now)
            dq = self._buckets.setdefault(key, deque())
            self._prune(dq, cutoff)
            dq.append(now)
            self._bucket_expiry[key] = now + max(1, window_seconds)

    def _hit_memory(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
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

    def check(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            try:
                curr_k, prev_k, prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                if hasattr(cache_store, "rate_get_pair"):
                    curr_cnt, prev_cnt = cache_store.rate_get_pair(curr_k, prev_k)
                    effective = curr_cnt + (prev_cnt * prev_weight)
                else:
                    effective = float(cache_store.rate_get(curr_k))
                if effective >= limit:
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

        self._check_memory(key, limit=limit, window_seconds=window_seconds, message=message)

    async def acheck(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            if not hasattr(cache_store, "arate_get_pair"):
                await anyio.to_thread.run_sync(
                    lambda: self.check(
                        key, limit=limit, window_seconds=window_seconds, message=message
                    )
                )
                return
            try:
                curr_k, prev_k, prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                curr_cnt, prev_cnt = await cache_store.arate_get_pair(curr_k, prev_k)
                effective = curr_cnt + (prev_cnt * prev_weight)
                if effective >= limit:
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
                logger.warning("distributed rate_limit.acheck fallback: %s", exc)
                if get_settings().rate_limit_fail_closed:
                    raise AppError(
                        503,
                        "SERVICE_UNAVAILABLE",
                        "Hệ thống kiểm soát truy cập tạm thời gián đoạn. Vui lòng thử lại sau.",
                    ) from exc

        self._check_memory(key, limit=limit, window_seconds=window_seconds, message=message)

    def record(self, key: str, *, window_seconds: int) -> None:
        if cache_store.is_distributed:
            try:
                curr_k, _prev_k, _prev_weight, ttl = self._sliding_window_coords(key, window_seconds)
                if hasattr(cache_store, "rate_record"):
                    cache_store.rate_record(curr_k, ttl)
                else:
                    cache_store.rate_incr(curr_k, ttl)
                return
            except Exception as exc:
                logger.warning("distributed rate_limit.record fallback: %s", exc)

        self._record_memory(key, window_seconds=window_seconds)

    async def arecord(self, key: str, *, window_seconds: int) -> None:
        if cache_store.is_distributed:
            if not hasattr(cache_store, "arate_record"):
                await anyio.to_thread.run_sync(
                    lambda: self.record(key, window_seconds=window_seconds)
                )
                return
            try:
                curr_k, _prev_k, _prev_weight, ttl = self._sliding_window_coords(key, window_seconds)
                await cache_store.arate_record(curr_k, ttl)
                return
            except Exception as exc:
                logger.warning("distributed rate_limit.arecord fallback: %s", exc)

        self._record_memory(key, window_seconds=window_seconds)

    def hit(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            try:
                curr_k, prev_k, prev_weight, ttl = self._sliding_window_coords(key, window_seconds)
                if hasattr(cache_store, "rate_sliding_hit"):
                    curr_cnt, prev_cnt = cache_store.rate_sliding_hit(curr_k, prev_k, ttl)
                    effective = curr_cnt + (prev_cnt * prev_weight)
                else:
                    effective = float(cache_store.rate_incr(curr_k, ttl))
                if effective > limit:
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

        self._hit_memory(key, limit=limit, window_seconds=window_seconds, message=message)

    async def ahit(self, key: str, *, limit: int, window_seconds: int, message: str) -> None:
        if cache_store.is_distributed:
            if not hasattr(cache_store, "arate_sliding_hit"):
                await anyio.to_thread.run_sync(
                    lambda: self.hit(
                        key, limit=limit, window_seconds=window_seconds, message=message
                    )
                )
                return
            try:
                curr_k, prev_k, prev_weight, ttl = self._sliding_window_coords(key, window_seconds)
                curr_cnt, prev_cnt = await cache_store.arate_sliding_hit(curr_k, prev_k, ttl)
                effective = curr_cnt + (prev_cnt * prev_weight)
                if effective > limit:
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
                logger.warning("distributed rate_limit.ahit fallback: %s", exc)
                if get_settings().rate_limit_fail_closed:
                    raise AppError(
                        503,
                        "SERVICE_UNAVAILABLE",
                        "Hệ thống kiểm soát truy cập tạm thời gián đoạn. Vui lòng thử lại sau.",
                    ) from exc

        self._hit_memory(key, limit=limit, window_seconds=window_seconds, message=message)

    def release(self, key: str, *, window_seconds: int = 300) -> None:
        """Refund one pre-reserved hit slot (e.g. after a login attempt succeeds)."""
        if cache_store.is_distributed:
            try:
                curr_k, _prev_k, _prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                if hasattr(cache_store, "rate_release"):
                    cache_store.rate_release(curr_k)
            except Exception as exc:
                logger.warning("distributed rate_limit.release fallback: %s", exc)
        with self._lock:
            dq = self._buckets.get(key)
            if dq:
                dq.pop()
                if not dq:
                    self._buckets.pop(key, None)
                    self._bucket_expiry.pop(key, None)

    async def arelease(self, key: str, *, window_seconds: int = 300) -> None:
        if cache_store.is_distributed:
            if not hasattr(cache_store, "arate_release"):
                await anyio.to_thread.run_sync(
                    lambda: self.release(key, window_seconds=window_seconds)
                )
                return
            try:
                curr_k, _prev_k, _prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                await cache_store.arate_release(curr_k)
            except Exception as exc:
                logger.warning("distributed rate_limit.arelease fallback: %s", exc)
        with self._lock:
            dq = self._buckets.get(key)
            if dq:
                dq.pop()
                if not dq:
                    self._buckets.pop(key, None)
                    self._bucket_expiry.pop(key, None)

    def clear(self, key: str, *, window_seconds: int = 300) -> None:
        if cache_store.is_distributed:
            try:
                curr_k, prev_k, _prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                if hasattr(cache_store, "rate_delete_keys"):
                    cache_store.rate_delete_keys([curr_k, prev_k])
                else:
                    cache_store.rate_delete(curr_k)
                    cache_store.rate_delete(prev_k)
            except Exception as exc:
                logger.warning("distributed rate_limit.clear fallback: %s", exc)
        with self._lock:
            self._buckets.pop(key, None)
            self._bucket_expiry.pop(key, None)

    async def aclear(self, key: str, *, window_seconds: int = 300) -> None:
        if cache_store.is_distributed:
            if not hasattr(cache_store, "arate_delete_keys"):
                await anyio.to_thread.run_sync(
                    lambda: self.clear(key, window_seconds=window_seconds)
                )
                return
            try:
                curr_k, prev_k, _prev_weight, _ttl = self._sliding_window_coords(key, window_seconds)
                await cache_store.arate_delete_keys([curr_k, prev_k])
            except Exception as exc:
                logger.warning("distributed rate_limit.aclear fallback: %s", exc)
        with self._lock:
            self._buckets.pop(key, None)
            self._bucket_expiry.pop(key, None)


rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    rate_limiter.reset()
