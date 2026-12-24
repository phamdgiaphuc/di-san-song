import json
import logging
import re
import time
from collections.abc import Iterator
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator
from pydantic_core import PydanticCustomError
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
from .search import get_eligible_public_tours, keyword_search_tours, semantic_search_tours

logger = logging.getLogger(__name__)

MAX_TOOL_STEPS = 4
MAX_HISTORY_MESSAGES = 10
MAX_MESSAGE_CHARS = 1000
MAX_ASSISTANT_HISTORY_CHARS = 4000
CHAT_MAX_TOKENS = 1200
MAX_CHAT_DEADLINE_SECONDS = 45.0
MAX_TOUR_CARDS = 4

_LEAKED_BLOCK_TAGS: tuple[str, ...] = (
    "tour_card",
    "tour-card",
    "tour_cards",
    "tour_id",
    "slot_id",
    "card",
    "cards",
    "data",
    "tool_call",
    "tool_code",
    "function_call",
    "function_calls",
    "thought",
    "thinking",
    "reasoning",
)
_LEAKED_TAGS_ALT = "|".join(re.escape(tag) for tag in _LEAKED_BLOCK_TAGS)
_LEAKED_FENCE_RE = re.compile(
    r"```(?:xml|html|json)?\s*(?:(?!```)[\s\S])*?"
    r"(?:<(?:" + _LEAKED_TAGS_ALT + r")\b|\"(?:tour_id|slot_id)\")"
    r"(?:(?!```)[\s\S])*?```",
    re.IGNORECASE,
)
_LEAKED_BLOCK_RE = re.compile(
    rf"<({_LEAKED_TAGS_ALT})\b[^>]*>[\s\S]*?</\1\s*>",
    re.IGNORECASE,
)
_LEAKED_UNCLOSED_BLOCK_RE = re.compile(
    rf"<(?:{_LEAKED_TAGS_ALT})\b[^>]*>[\s\S]*$",
    re.IGNORECASE,
)
_LEAKED_ORPHAN_TAG_RE = re.compile(
    rf"</?(?:{_LEAKED_TAGS_ALT})\b[^>]*>",
    re.IGNORECASE,
)
_TAG_PREFIX_RE = re.compile(r"^</?([a-zA-Z][a-zA-Z0-9_-]*)")


def strip_leaked_markup(text: str) -> str:
    """Remove pseudo-XML/HTML/JSON tour-card or internal tool markup leaked by LLMs."""
    if not text:
        return ""
    cleaned = _LEAKED_FENCE_RE.sub("", text)
    # Loop to cleanly strip nested leaked blocks (e.g. <tour_card><tour_id>...</tour_id></tour_card>).
    prev = None
    while prev != cleaned:
        prev = cleaned
        cleaned = _LEAKED_BLOCK_RE.sub("", cleaned)
    cleaned = _LEAKED_UNCLOSED_BLOCK_RE.sub("", cleaned)
    cleaned = _LEAKED_ORPHAN_TAG_RE.sub("", cleaned)
    cleaned = re.sub(r"[ \t]+\n", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _is_leaked_tag_prefix(prefix: str) -> bool:
    low = prefix.lower()
    return any(tag.startswith(low) for tag in _LEAKED_BLOCK_TAGS)


class _StreamMarkupFilter:
    """Incremental filter that strips leaked XML blocks & leaked code fences during SSE streaming."""

    def __init__(self) -> None:
        self._buf = ""
        self._in_tag: str | None = None
        self._in_fence = False

    def feed(self, piece: str) -> str:
        if not piece:
            return ""
        self._buf += piece
        return self._drain(final=False)

    def flush(self) -> str:
        return self._drain(final=True)

    def _drain(self, *, final: bool) -> str:
        out: list[str] = []
        while self._buf:
            if self._in_tag is not None:
                close_re = re.compile(rf"</{re.escape(self._in_tag)}\s*>", re.IGNORECASE)
                m_close = close_re.search(self._buf)
                if m_close:
                    self._buf = self._buf[m_close.end() :]
                    self._in_tag = None
                    continue
                if final:
                    # Drop truncated/unclosed leaked tag block at end of stream.
                    self._buf = ""
                    self._in_tag = None
                break

            if self._in_fence:
                end_idx = self._buf.find("```", 3)
                if end_idx != -1:
                    block = self._buf[: end_idx + 3]
                    self._buf = self._buf[end_idx + 3 :]
                    self._in_fence = False
                    if not _LEAKED_FENCE_RE.fullmatch(block):
                        out.append(strip_leaked_markup(block) if "<" in block else block)
                    continue
                if final:
                    # Unclosed fence at EOF: drop if it contains leaked markup, else emit.
                    block = self._buf
                    self._buf = ""
                    self._in_fence = False
                    if not re.search(
                        rf"<(?:{_LEAKED_TAGS_ALT})\b|\"(?:tour_id|slot_id)\"",
                        block,
                        re.IGNORECASE,
                    ):
                        out.append(block)
                break

            lt_idx = self._buf.find("<")
            fence_idx = self._buf.find("```")
            candidates = [i for i in (lt_idx, fence_idx) if i != -1]

            if not candidates:
                if not final and self._buf.endswith(("`", "``")):
                    hold = 2 if self._buf.endswith("``") else 1
                    if len(self._buf) > hold:
                        out.append(self._buf[:-hold])
                        self._buf = self._buf[-hold:]
                    break
                out.append(self._buf)
                self._buf = ""
                break

            next_idx = min(candidates)
            if next_idx > 0:
                out.append(self._buf[:next_idx])
                self._buf = self._buf[next_idx:]

            if self._buf.startswith("```"):
                self._in_fence = True
                continue

            # Now self._buf starts with '<'
            if len(self._buf) == 1:
                if final:
                    out.append(self._buf)
                    self._buf = ""
                break

            second = self._buf[1]
            if not (second.isalpha() or second == "/"):
                # Safe comparison text such as "< 24 giờ" or "<24h"
                out.append("<")
                self._buf = self._buf[1:]
                continue

            if self._buf == "</":
                if final:
                    out.append(self._buf)
                    self._buf = ""
                break

            m_prefix = _TAG_PREFIX_RE.match(self._buf)
            if not m_prefix:
                out.append("<")
                self._buf = self._buf[1:]
                continue

            tag_name = m_prefix.group(1).lower()
            gt_idx = self._buf.find(">")
            if gt_idx == -1:
                if not final and len(self._buf) < 64 and _is_leaked_tag_prefix(tag_name):
                    # Wait for more characters to determine whether this is a leaked tag.
                    break
                if final and tag_name in _LEAKED_BLOCK_TAGS:
                    self._buf = ""
                    break
                out.append("<")
                self._buf = self._buf[1:]
                continue

            if tag_name in _LEAKED_BLOCK_TAGS:
                full_tag = self._buf[: gt_idx + 1]
                self._buf = self._buf[gt_idx + 1 :]
                if not full_tag.startswith("</") and not full_tag.rstrip().endswith("/>"):
                    self._in_tag = tag_name
                continue

            # Legitimate non-leaked angle bracket text
            out.append("<")
            self._buf = self._buf[1:]

        return "".join(out)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(default="", max_length=MAX_ASSISTANT_HISTORY_CHARS)

    @model_validator(mode="after")
    def _validate_content_length(self) -> "ChatMessage":
        if self.role == "user":
            if not self.content.strip():
                raise PydanticCustomError(
                    "string_too_short",
                    "User message content must not be empty.",
                )
            if len(self.content) > MAX_MESSAGE_CHARS:
                raise PydanticCustomError(
                    "string_too_long",
                    "User message content exceeds {max_length} characters.",
                    {"max_length": MAX_MESSAGE_CHARS},
                )
        return self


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
        kw_results = keyword_search_tours(
            eligible,
            query,
            limit=6,
            craft=craft_str,
            max_price=max_price,
        )
        merged_ids: list[str] = []
        seen_ids: set[str] = set()
        for entry in kw_results:
            tid = entry.get("tour_id")
            if tid and tid not in seen_ids and float(entry.get("score", 0.0)) >= 2.0:
                seen_ids.add(tid)
                merged_ids.append(tid)
        for entry in res.get("results", []):
            tid = entry.get("tour_id")
            if tid and tid not in seen_ids:
                seen_ids.add(tid)
                merged_ids.append(tid)
        for entry in kw_results:
            tid = entry.get("tour_id")
            if tid and tid not in seen_ids:
                seen_ids.add(tid)
                merged_ids.append(tid)

        items: list[dict[str, Any]] = []
        for tid in merged_ids[:6]:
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
                    "description": clip(tour.description, 320),
                    "highlights": [
                        clip(h, 120) for h in (tour.highlights or []) if isinstance(h, str)
                    ][:4],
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
                    "date": b.slot_date or slot_date,
                    "start_time": b.slot_start_time or slot_time,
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
        if m.role == "assistant":
            cleaned_assistant = strip_leaked_markup(m.content)
            if not cleaned_assistant:
                continue
            out.append({"role": "assistant", "content": scrub(clip(cleaned_assistant, 1500))})
        else:
            out.append({"role": "user", "content": scrub(clip(m.content, MAX_MESSAGE_CHARS))})
    return out


def _serialize_tool_call(tc: Any, fallback_id: str) -> dict[str, Any]:
    if hasattr(tc, "model_dump"):
        dumped = tc.model_dump(exclude_none=True)
        if isinstance(dumped, dict):
            fn = dumped.get("function")
            if not isinstance(fn, dict):
                fn = {}
                dumped["function"] = fn
            fn["name"] = str(fn.get("name") or getattr(getattr(tc, "function", None), "name", ""))
            args = fn.get("arguments")
            fn["arguments"] = args if isinstance(args, str) and args else "{}"
            dumped["id"] = str(dumped.get("id") or fallback_id)
            dumped["type"] = dumped.get("type") or "function"
            return dumped

    fn_obj = getattr(tc, "function", None)
    tc_dict: dict[str, Any] = {
        "id": str(getattr(tc, "id", None) or fallback_id),
        "type": getattr(tc, "type", None) or "function",
        "function": {
            "name": str(getattr(fn_obj, "name", "") or ""),
            "arguments": getattr(fn_obj, "arguments", None) or "{}",
        },
    }
    extra_content = getattr(tc, "extra_content", None)
    if extra_content is not None:
        tc_dict["extra_content"] = extra_content
    return tc_dict


def _serialize_assistant_tool_msg(
    msg: Any, serialized_tool_calls: list[dict[str, Any]]
) -> dict[str, Any]:
    assistant_msg: dict[str, Any] = {
        "role": "assistant",
        "tool_calls": serialized_tool_calls,
    }
    content = getattr(msg, "content", None)
    if content:
        assistant_msg["content"] = content

    model_extra = getattr(msg, "model_extra", None)
    for key in ("extra_content", "reasoning_content"):
        val = getattr(msg, key, None)
        if val is None and isinstance(model_extra, dict):
            val = model_extra.get(key)
        if val is not None:
            assistant_msg[key] = val
    return assistant_msg


def _empty_reply_fallback(cards_map: dict[str, str | None]) -> str:
    if cards_map:
        return "Mình đã tìm thấy các trải nghiệm phù hợp ở thẻ bên dưới. Bạn bấm vào thẻ để xem chi tiết lịch trình, thời lượng và đặt chỗ nhé!"
    return "Mình chưa tìm được thông tin phù hợp. Bạn thử diễn đạt rõ hơn nhé!"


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
    initial_len = len(messages)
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
            max_tokens=CHAT_MAX_TOKENS,
            tools=TOOLS_SPEC,
            tool_choice="auto",
        )
        msg = resp.choices[0].message
        tool_calls = getattr(msg, "tool_calls", None) or []
        if not tool_calls:
            text = (getattr(msg, "content", None) or "").strip()
            if text:
                return messages, cards_map, text
            if len(messages) > initial_len:
                return messages, cards_map, None
            return messages, cards_map, ""

        serialized_tcs = [
            _serialize_tool_call(tc, f"call-{_step}-{idx}")
            for idx, tc in enumerate(tool_calls)
        ]
        messages.append(_serialize_assistant_tool_msg(msg, serialized_tcs))

        for tc_dict in serialized_tcs:
            fn_dict = tc_dict["function"]
            tname = fn_dict["name"]
            targs = _parse_tool_args(fn_dict.get("arguments"))
            result = _execute_tool(db, principal, tname, targs, cards_map)
            safe_json = scrub(json.dumps(result, ensure_ascii=False))
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc_dict["id"],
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
            max_tokens=CHAT_MAX_TOKENS,
            tools=None,
            stream=False,
        )
        final_text = (getattr(resp.choices[0].message, "content", None) or "").strip()
    final_text = strip_leaked_markup(final_text)
    if not final_text:
        final_text = _empty_reply_fallback(cards_map)
    return {
        "reply": final_text,
        "tour_cards": _cards_list(cards_map),
    }


def stream_chat_sse(
    db: Session,
    principal: AuthPrincipal,
    req: ChatRequest,
) -> Iterator[str]:
    user_id = principal.user.id
    bind = db.get_bind()
    try:
        messages, cards_map, final_text = _run_tool_loop(db, principal, req)
        emitted_text = False
        if final_text is not None:
            # Release DB connection before yielding SSE frames to the client.
            db.close()
            cleaned_final = strip_leaked_markup(final_text)
            if cleaned_final:
                yield _sse("token", {"text": cleaned_final})
                emitted_text = True
        else:
            s = get_settings()
            ensure_quota(db, user_id)
            # Release the checked-out DB connection back to the pool before starting
            # the long-running upstream LLM SSE stream (prevents pool exhaustion).
            db.close()
            stream_resp = call_chat(
                None,
                feature="chat",
                user_id=user_id,
                messages=messages,
                max_tokens=CHAT_MAX_TOKENS,
                tools=None,
                stream=True,
            )
            usage_obj = None
            used_model = s.AI_CHAT_MODEL
            markup_filter = _StreamMarkupFilter()
            try:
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
                        safe_piece = markup_filter.feed(text_piece)
                        if safe_piece:
                            yield _sse("token", {"text": safe_piece})
                            if safe_piece.strip():
                                emitted_text = True
                tail_piece = markup_filter.flush()
                if tail_piece:
                    yield _sse("token", {"text": tail_piece})
                    if tail_piece.strip():
                        emitted_text = True
            finally:
                if usage_obj is not None:
                    try:
                        with Session(
                            bind=bind,
                            autoflush=False,
                            autocommit=False,
                            expire_on_commit=False,
                        ) as usage_db:
                            record_usage(usage_db, user_id, "chat", used_model, usage_obj)
                    except Exception:
                        logger.exception("Failed to record streaming AI chat usage")

        if not emitted_text:
            yield _sse("token", {"text": _empty_reply_fallback(cards_map)})

        cards = _cards_list(cards_map)
        if cards:
            yield _sse("tour_cards", {"cards": cards})
        yield _sse("done", {})
    except AIUnavailable as exc:
        yield _sse("error", {"code": exc.code, "message": exc.message})
    except Exception:
        logger.exception("Unhandled error during AI chat SSE stream")
        yield _sse(
            "error",
            {
                "code": "AI_UNAVAILABLE",
                "message": "Trợ lý AI gặp sự cố khi xử lý, vui lòng thử lại sau.",
            },
        )
    finally:
        db.close()
