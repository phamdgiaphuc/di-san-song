"""Automated tests for AI Assistant integration (Stages 0–4, 0 tokens / mocked OpenAI client)."""

from __future__ import annotations

import json
import uuid
from datetime import timedelta
from types import SimpleNamespace

import httpx
import openai
import pytest
from pydantic import ValidationError

from src.ai import client as ai_client_mod
from src.ai import guard as ai_guard
from src.ai import vector_store
from src.ai.admin_service import TourModerationHints
from src.ai.insights_service import ReviewSummaryPayload
from src.ai.models import AiUsage, TourEmbedding
from src.ai.provider_service import ItineraryItem, ReviewReplyResponse, TourDraftResponse
from src.ai.search import refresh_tour_embeddings
from src.auth.models import User
from src.auth.service import assign_role
from src.booking.models import Booking
from src.common.config import Settings, get_settings
from src.common.time_utils import utc_now
from src.passport.models import PassportStamp, Review
from src.scheduler.jobs import run_all_jobs
from src.security.passwords import hash_password
from src.tour.models import Provider, Tour, TourSession
from tests.conftest import login_admin, login_public


def _enable_ai(monkeypatch: pytest.MonkeyPatch, **overrides: str) -> None:
    env = {
        "AI_ENABLED": "true",
        "AI_BASE_URL": "https://ai-gateway.vercel.sh/v1",
        "AI_GATEWAY_API_KEY": "test-fake-key-do-not-use",
        "AI_API_KEY": "",
        "AI_CHAT_MODEL": "openai/gpt-5-nano",
        "AI_FALLBACK_MODELS": "google/gemini-3.1-flash-lite",
        "AI_EMBED_MODEL": "openai/text-embedding-3-small",
        "AI_EMBED_DIM": "4",
        "AI_DAILY_TOKEN_LIMIT_PER_USER": "20000",
        "AI_GLOBAL_DAILY_TOKEN_LIMIT": "400000",
    }
    env.update(overrides)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


def _disable_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_ENABLED", "false")
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


@pytest.fixture(autouse=True)
def _cleanup_settings_cache():
    yield
    get_settings.cache_clear()
    ai_client_mod.reset_ai_client()


def _make_usage(prompt_tokens: int = 100, completion_tokens: int = 50):
    return SimpleNamespace(prompt_tokens=prompt_tokens, completion_tokens=completion_tokens)


def _make_api_status_error(status_code: int) -> openai.APIStatusError:
    req = httpx.Request("POST", "https://ai-gateway.vercel.sh/v1/chat/completions")
    resp = httpx.Response(status_code=status_code, request=req, json={"error": "boom"})
    return openai.APIStatusError(message=f"HTTP {status_code}", response=resp, body={"error": "boom"})


def _text_to_vec(text: str) -> list[float]:
    t = text.lower()
    return [
        1.0 if ("gom" in t or "gốm" in t or "men" in t or "đất" in t) else 0.05,
        1.0 if ("lụa" in t or "lua" in t or "dệt" in t or "det" in t or "vạn phúc" in t) else 0.05,
        1.0 if ("nón" in t or "non" in t or "chuông" in t) else 0.05,
        1.0 if ("tò he" in t or "to he" in t or "xuân la" in t or "trẻ em" in t) else 0.05,
    ]


class FakeEmbeddingsAPI:
    def __init__(self, fail_exc: Exception | None = None):
        self.calls = 0
        self.fail_exc = fail_exc

    def create(self, *, model: str, input: list[str], **_kw):
        self.calls += 1
        if self.fail_exc is not None:
            raise self.fail_exc
        data = [
            SimpleNamespace(index=i, embedding=_text_to_vec(txt))
            for i, txt in enumerate(input)
        ]
        return SimpleNamespace(model=model, data=data, usage=_make_usage(20 * len(input), 0))


class FakeChatCompletionsAPI:
    def __init__(self, create_fn=None, parse_fn=None):
        self.create_calls = 0
        self.parse_calls = 0
        self._create_fn = create_fn
        self._parse_fn = parse_fn

    def create(self, **kwargs):
        self.create_calls += 1
        assert self._create_fn is not None, "Unexpected chat.completions.create call"
        return self._create_fn(self.create_calls, **kwargs)

    def parse(self, **kwargs):
        self.parse_calls += 1
        assert self._parse_fn is not None, "Unexpected chat.completions.parse call"
        return self._parse_fn(self.parse_calls, **kwargs)


class FakeOpenAIClient:
    def __init__(self, create_fn=None, parse_fn=None, embed_fail: Exception | None = None):
        self.embeddings = FakeEmbeddingsAPI(fail_exc=embed_fail)
        self.chat = SimpleNamespace(
            completions=FakeChatCompletionsAPI(create_fn=create_fn, parse_fn=parse_fn)
        )


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_pending_provider_token(test_env) -> str:
    s = test_env["SessionLocal"]()
    try:
        uid = f"u-pending-{uuid.uuid4().hex[:6]}"
        u = User(
            id=uid,
            email=f"{uid}@example.vn",
            phone=f"095{uuid.uuid4().int % 10_000_000:07d}",
            password_hash=hash_password("password123"),
            full_name="Pending Provider",
            email_verified=True,
            phone_verified=True,
        )
        s.add(u)
        s.flush()
        assign_role(s, uid, "provider")
        p = Provider(
            id=f"p-pending-{uuid.uuid4().hex[:6]}",
            user_id=uid,
            business_name="Xưởng chờ duyệt",
            artisan_name="Nghệ nhân Chờ",
            craft="Gốm",
            address="Hà Nội",
            province="Hà Nội",
            phone=u.phone,
            verification_status="pending",
            is_active=True,
        )
        s.add(p)
        s.commit()
        email = u.email
    finally:
        s.close()
    return login_public(test_env["public"], email, "password123", role="provider")["access_token"]


# ---------------------------------------------------------------------------
# T1 — Stage 0: AI_ENABLED flag, config validation, scrub, quota
# ---------------------------------------------------------------------------


def test_t1_disabled_flag_and_config_validation(test_env, monkeypatch):
    _disable_ai(monkeypatch)
    pub = test_env["public"]

    res = pub.get("/api/v1/ai/status")
    assert res.status_code == 200
    assert res.json() == {"enabled": False, "features": []}

    # Unauthenticated/public endpoints return 503 AI_DISABLED
    r_search = pub.get("/api/v1/ai/search?q=gom")
    assert r_search.status_code == 503
    assert r_search.json()["code"] == "AI_DISABLED"

    r_sum = pub.get("/api/v1/ai/tours/b0000000-0000-4000-8000-000000000001/review-summary")
    assert r_sum.status_code == 503
    assert r_sum.json()["code"] == "AI_DISABLED"

    # Config fails clearly when AI_ENABLED=true without key/models
    with pytest.raises(ValidationError):
        Settings(
            APP_ENV="dev",
            AI_ENABLED=True,
            AI_API_KEY="",
            AI_GATEWAY_API_KEY="",
            AI_CHAT_MODEL="",
            AI_EMBED_MODEL="",
        )


def test_t1_scrub_masks_pii():
    raw = "Liên hệ nguyen.an@example.vn hoặc 0901234567, +84 987 654 321, CCCD 001201012345 nhé."
    cleaned = ai_guard.scrub(raw)
    assert "nguyen.an@example.vn" not in cleaned
    assert "0901234567" not in cleaned
    assert "001201012345" not in cleaned
    assert "ng***@example.vn" in cleaned
    assert "****2345" in cleaned


def test_t1_quota_limit_blocks_calls(test_env, monkeypatch):
    _enable_ai(monkeypatch, AI_DAILY_TOKEN_LIMIT_PER_USER="50")
    pub = test_env["public"]
    prov_tok = login_public(pub, "xuonggomhung@example.vn", "provider123")["access_token"]

    s = test_env["SessionLocal"]()
    try:
        s.add(
            AiUsage(
                user_id="user-provider-1",
                feature="provider_tour_draft",
                model="openai/gpt-5-nano",
                input_tokens=40,
                output_tokens=20,
                created_at=utc_now(),
            )
        )
        s.commit()
    finally:
        s.close()

    res = pub.post(
        "/api/v1/ai/provider/tour-draft",
        json={"notes": "Lam gom", "craft": "Gốm"},
        headers=_auth_header(prov_tok),
    )
    assert res.status_code == 503
    assert res.json()["code"] == "AI_UNAVAILABLE"


# ---------------------------------------------------------------------------
# T2 — Stage 1: Provider tour-draft, review-reply, RBAC & 402/429 mapping
# ---------------------------------------------------------------------------


def test_t2_provider_tour_draft_rbac_and_usage(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    def fake_parse(_n, **kwargs):
        schema = kwargs["response_format"]
        assert schema is TourDraftResponse
        parsed = TourDraftResponse(
            title="Chạm tay đất sét men lam Bát Tràng",
            short_description="Trải nghiệm chuốt gốm và vẽ hoa văn cổ.",
            description="Cùng nghệ nhân tìm hiểu đất cao lanh, chuốt bàn xoay và vẽ họa tiết men lam.",
            itinerary=[ItineraryItem(time="09:00", activity="Đón khách và giới thiệu lò gốm")],
            highlights=["Hướng dẫn trực tiếp", "Tặng 1 sản phẩm mộc"],
            what_to_bring=["Trang phục thoải mái"],
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(300, 180),
            choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed, content=""))],
        )

    fake_client = FakeOpenAIClient(parse_fn=fake_parse)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    prov_tok = login_public(pub, "xuonggomhung@example.vn", "provider123")["access_token"]
    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]
    pending_tok = _create_pending_provider_token(test_env)

    # Customer -> 403
    assert (
        pub.post(
            "/api/v1/ai/provider/tour-draft",
            json={"notes": "abc", "craft": "Gốm"},
            headers=_auth_header(cust_tok),
        ).status_code
        == 403
    )
    # Pending provider -> 403 PROVIDER_NOT_APPROVED
    r_pending = pub.post(
        "/api/v1/ai/provider/tour-draft",
        json={"notes": "abc", "craft": "Gốm"},
        headers=_auth_header(pending_tok),
    )
    assert r_pending.status_code == 403
    assert r_pending.json()["code"] == "PROVIDER_NOT_APPROVED"

    # Approved provider -> 200 structured JSON
    r_ok = pub.post(
        "/api/v1/ai/provider/tour-draft",
        json={"notes": "Làm gốm cho gia đình", "craft": "Gốm", "duration_minutes": 120},
        headers=_auth_header(prov_tok),
    )
    assert r_ok.status_code == 200, r_ok.text
    body = r_ok.json()
    assert body["title"] == "Chạm tay đất sét men lam Bát Tràng"
    assert len(body["itinerary"]) == 1

    # Verify usage row recorded
    s = test_env["SessionLocal"]()
    try:
        rows = s.query(AiUsage).filter(AiUsage.feature == "provider_tour_draft").all()
        assert len(rows) == 1
        assert rows[0].input_tokens == 300
        assert rows[0].output_tokens == 180
    finally:
        s.close()


def test_t2_review_reply_ownership_and_402_429(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    def fake_parse(_n, **_kwargs):
        parsed = ReviewReplyResponse(
            suggestions=["Cảm ơn bạn rất nhiều!", "Xưởng trân trọng đón tiếp bạn.", "Hẹn gặp lại bạn nhé!"]
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(120, 60),
            choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed, content=""))],
        )

    fake_client = FakeOpenAIClient(parse_fn=fake_parse)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    s = test_env["SessionLocal"]()
    try:
        rev_p1 = s.query(Review).filter(Review.provider_id == "a0000000-0000-4000-8000-000000000001").first()
        assert rev_p1 is not None
        rev_id = rev_p1.id
    finally:
        s.close()

    prov1_tok = login_public(pub, "xuonggomhung@example.vn", "provider123")["access_token"]
    prov2_tok = login_public(pub, "vanphuc@example.vn", "provider123")["access_token"]

    # Wrong provider -> 404
    r_other = pub.post(
        "/api/v1/ai/provider/review-reply",
        json={"review_id": rev_id},
        headers=_auth_header(prov2_tok),
    )
    assert r_other.status_code == 404

    # Owner provider -> 200 with 3 suggestions
    r_ok = pub.post(
        "/api/v1/ai/provider/review-reply",
        json={"review_id": rev_id},
        headers=_auth_header(prov1_tok),
    )
    assert r_ok.status_code == 200
    assert len(r_ok.json()["suggestions"]) == 3

    # Upstream 402 & 429 map to 503 AI_UNAVAILABLE
    for code in (402, 429):
        def _fail(_n, _c=code, **_kw):
            raise _make_api_status_error(_c)

        monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda _f=_fail: FakeOpenAIClient(parse_fn=_f))
        r_err = pub.post(
            "/api/v1/ai/provider/review-reply",
            json={"review_id": rev_id},
            headers=_auth_header(prov1_tok),
        )
        assert r_err.status_code == 503
        assert r_err.json()["code"] == "AI_UNAVAILABLE"


# ---------------------------------------------------------------------------
# T3 — Stage 2a: embeddings refresh, semantic search, keyword fallback
# ---------------------------------------------------------------------------


def test_t3_embeddings_search_and_fallback(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    fake_client = FakeOpenAIClient()
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    s = test_env["SessionLocal"]()
    try:
        # Add a draft tour that must NEVER be indexed or returned
        draft_tour = Tour(
            id="tour-draft-hidden",
            provider_id="a0000000-0000-4000-8000-000000000001",
            category_id="gom",
            craft="Gốm",
            title="Tour nháp bí mật làm gốm",
            slug=f"tour-nhap-{uuid.uuid4().hex[:6]}",
            description="Nội dung nháp chưa duyệt về làm gốm",
            price_per_person=150000,
            max_capacity=10,
            duration_minutes=90,
            status="draft",
            is_active=True,
        )
        s.add(draft_tour)
        s.commit()

        # First refresh indexes eligible tours
        n1 = refresh_tour_embeddings(s, limit=50)
        assert n1 > 0
        assert fake_client.embeddings.calls == 1
        assert s.query(TourEmbedding).filter(TourEmbedding.tour_id == "tour-draft-hidden").first() is None

        # Second refresh skips unchanged hashes (0 new embedding calls)
        n2 = refresh_tour_embeddings(s, limit=50)
        assert n2 == 0
        assert fake_client.embeddings.calls == 1

        # run_all_jobs must NOT fail even if AI raises 429
        monkeypatch.setattr(
            ai_client_mod,
            "get_ai_client",
            lambda: FakeOpenAIClient(embed_fail=_make_api_status_error(429)),
        )
        s.add(
            Tour(
                id="tour-pub-new",
                provider_id="a0000000-0000-4000-8000-000000000001",
                category_id="gom",
                craft="Gốm",
                title="Tour gốm mới cần embed",
                slug=f"tour-new-{uuid.uuid4().hex[:6]}",
                description="Mô tả gốm mới",
                price_per_person=200000,
                max_capacity=8,
                duration_minutes=90,
                status="published",
                is_active=True,
            )
        )
        s.commit()
        job_res = run_all_jobs(s)
        assert "tour_embeddings_refreshed" in job_res
        assert job_res["tour_embeddings_refreshed"] == 0
    finally:
        s.close()

    # Semantic search returns public tours only
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)
    r_sem = pub.get("/api/v1/ai/search?q=làm+gốm+men+lam&limit=5")
    assert r_sem.status_code == 200
    sem_body = r_sem.json()
    assert sem_body["mode"] == "semantic"
    returned_ids = [x["tour_id"] for x in sem_body["results"]]
    assert "tour-draft-hidden" not in returned_ids
    assert len(returned_ids) > 0

    # AI error -> graceful keyword fallback (fresh query not in cache)
    monkeypatch.setattr(
        ai_client_mod,
        "get_ai_client",
        lambda: FakeOpenAIClient(embed_fail=_make_api_status_error(402)),
    )
    r_kw = pub.get("/api/v1/ai/search?q=bàn+xoay&limit=5")
    assert r_kw.status_code == 200
    kw_body = r_kw.json()
    assert kw_body["mode"] == "keyword"
    kw_ids = [x["tour_id"] for x in kw_body["results"]]
    assert "b0000000-0000-4000-8000-000000000001" in kw_ids
    assert "tour-draft-hidden" not in kw_ids


# ---------------------------------------------------------------------------
# T4 — Stage 2b: /ai/chat SSE, read-only tools, no PII leak, 4-step cap
# ---------------------------------------------------------------------------


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw.strip().split("\n\n"):
        ev = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((ev, json.loads("\n".join(data_lines))))
    return events


def test_t4_chat_sse_tools_and_pii_isolation(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    # Ensure cust2 has a private booking with distinctive code/PII that cust1 must never see
    s = test_env["SessionLocal"]()
    try:
        slot = s.query(TourSession).filter(TourSession.tour_id == "b0000000-0000-4000-8000-000000000001").first()
        other_booking = Booking(
            id="bk-other-secret",
            code="DSS-SECRET",
            user_id="user-visitor-2",
            session_id=slot.id,
            tour_id=slot.tour_id,
            provider_id="a0000000-0000-4000-8000-000000000001",
            visitor_name="Bí mật Thu Hà",
            visitor_cccd="001199007788",
            visitor_phone="0977112233",
            visitor_email="thuha@example.vn",
            status="confirmed",
            guest_count=2,
            total_price=500000,
            idempotency_key="idem-other-secret",
            request_hash="hash-other",
            hold_expires_at=utc_now() + timedelta(minutes=15),
        )
        s.add(other_booking)
        s.commit()
    finally:
        s.close()

    captured_tool_payloads: list[str] = []

    def fake_create(step: int, **kwargs):
        msgs = kwargs["messages"]
        for m in msgs:
            if m.get("role") == "tool":
                captured_tool_payloads.append(m["content"])

        if step == 1:
            tc1 = SimpleNamespace(
                id="call-1",
                function=SimpleNamespace(name="search_tours", arguments=json.dumps({"query": "gốm"})),
            )
            tc2 = SimpleNamespace(
                id="call-2",
                function=SimpleNamespace(name="get_tour_slots", arguments=json.dumps({"tour_id": "b0000000-0000-4000-8000-000000000001"})),
            )
            tc3 = SimpleNamespace(
                id="call-3",
                function=SimpleNamespace(name="get_refund_policy", arguments="{}"),
            )
            tc4 = SimpleNamespace(
                id="call-4",
                function=SimpleNamespace(name="get_my_bookings", arguments="{}"),
            )
            return SimpleNamespace(
                model="openai/gpt-5-nano",
                usage=_make_usage(100, 30),
                choices=[SimpleNamespace(message=SimpleNamespace(content="", tool_calls=[tc1, tc2, tc3, tc4]))],
            )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(200, 80),
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content="Có tour làm gốm Bát Tràng còn chỗ! Bạn bấm vào thẻ tour để mở BookingForm nhé.",
                        tool_calls=[],
                    )
                )
            ],
        )

    fake_client = FakeOpenAIClient(create_fn=fake_create)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    cust1_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]

    # Reject message > 1000 chars
    r_long = pub.post(
        "/api/v1/ai/chat",
        json={"messages": [{"role": "user", "content": "a" * 1001}]},
        headers=_auth_header(cust1_tok),
    )
    assert r_long.status_code == 422

    # Stream SSE chat
    r_sse = pub.post(
        "/api/v1/ai/chat",
        json={"messages": [{"role": "user", "content": "Có tour gốm nào còn chỗ không?"}]},
        headers=_auth_header(cust1_tok),
    )
    assert r_sse.status_code == 200
    assert "text/event-stream" in r_sse.headers["content-type"]
    events = _parse_sse(r_sse.text)
    names = [e[0] for e in events]
    assert "token" in names
    assert "tour_cards" in names
    assert "done" in names

    cards_ev = next(p for e, p in events if e == "tour_cards")
    assert any(c["tour_id"] == "b0000000-0000-4000-8000-000000000001" for c in cards_ev["cards"])

    joined_tools = "\n".join(captured_tool_payloads)
    assert "DSS-SECRET" not in joined_tools
    assert "001199007788" not in joined_tools
    assert "001201012345" not in joined_tools
    assert "0901234567" not in joined_tools
    assert "minhanh@example.vn" not in joined_tools

    # Sync fallback (?stream=false)
    fake_sync = FakeOpenAIClient(create_fn=fake_create)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_sync)
    r_sync = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={"messages": [{"role": "user", "content": "Tóm tắt giúp tôi"}]},
        headers=_auth_header(cust1_tok),
    )
    assert r_sync.status_code == 200
    assert "reply" in r_sync.json()
    assert "tour_cards" in r_sync.json()


def test_t4_chat_stops_after_4_tool_steps(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    def always_tool(_step: int, **kwargs):
        if kwargs.get("stream"):
            return iter(
                [
                    SimpleNamespace(
                        model="openai/gpt-5-nano",
                        usage=None,
                        choices=[SimpleNamespace(delta=SimpleNamespace(content="Đã đạt giới hạn bước tra cứu."))],
                    ),
                    SimpleNamespace(
                        model="openai/gpt-5-nano",
                        usage=_make_usage(50, 20),
                        choices=[],
                    ),
                ]
            )
        tc = SimpleNamespace(
            id=f"loop-{_step}",
            function=SimpleNamespace(name="get_refund_policy", arguments="{}"),
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(40, 10),
            choices=[SimpleNamespace(message=SimpleNamespace(content="", tool_calls=[tc]))],
        )

    fake_client = FakeOpenAIClient(create_fn=always_tool)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]
    r = pub.post(
        "/api/v1/ai/chat",
        json={"messages": [{"role": "user", "content": "Kiểm tra giúp tôi"}]},
        headers=_auth_header(cust_tok),
    )
    assert r.status_code == 200
    # Exactly 4 tool-loop calls + 1 final forced text stream call = 5
    assert fake_client.chat.completions.create_calls == 5
    events = _parse_sse(r.text)
    assert any(e == "token" and "giới hạn" in p["text"] for e, p in events)


# ---------------------------------------------------------------------------
# T5 — Stage 3: review summary cache + passport recommendations (0 LLM tokens)
# ---------------------------------------------------------------------------


def test_t5_review_summary_cache_and_recommendations(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    def fake_parse(_n, **_kwargs):
        parsed = ReviewSummaryPayload(
            summary="Du khách khen nghệ nhân tận tình và trải nghiệm thực tế vui vẻ.",
            pros=["Nghệ nhân nhiệt tình", "Sản phẩm đẹp"],
            notes=["Nên đến sớm 10 phút"],
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(150, 60),
            choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed, content=""))],
        )

    fake_client = FakeOpenAIClient(parse_fn=fake_parse)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    tour_id = "b0000000-0000-4000-8000-000000000001"
    s = test_env["SessionLocal"]()
    try:
        existing_revs = s.query(Review).filter(Review.tour_id == tour_id).all()
        slot = s.query(TourSession).filter(TourSession.tour_id == tour_id).first()
        # Ensure we start with <3 reviews first on a separate tour (tour 4 or 3)
        tour_few = "b0000000-0000-4000-8000-000000000002"
        few_cnt = s.query(Review).filter(Review.tour_id == tour_few).count()
        assert few_cnt < 3

        # Top up tour_id to at least 3 reviews if needed
        needed = max(0, 3 - len(existing_revs))
        for i in range(needed):
            bk = Booking(
                id=f"bk-rev-{i}-{uuid.uuid4().hex[:6]}",
                code=f"DSS-R{i}{uuid.uuid4().hex[:4].upper()}",
                user_id="user-visitor-1",
                session_id=slot.id,
                tour_id=tour_id,
                provider_id="a0000000-0000-4000-8000-000000000001",
                visitor_name="Minh Anh",
                visitor_cccd="001201012345",
                visitor_phone="0901234567",
                status="completed",
                guest_count=1,
                total_price=250000,
                idempotency_key=f"idem-rev-{uuid.uuid4().hex[:8]}",
                request_hash="h",
                hold_expires_at=utc_now() + timedelta(minutes=15),
            )
            s.add(bk)
            s.flush()
            s.add(
                Review(
                    id=f"rev-extra-{uuid.uuid4().hex[:8]}",
                    booking_id=bk.id,
                    tour_id=tour_id,
                    provider_id=bk.provider_id,
                    user_id="user-visitor-1",
                    visitor_name="Minh Anh",
                    rating=5,
                    comment="Rất thích buổi học gốm!",
                )
            )
        s.commit()
    finally:
        s.close()

    # < 3 reviews -> available=False, 0 LLM calls
    r_few = pub.get("/api/v1/ai/tours/b0000000-0000-4000-8000-000000000002/review-summary")
    assert r_few.status_code == 200
    assert r_few.json()["available"] is False
    assert fake_client.chat.completions.parse_calls == 0

    # >= 3 reviews -> generates once, second call served from cache
    r1 = pub.get(f"/api/v1/ai/tours/{tour_id}/review-summary")
    assert r1.status_code == 200
    assert r1.json()["available"] is True
    assert r1.json()["cached"] is False
    assert fake_client.chat.completions.parse_calls == 1

    r2 = pub.get(f"/api/v1/ai/tours/{tour_id}/review-summary")
    assert r2.status_code == 200
    assert r2.json()["cached"] is True
    assert fake_client.chat.completions.parse_calls == 1

    # Add 1 more review -> invalidates cache key (count changed) and recomputes
    s = test_env["SessionLocal"]()
    try:
        slot = s.query(TourSession).filter(TourSession.tour_id == tour_id).first()
        bk = Booking(
            id=f"bk-rev-new-{uuid.uuid4().hex[:6]}",
            code=f"DSS-N{uuid.uuid4().hex[:5].upper()}",
            user_id="user-visitor-2",
            session_id=slot.id,
            tour_id=tour_id,
            provider_id="a0000000-0000-4000-8000-000000000001",
            visitor_name="Thu Hà",
            visitor_cccd="001199007788",
            visitor_phone="0977112233",
            status="completed",
            guest_count=1,
            total_price=250000,
            idempotency_key=f"idem-revn-{uuid.uuid4().hex[:8]}",
            request_hash="h",
            hold_expires_at=utc_now() + timedelta(minutes=15),
        )
        s.add(bk)
        s.flush()
        s.add(
            Review(
                id=f"rev-new-{uuid.uuid4().hex[:8]}",
                booking_id=bk.id,
                tour_id=tour_id,
                provider_id=bk.provider_id,
                user_id="user-visitor-2",
                visitor_name="Thu Hà",
                rating=5,
                comment="Trải nghiệm rất tuyệt vời!",
            )
        )
        s.commit()
    finally:
        s.close()

    r3 = pub.get(f"/api/v1/ai/tours/{tour_id}/review-summary")
    assert r3.status_code == 200
    assert r3.json()["cached"] is False
    assert fake_client.chat.completions.parse_calls == 2

    # Passport recommendations: 0 LLM calls, uses averaged vectors
    s = test_env["SessionLocal"]()
    try:
        vector_store.upsert(s, tour_id="b0000000-0000-4000-8000-000000000001", model="openai/text-embedding-3-small", content_hash="h1", vector=[1.0, 0.0, 0.0, 0.0])
        vector_store.upsert(s, tour_id="b0000000-0000-4000-8000-000000000002", model="openai/text-embedding-3-small", content_hash="h2", vector=[0.9, 0.1, 0.0, 0.0])
        vector_store.upsert(s, tour_id="b0000000-0000-4000-8000-000000000003", model="openai/text-embedding-3-small", content_hash="h3", vector=[0.0, 0.0, 0.0, 1.0])
        # Ensure customer 2 has a stamp on tour 1 only
        s.query(PassportStamp).filter(PassportStamp.user_id == "user-visitor-2").delete()
        slot = s.query(TourSession).filter(TourSession.tour_id == tour_id).first()
        bk_st = Booking(
            id=f"bk-st-{uuid.uuid4().hex[:6]}",
            code=f"DSS-S{uuid.uuid4().hex[:5].upper()}",
            user_id="user-visitor-2",
            session_id=slot.id,
            tour_id=tour_id,
            provider_id="a0000000-0000-4000-8000-000000000001",
            visitor_name="Thu Hà",
            visitor_cccd="001199007788",
            visitor_phone="0977112233",
            status="completed",
            guest_count=1,
            total_price=250000,
            idempotency_key=f"idem-st-{uuid.uuid4().hex[:8]}",
            request_hash="h",
            hold_expires_at=utc_now() + timedelta(minutes=15),
        )
        s.add(bk_st)
        s.flush()
        s.add(
            PassportStamp(
                id=f"st-{uuid.uuid4().hex[:8]}",
                user_id="user-visitor-2",
                provider_id=bk_st.provider_id,
                tour_id=tour_id,
                booking_id=bk_st.id,
                title="Bát Tràng",
                village="Xưởng gốm Hùng",
                craft="Gốm",
            )
        )
        s.commit()
    finally:
        s.close()

    cust2_tok = login_public(pub, "thuha@example.vn", "password123")["access_token"]
    r_rec = pub.get("/api/v1/ai/recommendations?limit=2", headers=_auth_header(cust2_tok))
    assert r_rec.status_code == 200
    rec_ids = r_rec.json()["tour_ids"]
    assert tour_id not in rec_ids
    assert rec_ids[0] == "b0000000-0000-4000-8000-000000000002"
    assert fake_client.chat.completions.parse_calls == 2  # still 2 — zero LLM tokens used


# ---------------------------------------------------------------------------
# T6 — Stage 4: Admin AI usage stats & moderation hints
# ---------------------------------------------------------------------------


def test_t6_admin_ai_usage_and_moderation_hints(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    adm = test_env["admin"]

    def fake_parse(_n, **_kwargs):
        parsed = TourModerationHints(
            summary="Nội dung rõ ràng, đầy đủ thông tin cơ bản.",
            risk_level="low",
            warnings=["Chưa ghi rõ chính sách cho trẻ em"],
            suggestions=["Bổ sung độ tuổi khuyến nghị"],
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(180, 70),
            choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed, content=""))],
        )

    fake_client = FakeOpenAIClient(parse_fn=fake_parse)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)

    # Unauthenticated -> 401
    assert adm.get("/api/v1/admin/ai/usage").status_code == 401

    adm_tok = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    r_usage = adm.get("/api/v1/admin/ai/usage?days=7", headers=_auth_header(adm_tok))
    assert r_usage.status_code == 200
    u_body = r_usage.json()
    assert u_body["ai_enabled"] is True
    assert u_body["days"] == 7
    assert "by_day" in u_body and "by_feature" in u_body

    # AI moderation hint does NOT mutate tour status
    tour_id = "b0000000-0000-4000-8000-000000000001"
    s = test_env["SessionLocal"]()
    try:
        before_status = s.query(Tour).filter(Tour.id == tour_id).one().status
    finally:
        s.close()

    r_rev = adm.post(f"/api/v1/admin/tours/{tour_id}/ai-review", headers=_auth_header(adm_tok))
    assert r_rev.status_code == 200, r_rev.text
    assert r_rev.json()["risk_level"] == "low"
    assert len(r_rev.json()["warnings"]) == 1

    s = test_env["SessionLocal"]()
    try:
        after_status = s.query(Tour).filter(Tour.id == tour_id).one().status
        assert after_status == before_status
    finally:
        s.close()


def test_embeddings_forward_dimensions_and_run_jobs_reports_pgvector(test_env, monkeypatch):
    from types import SimpleNamespace as _NS
    from src import main_api
    from src.ai import models as ai_models

    _enable_ai(monkeypatch, AI_EMBED_DIM="1536")
    captured_kwargs: dict = {}

    class _DimCaptureEmbeddings:
        def create(self, **kwargs):
            captured_kwargs.update(kwargs)
            return SimpleNamespace(
                model=kwargs["model"],
                data=[SimpleNamespace(index=0, embedding=[0.1, 0.2, 0.3, 0.4])],
                usage=_make_usage(10, 0),
            )

    monkeypatch.setattr(
        ai_client_mod,
        "get_ai_client",
        lambda: SimpleNamespace(embeddings=_DimCaptureEmbeddings()),
    )

    s = test_env["SessionLocal"]()
    try:
        vecs = ai_client_mod.call_embeddings(s, feature="search", user_id=None, inputs=["gốm"])
        assert len(vecs) == 1
        assert captured_kwargs.get("dimensions") == 1536
    finally:
        s.close()

    # Verify /internal/run-jobs invokes ensure_ai_schema and reports pgvector_enabled
    called = {"count": 0}
    real_ensure = ai_models.ensure_ai_schema

    def _spy(eng):
        called["count"] += 1
        return real_ensure(eng)

    monkeypatch.setattr(main_api, "ensure_ai_schema", _spy)
    stub = _NS(
        JOBS_SECRET="j" * 32,
        SERVERLESS=True,
        PUBLIC_WEB_URL="http://localhost:3000",
        UPLOADS_DIR="uploads",
    )
    monkeypatch.setattr(main_api, "get_settings", lambda: stub)
    res = test_env["public"].post("/internal/run-jobs", headers={"X-Jobs-Secret": "j" * 32})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "ok"
    assert "pgvector_enabled" in body
    assert body["pgvector_enabled"] is False  # SQLite test env
    assert called["count"] == 1


def test_chat_preserves_extra_content_and_omits_empty_assistant_content(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    seen_calls: list[list[dict]] = []

    def fake_create(step: int, **kwargs):
        seen_calls.append(json.loads(json.dumps(kwargs["messages"])))
        if step == 1:
            tc = SimpleNamespace(
                id="call-sig-1",
                type="function",
                function=SimpleNamespace(name="get_refund_policy", arguments="{}"),
                extra_content={"google": {"thought_signature": "sig-abc-123"}},
            )
            return SimpleNamespace(
                model="gemini-3.1-flash-lite",
                usage=_make_usage(80, 20),
                choices=[SimpleNamespace(message=SimpleNamespace(content="", tool_calls=[tc]))],
            )
        return SimpleNamespace(
            model="gemini-3.1-flash-lite",
            usage=_make_usage(120, 40),
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="Hoàn 100% trước >= 48 giờ.", tool_calls=[])
                )
            ],
        )

    fake_client = FakeOpenAIClient(create_fn=fake_create)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)
    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]
    res = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={"messages": [{"role": "user", "content": "Chính sách hoàn tiền thế nào?"}]},
        headers=_auth_header(cust_tok),
    )
    assert res.status_code == 200, res.text
    assert "48 giờ" in res.json()["reply"]
    assert len(seen_calls) == 2

    assistant_msg = next(m for m in seen_calls[1] if m["role"] == "assistant")
    assert "content" not in assistant_msg
    assert assistant_msg["tool_calls"][0]["extra_content"] == {
        "google": {"thought_signature": "sig-abc-123"}
    }


def test_chat_sse_emits_error_event_on_upstream_400(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    def fail_400(_step: int, **_kwargs):
        raise _make_api_status_error(400)

    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: FakeOpenAIClient(create_fn=fail_400))
    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]
    res = pub.post(
        "/api/v1/ai/chat",
        json={"messages": [{"role": "user", "content": "Xin chào"}]},
        headers=_auth_header(cust_tok),
    )
    assert res.status_code == 200
    events = _parse_sse(res.text)
    assert any(ev == "error" and payload.get("code") == "AI_UNAVAILABLE" for ev, payload in events)


def test_chat_accepts_empty_or_long_assistant_history_but_rejects_bad_user_msg(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    captured_msgs: list[dict] = []

    def fake_create(_step: int, **kwargs):
        captured_msgs.extend(kwargs["messages"])
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(50, 20),
            choices=[
                SimpleNamespace(message=SimpleNamespace(content="Mình hỗ trợ được bạn!", tool_calls=[]))
            ],
        )

    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: FakeOpenAIClient(create_fn=fake_create))
    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]

    # Empty and >1000-char assistant history messages should succeed (200) and empty ones skipped
    res_ok = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={
            "messages": [
                {"role": "user", "content": "Xin chào"},
                {"role": "assistant", "content": ""},
                {"role": "user", "content": "Tiếp tục"},
                {"role": "assistant", "content": "x" * 1800},
                {"role": "user", "content": "Cảm ơn"},
            ]
        },
        headers=_auth_header(cust_tok),
    )
    assert res_ok.status_code == 200, res_ok.text
    assert not any(m["role"] == "assistant" and not m["content"].strip() for m in captured_msgs)

    # Empty or whitespace user message -> 422
    res_empty_user = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={"messages": [{"role": "user", "content": "   "}]},
        headers=_auth_header(cust_tok),
    )
    assert res_empty_user.status_code == 422

    # >1000 char user message -> 422
    res_long_user = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={"messages": [{"role": "user", "content": "a" * 1001}]},
        headers=_auth_header(cust_tok),
    )
    assert res_long_user.status_code == 422


def test_semantic_search_falls_back_to_keyword_on_embedding_400(test_env, monkeypatch):
    _enable_ai(monkeypatch)
    pub = test_env["public"]

    monkeypatch.setattr(
        ai_client_mod,
        "get_ai_client",
        lambda: FakeOpenAIClient(embed_fail=_make_api_status_error(400)),
    )
    res = pub.get("/api/v1/ai/search?q=làm+gốm&limit=5")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["mode"] == "keyword"
    assert len(body["results"]) > 0


def test_chat_strips_leaked_tour_card_xml_in_sync_sse_stream_and_history(test_env, monkeypatch):
    from src.ai.chat_service import strip_leaked_markup

    _enable_ai(monkeypatch)
    pub = test_env["public"]

    # Unit check: strips <tour_card> XML & fenced card JSON while keeping comparisons like "< 24 giờ"
    sample = (
        "Bạn có thể xem tại thẻ dưới đây (hủy < 24 giờ không hoàn tiền, <24h = 0%):\n\n"
        "<tour_card>\n"
        "  <tour_id>99147b84-679e-4040-a784-faf1051db65e</tour_id>\n"
        "  <title>Thiết kế nón lá</title>\n"
        "  <price>200,000 VND</price>\n"
        "</tour_card>\n"
    )
    cleaned = strip_leaked_markup(sample)
    assert "<tour_card" not in cleaned
    assert "<tour_id" not in cleaned
    assert "99147b84-679e-4040-a784-faf1051db65e" not in cleaned
    assert "< 24 giờ" in cleaned
    assert "<24h = 0%" in cleaned

    # Cross-fence safety: a harmless code fence + Vietnamese text before a leaked fence stays intact
    multi_fence = (
        "Ví dụ mã đơn:\n```\nDSS-123456\n```\n"
        "Bạn có thể xem lịch còn trống ở thẻ bên dưới.\n"
        "```json\n{\"tour_id\": \"99147b84-679e-4040-a784-faf1051db65e\"}\n```"
    )
    cleaned_multi = strip_leaked_markup(multi_fence)
    assert "DSS-123456" in cleaned_multi
    assert "Bạn có thể xem lịch còn trống ở thẻ bên dưới." in cleaned_multi
    assert "tour_id" not in cleaned_multi

    # SSE streaming mode (tool-loop capped -> stream=True with XML split across chunks)
    captured_history: list[dict] = []

    def fake_create(step: int, **kwargs):
        if step == 1:
            captured_history.extend(kwargs["messages"])
        if kwargs.get("stream"):
            pieces = [
                "Bạn xem thông tin (hủy < 24 giờ hoàn 0%) tại thẻ dưới đây:\n\n<to",
                "ur_card>\n  <tour_id>99147b84-679e-4040-a784-faf1051db65e</tour_id>\n",
                "  <title>Thiết kế nón lá</title>\n</tour_",
                "card>\nChúc bạn có trải nghiệm vui vẻ!",
            ]
            chunks = [
                SimpleNamespace(
                    model="openai/gpt-5-nano",
                    usage=None,
                    choices=[SimpleNamespace(delta=SimpleNamespace(content=p))],
                )
                for p in pieces
            ]
            chunks.append(
                SimpleNamespace(
                    model="openai/gpt-5-nano",
                    usage=_make_usage(40, 20),
                    choices=[],
                )
            )
            return iter(chunks)
        tc = SimpleNamespace(
            id=f"tc-{step}",
            function=SimpleNamespace(name="search_tours", arguments=json.dumps({"query": "nón lá"})),
        )
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(40, 10),
            choices=[SimpleNamespace(message=SimpleNamespace(content="", tool_calls=[tc]))],
        )

    fake_client = FakeOpenAIClient(create_fn=fake_create)
    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: fake_client)
    cust_tok = login_public(pub, "minhanh@example.vn", "password123")["access_token"]

    res = pub.post(
        "/api/v1/ai/chat",
        json={
            "messages": [
                {"role": "user", "content": "Tìm tour nón lá"},
                {
                    "role": "assistant",
                    "content": "Gợi ý:\n<tour_card><tour_id>old-uuid</tour_id></tour_card>",
                },
                {"role": "user", "content": "Xem chi tiết"},
            ]
        },
        headers=_auth_header(cust_tok),
    )
    assert res.status_code == 200, res.text
    events = _parse_sse(res.text)
    streamed_text = "".join(p["text"] for ev, p in events if ev == "token")
    assert "<tour_card" not in streamed_text
    assert "<tour_id" not in streamed_text
    assert "99147b84-679e-4040-a784-faf1051db65e" not in streamed_text
    assert "< 24 giờ" in streamed_text
    assert "Chúc bạn có trải nghiệm vui vẻ!" in streamed_text
    # Polluted assistant history must have been sanitized before sending to LLM
    hist_assistant = [m["content"] for m in captured_history if m.get("role") == "assistant"]
    assert hist_assistant and "<tour_card" not in hist_assistant[0] and "old-uuid" not in hist_assistant[0]

    # Sync mode when model emits ONLY leaked <tour_card> -> falls back to friendly message
    def fake_only_xml(_step: int, **_kwargs):
        return SimpleNamespace(
            model="openai/gpt-5-nano",
            usage=_make_usage(30, 15),
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content="<tour_card><tour_id>99147b84-679e-4040-a784-faf1051db65e</tour_id></tour_card>",
                        tool_calls=[],
                    )
                )
            ],
        )

    monkeypatch.setattr(ai_client_mod, "get_ai_client", lambda: FakeOpenAIClient(create_fn=fake_only_xml))
    res_sync = pub.post(
        "/api/v1/ai/chat?stream=false",
        json={"messages": [{"role": "user", "content": "Gợi ý tour"}]},
        headers=_auth_header(cust_tok),
    )
    assert res_sync.status_code == 200, res_sync.text
    reply = res_sync.json()["reply"]
    assert "<tour_card" not in reply
    assert len(reply.strip()) > 0


def test_call_embeddings_handles_null_index_items(test_env, monkeypatch):
    """Gemini OpenAI-compatible embedding API may return index=None; sorting must preserve order instead of raising TypeError."""
    _enable_ai(monkeypatch)

    class _NullIndexEmbeddings:
        def create(self, **kwargs):
            return SimpleNamespace(
                model="gemini-embedding-001",
                usage=_make_usage(12, 0),
                data=[
                    SimpleNamespace(index=None, embedding=[0.1, 0.2]),
                    SimpleNamespace(index=0, embedding=[0.3, 0.4]),
                    SimpleNamespace(index=None, embedding=[0.5, 0.6]),
                ],
            )

    monkeypatch.setattr(
        ai_client_mod,
        "get_ai_client",
        lambda: SimpleNamespace(embeddings=_NullIndexEmbeddings()),
    )

    with test_env["SessionLocal"]() as db:
        vectors = ai_client_mod.call_embeddings(
            db,
            feature="tour_embeddings",
            user_id=None,
            inputs=["a", "b", "c"],
        )
    assert len(vectors) == 3
    assert vectors[0] == [0.1, 0.2]
    assert vectors[1] == [0.3, 0.4]
    assert vectors[2] == [0.5, 0.6]
