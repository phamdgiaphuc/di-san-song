import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import InternalError, OperationalError, TimeoutError as SATimeoutError

logger = logging.getLogger("disansong.errors")

_CONTENTION_PGCODES = frozenset({"55p03", "57014", "40p01", "25p03", "53300"})
_CONTENTION_CLASS_NAMES = frozenset(
    {
        "locknotavailable",
        "querycanceled",
        "deadlockdetected",
        "idleintransactionsessiontimeout",
        "toomanyconnections",
    }
)
_CONTENTION_MARKERS = (
    "55p03",
    "57014",
    "40p01",
    "25p03",
    "53300",
    "lock timeout",
    "lock_not_available",
    "statement timeout",
    "canceling statement due to",
    "idle-in-transaction timeout",
    "idle in transaction",
    "idleintransactionsessiontimeout",
    "too many connections",
    "remaining connection slots",
    "database is locked",
    "deadlock detected",
)


def _is_db_contention_error(exc: Exception) -> bool:
    orig = getattr(exc, "orig", None)
    pgcode = str(getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None) or "").lower()
    if pgcode in _CONTENTION_PGCODES:
        return True
    if orig is not None and type(orig).__name__.lower() in _CONTENTION_CLASS_NAMES:
        return True
    msg = str(orig or exc).lower()
    return any(marker in msg for marker in _CONTENTION_MARKERS)


def _service_busy_response(request: Request, label: str, err_name: str) -> JSONResponse:
    logger.warning(
        "%s method=%s path=%s err=%s",
        label,
        request.method,
        request.url.path,
        err_name,
    )
    return JSONResponse(
        status_code=503,
        headers={"Retry-After": "1"},
        content={
            "code": "SERVICE_BUSY",
            "message": "Hệ thống đang có lượng truy cập cao, vui lòng thử lại sau giây lát.",
            "details": {},
        },
    )


class AppError(Exception):
    """Canonical domain error serialized as {code, message, details}."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


FIELD_LABELS_VI: dict[str, str] = {
    "email": "Email",
    "phone": "Số điện thoại",
    "cccd": "Số CCCD",
    "visitor_cccd": "Số CCCD",
    "visitor_phone": "Số điện thoại",
    "visitor_name": "Họ và tên",
    "visitor_email": "Email liên hệ",
    "password": "Mật khẩu",
    "identifier": "Số điện thoại/Email",
    "name": "Tên",
    "title": "Tên tour",
    "description": "Mô tả",
    "craft": "Nhóm nghề",
    "price_per_person": "Giá tour",
    "duration_minutes": "Thời lượng",
    "max_capacity": "Sức chứa tối đa",
    "guests": "Số lượng khách",
    "date": "Ngày",
    "start_date": "Ngày bắt đầu",
    "end_date": "Ngày kết thúc",
    "start_time": "Giờ bắt đầu",
    "capacity": "Sức chứa",
    "weekdays": "Thứ trong tuần",
    "comment": "Nội dung đánh giá",
    "reply": "Nội dung phản hồi",
    "commission_rate": "Tỷ lệ chiết khấu",
    "hours_before": "Số giờ trước suất",
    "refund_percent": "Tỷ lệ hoàn tiền",
    "reason": "Lý do",
    "notes": "Ghi chú",
}


def _sanitize_validation_errors(errors: list[Any]) -> tuple[list[dict[str, Any]], str | None]:
    sanitized: list[dict[str, Any]] = []
    first_label: str | None = None
    for err in errors:
        loc = err.get("loc")
        if first_label is None and isinstance(loc, (list, tuple)):
            for part in reversed(loc):
                if isinstance(part, str) and part != "body":
                    first_label = FIELD_LABELS_VI.get(part, part)
                    break
        # Strictly allowlist safe keys so raw submitted values (`input`), `ctx`, `url`, `doc_url`
        # (passwords, CCCD, phone numbers, etc.) are never echoed back to clients or logs.
        sanitized.append(
            {
                "loc": list(loc) if isinstance(loc, (list, tuple)) else loc,
                "msg": str(err.get("msg", "")),
                "type": str(err.get("type", "")),
            }
        )
    return sanitized, first_label


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            },
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        sanitized_errors, first_label = _sanitize_validation_errors(list(exc.errors()))
        message = (
            f"Dữ liệu đầu vào không hợp lệ ({first_label})."
            if first_label
            else "Dữ liệu đầu vào không hợp lệ."
        )
        return JSONResponse(
            status_code=422,
            content={
                "code": "VALIDATION_ERROR",
                "message": message,
                "details": {"errors": sanitized_errors},
            },
        )

    @app.exception_handler(SATimeoutError)
    async def handle_db_pool_timeout(
        request: Request, exc: SATimeoutError
    ) -> JSONResponse:
        return _service_busy_response(request, "db_pool_timeout", type(exc).__name__)

    @app.exception_handler(InternalError)
    async def handle_db_internal_error(
        request: Request, exc: InternalError
    ) -> JSONResponse:
        if _is_db_contention_error(exc):
            err_name = (
                type(exc.orig).__name__
                if getattr(exc, "orig", None) is not None
                else type(exc).__name__
            )
            return _service_busy_response(request, "db_contention", err_name)
        logger.exception("Unhandled InternalError on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={
                "code": "INTERNAL_ERROR",
                "message": "Hệ thống gặp sự cố tạm thời, vui lòng thử lại sau.",
                "details": {},
            },
        )

    @app.exception_handler(OperationalError)
    async def handle_db_operational_error(
        request: Request, exc: OperationalError
    ) -> JSONResponse:
        if _is_db_contention_error(exc):
            err_name = (
                type(exc.orig).__name__
                if getattr(exc, "orig", None) is not None
                else type(exc).__name__
            )
            return _service_busy_response(request, "db_contention", err_name)
        logger.exception("Unhandled OperationalError on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={
                "code": "INTERNAL_ERROR",
                "message": "Hệ thống gặp sự cố tạm thời, vui lòng thử lại sau.",
                "details": {},
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, _exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={
                "code": "INTERNAL_ERROR",
                "message": "Hệ thống gặp sự cố tạm thời, vui lòng thử lại sau.",
                "details": {},
            },
        )
