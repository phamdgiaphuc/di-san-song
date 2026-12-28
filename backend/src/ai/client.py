from __future__ import annotations

import json
import logging
from typing import TYPE_CHECKING, Any, AsyncIterator, TypeVar

import anyio
import httpx
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from src.common import db as db_mod
from src.common.config import get_settings

from .guard import AIUnavailable, ensure_enabled, ensure_quota, record_usage

if TYPE_CHECKING:
    from openai import AsyncOpenAI, OpenAI

logger = logging.getLogger(__name__)
TModel = TypeVar("TModel", bound=BaseModel)

_client_cache: tuple[tuple[str, str, int], OpenAI] | None = None
_async_client_cache: tuple[tuple[str, str, int], AsyncOpenAI] | None = None


def reset_ai_client() -> None:
    global _client_cache, _async_client_cache
    _client_cache = None
    _async_client_cache = None


def get_ai_client() -> OpenAI:
    global _client_cache
    s = get_settings()
    key = (s.AI_BASE_URL, s.AI_API_KEY, int(s.AI_TIMEOUT_SECONDS))
    if _client_cache is None or _client_cache[0] != key:
        from openai import OpenAI

        http_client = httpx.Client(
            follow_redirects=False,
            timeout=float(s.AI_TIMEOUT_SECONDS),
        )
        client = OpenAI(
            base_url=s.AI_BASE_URL,
            api_key=s.AI_API_KEY,
            timeout=float(s.AI_TIMEOUT_SECONDS),
            max_retries=0,
            http_client=http_client,
        )
        _client_cache = (key, client)
    return _client_cache[1]


_DEFAULT_GET_AI_CLIENT = get_ai_client


def _has_custom_sync_client() -> bool:
    return get_ai_client is not _DEFAULT_GET_AI_CLIENT


def get_async_ai_client() -> AsyncOpenAI:
    global _async_client_cache
    s = get_settings()
    key = (s.AI_BASE_URL, s.AI_API_KEY, int(s.AI_TIMEOUT_SECONDS))
    if _async_client_cache is None or _async_client_cache[0] != key:
        from openai import AsyncOpenAI

        http_client = httpx.AsyncClient(
            follow_redirects=False,
            timeout=float(s.AI_TIMEOUT_SECONDS),
        )
        client = AsyncOpenAI(
            base_url=s.AI_BASE_URL,
            api_key=s.AI_API_KEY,
            timeout=float(s.AI_TIMEOUT_SECONDS),
            max_retries=0,
            http_client=http_client,
        )
        _async_client_cache = (key, client)
    return _async_client_cache[1]


def _open_usage_session() -> Session:
    return db_mod.SessionLocal()


async def _wrap_sync_stream(sync_iter: Any) -> AsyncIterator[Any]:
    for item in sync_iter:
        yield item


def _gateway_extra_body(feature: str) -> dict[str, Any] | None:
    s = get_settings()
    if "ai-gateway.vercel.sh" not in (s.AI_BASE_URL or "").lower():
        return None
    gw: dict[str, Any] = {"tags": [f"feature:{feature}"]}
    fallbacks = s.ai_fallback_models_list
    if fallbacks:
        gw["models"] = fallbacks
    return {"providerOptions": {"gateway": gw}}


def _map_openai_error(exc: Exception) -> None:
    import openai

    logger.warning("Upstream AI error (%s): %s", type(exc).__name__, exc)
    if isinstance(
        exc,
        (
            openai.RateLimitError,
            openai.APITimeoutError,
            openai.APIConnectionError,
            openai.AuthenticationError,
            openai.PermissionDeniedError,
        ),
    ):
        raise AIUnavailable() from exc
    if isinstance(exc, openai.APIStatusError):
        if exc.status_code in (401, 402, 403, 429) or exc.status_code >= 500:
            raise AIUnavailable() from exc
        raise exc
    raise exc


def _release_read_txn(db: Session | None) -> None:
    """End any read-only implicit transaction before blocking on external LLM HTTP calls."""
    if db is not None and not db.new and not db.dirty and not db.deleted:
        db.rollback()


def call_chat(
    db: Session | None,
    *,
    feature: str,
    user_id: str | None,
    messages: list[dict[str, Any]],
    max_tokens: int = 600,
    tools: list[dict[str, Any]] | None = None,
    tool_choice: str | None = None,
    response_format: Any = None,
    stream: bool = False,
) -> Any:
    ensure_enabled()
    if db is not None:
        ensure_quota(db, user_id, feature=feature)
        _release_read_txn(db)
    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_CHAT_MODEL,
        "messages": messages,
        "max_tokens": max_tokens,
    }
    if tools:
        kwargs["tools"] = tools
        if tool_choice:
            kwargs["tool_choice"] = tool_choice
    if response_format is not None:
        kwargs["response_format"] = response_format
    if stream:
        kwargs["stream"] = True
        kwargs["stream_options"] = {"include_usage": True}
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        resp = get_ai_client().chat.completions.create(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    if not stream and db is not None:
        record_usage(
            db,
            user_id,
            feature,
            getattr(resp, "model", None) or s.AI_CHAT_MODEL,
            getattr(resp, "usage", None),
        )
    return resp


def call_structured(
    db: Session,
    *,
    feature: str,
    user_id: str | None,
    messages: list[dict[str, Any]],
    schema_model: type[TModel],
    max_tokens: int = 1200,
) -> TModel:
    ensure_enabled()
    ensure_quota(db, user_id, feature=feature)
    _release_read_txn(db)
    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_CHAT_MODEL,
        "messages": messages,
        "response_format": schema_model,
        "max_tokens": max_tokens,
    }
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        resp = get_ai_client().chat.completions.parse(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    record_usage(
        db,
        user_id,
        feature,
        getattr(resp, "model", None) or s.AI_CHAT_MODEL,
        getattr(resp, "usage", None),
    )

    msg = resp.choices[0].message
    parsed = getattr(msg, "parsed", None)
    if parsed is not None:
        if isinstance(parsed, schema_model):
            return parsed
        return schema_model.model_validate(parsed)

    content = (getattr(msg, "content", None) or "").strip()
    if not content:
        raise AIUnavailable()
    if content.startswith("```"):
        content = content.strip("`").strip()
        if content.lower().startswith("json"):
            content = content[4:].strip()
    try:
        return schema_model.model_validate_json(content)
    except Exception:
        try:
            data = json.loads(content)
            return schema_model.model_validate(data)
        except (json.JSONDecodeError, ValueError, ValidationError) as exc:
            logger.warning("Structured AI response parse failed (%s): %s", feature, exc)
            raise AIUnavailable() from exc


def call_embeddings(
    db: Session,
    *,
    feature: str,
    user_id: str | None,
    inputs: list[str],
) -> list[list[float]]:
    if not inputs:
        return []
    ensure_enabled()
    ensure_quota(db, user_id, feature=feature)
    _release_read_txn(db)
    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_EMBED_MODEL,
        "input": inputs,
    }
    if int(s.AI_EMBED_DIM) > 0:
        kwargs["dimensions"] = int(s.AI_EMBED_DIM)
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        resp = get_ai_client().embeddings.create(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    record_usage(
        db,
        user_id,
        feature,
        getattr(resp, "model", None) or s.AI_EMBED_MODEL,
        getattr(resp, "usage", None),
    )

    data_items = list(resp.data or [])
    if all(isinstance(getattr(d, "index", None), int) for d in data_items):
        items = sorted(data_items, key=lambda d: int(d.index))
    else:
        items = data_items
    return [[float(x) for x in item.embedding] for item in items]


def _parse_structured_response(
    resp: Any, schema_model: type[TModel], feature: str
) -> TModel:
    msg = resp.choices[0].message
    parsed = getattr(msg, "parsed", None)
    if parsed is not None:
        if isinstance(parsed, schema_model):
            return parsed
        return schema_model.model_validate(parsed)

    content = (getattr(msg, "content", None) or "").strip()
    if not content:
        raise AIUnavailable()
    if content.startswith("```"):
        content = content.strip("`").strip()
        if content.lower().startswith("json"):
            content = content[4:].strip()
    try:
        return schema_model.model_validate_json(content)
    except Exception:
        try:
            data = json.loads(content)
            return schema_model.model_validate(data)
        except (json.JSONDecodeError, ValueError, ValidationError) as exc:
            logger.warning("Structured AI response parse failed (%s): %s", feature, exc)
            raise AIUnavailable() from exc


def _check_quota_and_release(
    db: Session | None, user_id: str | None, feature: str | None = None
) -> None:
    if db is not None:
        ensure_quota(db, user_id, feature=feature)
        _release_read_txn(db)
    else:
        with _open_usage_session() as qdb:
            ensure_quota(qdb, user_id, feature=feature)


def _record_usage_target(
    db: Session | None,
    *,
    use_fresh_usage_session: bool,
    user_id: str | None,
    feature: str,
    model: str,
    usage: Any,
) -> None:
    if use_fresh_usage_session or db is None:
        with _open_usage_session() as udb:
            record_usage(udb, user_id, feature, model, usage)
    else:
        record_usage(db, user_id, feature, model, usage)


async def acall_chat(
    db: Session | None,
    *,
    feature: str,
    user_id: str | None,
    messages: list[dict[str, Any]],
    max_tokens: int = 600,
    tools: list[dict[str, Any]] | None = None,
    tool_choice: str | None = None,
    response_format: Any = None,
    stream: bool = False,
    use_fresh_usage_session: bool = False,
    skip_quota_check: bool = False,
) -> Any:
    ensure_enabled()
    if not skip_quota_check:
        await anyio.to_thread.run_sync(_check_quota_and_release, db, user_id, feature)
    elif db is not None:
        await anyio.to_thread.run_sync(_release_read_txn, db)

    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_CHAT_MODEL,
        "messages": messages,
        "max_tokens": max_tokens,
    }
    if tools:
        kwargs["tools"] = tools
        if tool_choice:
            kwargs["tool_choice"] = tool_choice
    if response_format is not None:
        kwargs["response_format"] = response_format
    if stream:
        kwargs["stream"] = True
        kwargs["stream_options"] = {"include_usage": True}
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        if _has_custom_sync_client():
            resp = get_ai_client().chat.completions.create(**kwargs)
            if stream and not hasattr(resp, "__aiter__"):
                resp = _wrap_sync_stream(resp)
        else:
            resp = await get_async_ai_client().chat.completions.create(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    if not stream and (db is not None or use_fresh_usage_session):
        await anyio.to_thread.run_sync(
            lambda: _record_usage_target(
                db,
                use_fresh_usage_session=use_fresh_usage_session,
                user_id=user_id,
                feature=feature,
                model=getattr(resp, "model", None) or s.AI_CHAT_MODEL,
                usage=getattr(resp, "usage", None),
            )
        )
    return resp


async def acall_structured(
    db: Session | None,
    *,
    feature: str,
    user_id: str | None,
    messages: list[dict[str, Any]],
    schema_model: type[TModel],
    max_tokens: int = 1200,
    use_fresh_usage_session: bool = False,
    skip_quota_check: bool = False,
) -> TModel:
    ensure_enabled()
    if not skip_quota_check:
        await anyio.to_thread.run_sync(_check_quota_and_release, db, user_id, feature)
    elif db is not None:
        await anyio.to_thread.run_sync(_release_read_txn, db)

    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_CHAT_MODEL,
        "messages": messages,
        "response_format": schema_model,
        "max_tokens": max_tokens,
    }
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        if _has_custom_sync_client():
            resp = get_ai_client().chat.completions.parse(**kwargs)
        else:
            resp = await get_async_ai_client().chat.completions.parse(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    await anyio.to_thread.run_sync(
        lambda: _record_usage_target(
            db,
            use_fresh_usage_session=use_fresh_usage_session,
            user_id=user_id,
            feature=feature,
            model=getattr(resp, "model", None) or s.AI_CHAT_MODEL,
            usage=getattr(resp, "usage", None),
        )
    )
    return _parse_structured_response(resp, schema_model, feature)


async def acall_embeddings(
    db: Session | None,
    *,
    feature: str,
    user_id: str | None,
    inputs: list[str],
    use_fresh_usage_session: bool = False,
    skip_quota_check: bool = False,
) -> list[list[float]]:
    if not inputs:
        return []
    ensure_enabled()
    if not skip_quota_check:
        await anyio.to_thread.run_sync(_check_quota_and_release, db, user_id, feature)
    elif db is not None:
        await anyio.to_thread.run_sync(_release_read_txn, db)

    s = get_settings()
    kwargs: dict[str, Any] = {
        "model": s.AI_EMBED_MODEL,
        "input": inputs,
    }
    if int(s.AI_EMBED_DIM) > 0:
        kwargs["dimensions"] = int(s.AI_EMBED_DIM)
    extra_body = _gateway_extra_body(feature)
    if extra_body is not None:
        kwargs["extra_body"] = extra_body

    try:
        if _has_custom_sync_client():
            resp = get_ai_client().embeddings.create(**kwargs)
        else:
            resp = await get_async_ai_client().embeddings.create(**kwargs)
    except Exception as exc:
        _map_openai_error(exc)
        raise  # pragma: no cover

    await anyio.to_thread.run_sync(
        lambda: _record_usage_target(
            db,
            use_fresh_usage_session=use_fresh_usage_session,
            user_id=user_id,
            feature=feature,
            model=getattr(resp, "model", None) or s.AI_EMBED_MODEL,
            usage=getattr(resp, "usage", None),
        )
    )

    data_items = list(resp.data or [])
    if all(isinstance(getattr(d, "index", None), int) for d in data_items):
        items = sorted(data_items, key=lambda d: int(d.index))
    else:
        items = data_items
    return [[float(x) for x in item.embedding] for item in items]
