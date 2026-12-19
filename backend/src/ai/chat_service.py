import json
import time
from collections.abc import Iterator
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.auth.deps import AuthPrincipal
from src.booking.models import Booking
from src.common.config import get_settings
from src.common.errors import AppError
from src.common.time_utils import utc_now
from src.payment.models import RefundPolicy
from src.tour.models import Tour, TourSession

from .client import call_chat
from .guard import AIUnavailable, clip, ensure_enabled, ensure_quota, record_usage, scrub
from .prompts import CUSTOMER_CHAT_SYSTEM
from .search import get_eligible_public_tours, semantic_search_tours

MAX_TOOL_STEPS = 4
MAX_HISTORY_MESSAGES = 10
MAX_MESSAGE_CHARS = 1000
MAX_CHAT_DEADLINE_SECONDS = 45.0
MAX_TOUR_CARDS = 4


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1)


TOOLS_SPEC: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_tours",
            "description": "Tìm kiếm trải nghiệm làng nghề đang mở bán theo nhu cầu, loại nghề hoặc giá tối đa.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Từ khóa hoặc mong muốn của khách."},
                    "craft": {"type": "string", "description": "Tên nghề thủ công (tùy chọn)."},
                    "max_price": {"type": "integer", "description": "Giá tối đa VND/khách (tùy chọn)."},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_tour_slots",
            "description": "Lấy các suất trải nghiệm sắp tới còn trống chỗ của một tour.",
            "parameters": {
                "type": "object",
                "properties": {
                    "tour_id": {"type": "string"},
                    "date_from": {"type": "string", "description": "Ngày bắt đầu YYYY-MM-DD (tùy chọn)."},
                },
                "required": ["tour_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_refund_policy",
            "description": "Lấy chính sách hoàn tiền và đổi lịch hiện hành của Di Sản Sống.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_my_bookings",
            "description": "Xem danh sách booking của chính khách hàng hiện tại (không chứa thông tin nhạy cảm).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]


def _execute_tool(
    db: Session,
    principal: AuthPrincipal,
    name: str,
    args: dict[str, Any],
    cards_map: dict[str, str | None],
) -> dict[str, Any]:
    eligible = get_eligible_public_tours(db)
    eligible_map = {t.id: (t, p) for t, p in eligible}

    if name == "search_tours":
        query = clip(str(args.get("query") or ""), 300)
        craft = args.get("craft")
        craft_str = clip(str(craft), 80) if craft else None
        raw_max_price = args.get("max_price")
        max_price = int(raw_max_price) if isinstance(raw_max_price, (int, float)) and raw_max_price > 0 else None

        res = semantic_search_tours(
            db,
            query,
            limit=6,
            user_id=principal.user.id,
            craft=craft_str,
            max_price=max_price,
        )
        items: list[dict[str, Any]] = []
        for entry in res.get("results", []):
            tid = entry.get("tour_id")
            pair = eligible_map.get(tid)
            if not pair:
                continue
            tour, provider = pair
            cards_map.setdefault(tour.id, None)
            items.append(
                {
                    "tour_id": tour.id,
                    "title": tour.title,
                    "craft": tour.craft,
                    "village": provider.business_name,
                    "province": provider.province,
                    "price_per_person": tour.price_per_person,
                    "duration_minutes": tour.duration_minutes,
                    "max_capacity": tour.max_capacity,
                }
            )
        return {"mode": res.get("mode", "keyword"), "tours": items}

    if name == "get_tour_slots":
        tour_id = str(args.get("tour_id") or "").strip()
        if tour_id not in eligible_map:
            return {"error": "Tour không tồn tại hoặc chưa được xuất bản.", "slots": []}
        date_from = str(args.get("date_from") or "").strip()
        now = utc_now()
        q = db.query(TourSession).filter(
            TourSession.tour_id == tour_id,
            TourSession.status == "open",
            TourSession.is_locked.is_(False),
            TourSession.start_at > now,
            TourSession.booked_count < TourSession.capacity,
        )
        if date_from:
            q = q.filter(TourSession.date >= date_from[:10])
        rows = q.order_by(TourSession.date.asc(), TourSession.start_time.asc()).limit(10).all()
        if rows:
            cards_map[tour_id] = rows[0].id
        else:
            cards_map.setdefault(tour_id, None)
        return {
            "tour_id": tour_id,
            "slots": [
                {
                    "slot_id": s.id,
                    "date": s.date,
                    "start_time": s.start_time,
                    "remaining": max(0, s.capacity - s.booked_count),
                }
                for s in rows
            ],
        }

    if name == "get_refund_policy":
        policies = db.query(RefundPolicy).order_by(RefundPolicy.hours_before.desc()).all()
        tiers = (
            [
                {
                    "hours_before": p.hours_before,
                    "refund_percent": p.refund_percent,
                    "description": p.description,
                }
                for p in policies
            ]
            if policies
            else [
                {"hours_before": 48, "refund_percent": 100, "description": "Hoàn 100% trước >= 48 giờ"},
                {"hours_before": 24, "refund_percent": 50, "description": "Hoàn 50% từ 24 đến dưới 48 giờ"},
                {"hours_before": 0, "refund_percent": 0, "description": "Không hoàn tiền dưới 24 giờ"},
            ]
        )
        return {
            "tiers": tiers,
            "reschedule_policy": "Hỗ trợ đổi lịch tối đa 2 lần cho mỗi đơn đặt chỗ hợp lệ.",
        }

    if name == "get_my_bookings":
        # Strict caller ownership + zero PII fields returned to LLM.
        rows = (
            db.query(Booking, Tour.title, TourSession.date, TourSession.start_time)
            .join(Tour, Tour.id == Booking.tour_id)
            .outerjoin(TourSession, TourSession.id == Booking.session_id)
            .filter(Booking.user_id == principal.user.id)
            .order_by(Booking.created_at.desc())
            .limit(10)
            .all()
        )
        return {
            "bookings": [
                {
                    "booking_code": b.code,
                    "tour_id": b.tour_id,
                    "tour_title": tour_title,
                    "date": slot_date,
                    "start_time": slot_time,
                    "status": b.status,
                    "guest_count": b.guest_count,
                    "total_price": b.total_price,
                    "currency": b.currency,
                }
                for b, tour_title, slot_date, slot_time in rows
            ]
        }

    return {"error": f"Công cụ không được hỗ trợ: {name}"}


def _build_messages(req: ChatRequest) -> list[dict[str, Any]]:
    trimmed = req.messages[-MAX_HISTORY_MESSAGES:]
    out: list[dict[str, Any]] = [{"role": "system", "content": CUSTOMER_CHAT_SYSTEM}]
    for m in trimmed:
        out.append({"role": m.role, "content": scrub(clip(m.content, MAX_MESSAGE_CHARS))})
    return out


def _sse(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _cards_list(cards_map: dict[str, str | None]) -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    for tid, sid in list(cards_map.items())[:MAX_TOUR_CARDS]:
        item: dict[str, Any] = {"tour_id": tid}
        if sid:
            item["slot_id"] = sid
        cards.append(item)
    return cards


def _parse_tool_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _run_tool_loop(
    db: Session,
    principal: AuthPrincipal,
    req: ChatRequest,
) -> tuple[list[dict[str, Any]], dict[str, str | None], str | None]:
    messages = _build_messages(req)
    cards_map: dict[str, str | None] = {}
    started_at = time.monotonic()

    for _step in range(MAX_TOOL_STEPS):
        if time.monotonic() - started_at >= MAX_CHAT_DEADLINE_SECONDS:
            raise AIUnavailable()
        resp = call_chat(
            db,
            feature="chat",
            user_id=principal.user.id,
            messages=messages,
            max_tokens=600,
            tools=TOOLS_SPEC,
            tool_choice="auto",
        )
        msg = resp.choices[0].message
        tool_calls = getattr(msg, "tool_calls", None) or []
        if not tool_calls:
            return messages, cards_map, (getattr(msg, "content", None) or "").strip()

        messages.append(
            {
                "role": "assistant",
                "content": getattr(msg, "content", None) or "",
                "tool_calls": [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {
                            "name": tc.function.name,
                            "arguments": tc.function.arguments or "{}",
                        },
                    }
                    for tc in tool_calls
                ],
            }
        )
        for tc in tool_calls:
            tname = tc.function.name
            targs = _parse_tool_args(tc.function.arguments)
            result = _execute_tool(db, principal, tname, targs, cards_map)
            safe_json = scrub(json.dumps(result, ensure_ascii=False))
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": f"<data>{safe_json}</data>",
                }
            )

    return messages, cards_map, None


def run_chat_sync(
    db: Session,
    principal: AuthPrincipal,
    req: ChatRequest,
) -> dict[str, Any]:
    ensure_enabled()
    ensure_quota(db, principal.user.id)
    messages, cards_map, final_text = _run_tool_loop(db, principal, req)
    if final_text is None:
        resp = call_chat(
            db,
            feature="chat",
            user_id=principal.user.id,
            messages=messages,
            max_tokens=600,
            tools=None,
            stream=False,
        )
        final_text = (getattr(resp.choices[0].message, "content", None) or "").strip()
    return {
        "reply": final_text,
        "tour_cards": _cards_list(cards_map),
    }


def stream_chat_sse(
    db: Session,
    principal: AuthPrincipal,
    req: ChatRequest,
) -> Iterator[str]:
    try:
        messages, cards_map, final_text = _run_tool_loop(db, principal, req)
        if final_text is not None:
            if final_text:
                yield _sse("token", {"text": final_text})
        else:
            s = get_settings()
            stream_resp = call_chat(
                db,
                feature="chat",
                user_id=principal.user.id,
                messages=messages,
                max_tokens=600,
                tools=None,
                stream=True,
            )
            usage_obj = None
            used_model = s.AI_CHAT_MODEL
            for chunk in stream_resp:
                if getattr(chunk, "model", None):
                    used_model = chunk.model
                if getattr(chunk, "usage", None):
                    usage_obj = chunk.usage
                choices = getattr(chunk, "choices", None) or []
                if not choices:
                    continue
                delta = getattr(choices[0], "delta", None)
                text_piece = getattr(delta, "content", None) if delta else None
                if text_piece:
                    yield _sse("token", {"text": text_piece})
            if usage_obj is not None:
                record_usage(db, principal.user.id, "chat", used_model, usage_obj)

        cards = _cards_list(cards_map)
        if cards:
            yield _sse("tour_cards", {"cards": cards})
        yield _sse("done", {})
    except AIUnavailable as exc:
        yield _sse("error", {"code": exc.code, "message": exc.message})
