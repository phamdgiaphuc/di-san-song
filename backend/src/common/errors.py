from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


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
