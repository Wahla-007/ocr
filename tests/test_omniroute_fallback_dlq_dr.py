"""Comprehensive tests for OmniRoute routing, Gemini fallback + alerts, Worker DLQ, and DR Watchdog."""

import json
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from app.db.models import Base, Job
from app.services.email import EmailService, redact_sensitive
from arq import Retry
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from worker.dlq import dlq_depth, list_dlq, replay_dlq_job
from worker.pipeline.escalation import EscalationPolicy
from worker.pipeline.understand import understand_document_vision
from worker.tasks import process_document_job

from providers.base import RasterPage, VisionResult
from providers.llm.factory import get_llm_provider, is_gemini_fallback_enabled
from providers.llm.omniroute import ClassificationPayload
from providers.llm.omniroute_llm import FallbackLLMProvider


def _sample_page() -> RasterPage:
    return RasterPage(
        page_number=1,
        width_px=800,
        height_px=1000,
        image_bytes=b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9",
        mime_type="image/jpeg",
    )


class FakeRedis:
    """Minimal async Redis test double supporting List, Hash, Stream, and Pipeline."""

    def __init__(self):
        self.lists: dict[str, list[str]] = {}
        self.hashes: dict[str, dict[str, str]] = {}
        self.streams: dict[str, list[tuple[str, dict[str, str]]]] = {}

    def pipeline(self):
        return FakeRedisPipeline(self)

    async def lpush(self, key: str, value: str):
        self.lists.setdefault(key, []).insert(0, value)

    async def ltrim(self, key: str, start: int, end: int):
        items = self.lists.get(key, [])
        self.lists[key] = items[start : end + 1]

    async def hset(self, key: str, field: str, value: str):
        self.hashes.setdefault(key, {})[field] = value

    async def hget(self, key: str, field: str):
        return self.hashes.get(key, {}).get(field)

    async def hgetall(self, key: str):
        return dict(self.hashes.get(key, {}))

    async def hdel(self, key: str, field: str):
        return 1 if self.hashes.get(key, {}).pop(field, None) is not None else 0

    async def hlen(self, key: str):
        return len(self.hashes.get(key, {}))

    async def xadd(self, key: str, fields: dict[str, str], maxlen: int = 5000, approximate: bool = True):
        seq = f"{len(self.streams.get(key, [])) + 1}-0"
        self.streams.setdefault(key, []).append((seq, dict(fields)))
        return seq

    async def publish(self, channel: str, msg: str):
        return 1

    async def aclose(self):
        return None


class FakeRedisPipeline:
    def __init__(self, redis_obj: FakeRedis):
        self.r = redis_obj
        self.ops: list[tuple[str, tuple, dict]] = []

    def lpush(self, *args, **kwargs):
        self.ops.append(("lpush", args, kwargs))
        return self

    def ltrim(self, *args, **kwargs):
        self.ops.append(("ltrim", args, kwargs))
        return self

    def hset(self, *args, **kwargs):
        self.ops.append(("hset", args, kwargs))
        return self

    def xadd(self, *args, **kwargs):
        self.ops.append(("xadd", args, kwargs))
        return self

    async def execute(self):
        res = []
        for method, args, kwargs in self.ops:
            res.append(await getattr(self.r, method)(*args, **kwargs))
        self.ops.clear()
        return res


def test_secret_redaction_masks_tokens_and_keys():
    raw = (
        "Failed with key=AIzaSyDummyKey12345678901234567890 and "
        "Authorization: Bearer sk-abc123456789xyz and ocr_live_secret_token_999"
    )
    sanitized = redact_sensitive(raw)
    assert "AIzaSyDummyKey" not in sanitized
    assert "sk-abc123456789xyz" not in sanitized
    assert "ocr_live_secret_token_999" not in sanitized
    assert "[REDACTED]" in sanitized


@pytest.mark.asyncio
async def test_send_ops_alert_email_redacts_and_delivers(monkeypatch):
    from app.services import email as email_mod

    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_mod.settings, "SMTP_USER", "ops@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PASSWORD", "pw")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_EMAIL", "ops@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(email_mod.settings, "ALERT_EMAIL", "abdulrehmanwahla845@gmail.com")
    monkeypatch.setattr(email_mod.settings, "OPS_ALERT_ENABLED", True)

    mock_server = MagicMock()
    mock_smtp_cls = MagicMock()
    mock_smtp_cls.return_value.__enter__.return_value = mock_server

    with patch("app.services.email.smtplib.SMTP", mock_smtp_cls):
        ok = await EmailService.send_ops_alert_email(
            event_type="OMNIROUTE_FAILED_GEMINI_FALLBACK_USED",
            summary="Failover with AIzaSySuperSecretKeyValue1234567890123",
            details={"Key": "sk-supersecretworkerkey999", "Stage": "vision_pipeline"},
        )

    assert ok is True
    sent_msg = mock_server.send_message.call_args[0][0]
    assert sent_msg["To"] == "abdulrehmanwahla845@gmail.com"
    assert sent_msg["Subject"] == "[OpenOCR Alert] OMNIROUTE_FAILED_GEMINI_FALLBACK_USED"
    body_text = sent_msg.get_body(preferencelist=("plain",)).get_content()
    assert "AIzaSySuperSecretKeyValue" not in body_text
    assert "sk-supersecretworkerkey999" not in body_text
    assert "[REDACTED]" in body_text


@pytest.mark.asyncio
async def test_llm_provider_omniroute_primary_and_gemini_fallback(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "omniroute")
    monkeypatch.setenv("PROVIDER", "omniroute")
    monkeypatch.setenv("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1")
    monkeypatch.setenv("OMNIROUTE_API_KEY", "sk-test-worker")
    monkeypatch.setenv("OMNIROUTE_TEXT_MODEL", "openocr-text")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyFakeTestKey12345678901234567890")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("OMNIROUTE_FALLBACK_TO_GEMINI", "true")

    assert is_gemini_fallback_enabled() is True
    provider = get_llm_provider("omniroute")
    assert isinstance(provider, FallbackLLMProvider)

    calls: list[str] = []
    omni_status = {"code": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        calls.append(url)
        if url.startswith("http://127.0.0.1:20128/v1/chat/completions"):
            if omni_status["code"] != 200:
                return httpx.Response(omni_status["code"], text="OmniRoute Down")
            return httpx.Response(
                200,
                json={
                    "model": "deepseek-v4.1-flash-free",
                    "choices": [
                        {"message": {"content": json.dumps({"doc_type": "invoice", "confidence": 0.98})}}
                    ],
                },
            )
        if "generativelanguage.googleapis.com" in url:
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [{"text": json.dumps({"doc_type": "receipt", "confidence": 0.9})}]
                            }
                        }
                    ]
                },
            )
        raise AssertionError(f"Unexpected HTTP call to {url}")

    transport = httpx.MockTransport(handler)
    orig_async_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        kwargs["transport"] = transport
        return orig_async_client(*args, **kwargs)

    alert_mock = AsyncMock(return_value=True)
    with (
        patch("httpx.AsyncClient", side_effect=client_factory),
        patch("providers.llm.omniroute_llm.notify_omniroute_fallback", alert_mock),
    ):
        # 1. Healthy OmniRoute path: Gemini must NOT be called and no alert dispatched
        cls_res = await provider.classify("INVOICE #100")
        assert cls_res.doc_type == "invoice"
        assert not any("generativelanguage.googleapis.com" in c for c in calls)
        assert alert_mock.await_count == 0

        # 2. Failed OmniRoute path: Gemini fallback must run AND email alert must fire
        omni_status["code"] = 503
        cls_fb = await provider.classify("STORE RECEIPT")
        assert cls_fb.doc_type == "receipt"
        assert any("generativelanguage.googleapis.com" in c for c in calls)
        assert alert_mock.await_count == 1


@pytest.mark.asyncio
async def test_vision_pipeline_gemini_fallback_and_email_alert(monkeypatch):
    monkeypatch.setenv("PROVIDER", "omniroute")
    monkeypatch.setenv("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1")
    monkeypatch.setenv("OMNIROUTE_API_KEY", "sk-test-worker")
    monkeypatch.setenv("OMNIROUTE_MODEL_CHAIN", "openocr-vision")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyFakeTestKey12345678901234567890")
    monkeypatch.setenv("OMNIROUTE_FALLBACK_TO_GEMINI", "true")
    monkeypatch.setenv("OMNIROUTE_FALLBACK_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/")
    monkeypatch.setenv("OMNIROUTE_FALLBACK_MODEL_CHAIN", "gemini-2.5-flash")

    classify_payload = json.dumps(
        {"category": "financial", "doc_type": "receipt", "country_code": "US", "confidence": 0.96}
    )
    extract_payload = json.dumps(
        {
            "fields": {
                "merchant_name": "Cafe Test",
                "total_amount": 18.5,
                "currency": "USD",
            },
            "boxes": [],
        }
    )

    omni_attempts = {"count": 0}
    gemini_calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.startswith("http://127.0.0.1:20128/v1/chat/completions"):
            omni_attempts["count"] += 1
            raise httpx.ConnectError("Connection refused", request=request)
        if "generativelanguage.googleapis.com/v1beta/openai/chat/completions" in url:
            gemini_calls["count"] += 1
            payload = classify_payload if gemini_calls["count"] == 1 else extract_payload
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": payload}}],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 25},
                },
            )
        raise AssertionError(f"Unexpected HTTP call to {url}")

    import providers.llm.omniroute as omniroute_mod

    orig_async_openai = omniroute_mod.AsyncOpenAI
    transport = httpx.MockTransport(handler)

    def openai_factory(*args, **kwargs):
        kwargs["http_client"] = httpx.AsyncClient(transport=transport)
        return orig_async_openai(*args, **kwargs)

    alert_mock = AsyncMock(return_value=True)
    with (
        patch.object(omniroute_mod, "AsyncOpenAI", side_effect=openai_factory),
        patch("providers.llm.alerts.notify_omniroute_fallback", alert_mock),
    ):
        doc_type, enriched_fields, vision_result, _, _ = await understand_document_vision(
            pages=[_sample_page()],
            schema_type="auto",
            escalation_policy=EscalationPolicy(chain=["openocr-vision"], max_attempts=1),
        )

    assert omni_attempts["count"] >= 1
    assert gemini_calls["count"] == 2
    assert doc_type == "receipt"
    assert vision_result.model == "gemini-2.5-flash"
    assert any(f["key"] == "merchant_name" and f["value"] == "Cafe Test" for f in enriched_fields)
    assert alert_mock.await_count == 1
    assert alert_mock.call_args.kwargs["fallback_model"] == "gemini-2.5-flash"


@pytest.mark.asyncio
async def test_dlq_push_list_replay_and_worker_retries():
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        echo=False,
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    import worker.tasks

    orig_session_local = worker.tasks.WorkerSessionLocal
    worker.tasks.WorkerSessionLocal = session_factory
    fake_redis = FakeRedis()

    try:
        async with session_factory() as session:
            session.add(
                Job(
                    id="job_dlq_1",
                    user_id="user_1",
                    status="queued",
                    file_key="uploads/fail.pdf",
                    file_hash="hash_dlq_1",
                    mime="application/pdf",
                    size_bytes=500,
                    pages=1,
                    cached=False,
                )
            )
            await session.commit()

        alert_mock = AsyncMock(return_value=True)
        with (
            patch("worker.dlq.notify_ops_event", alert_mock),
            patch("worker.tasks.storage.download_bytes", side_effect=RuntimeError("S3 unreachable sk-secret123")),
        ):
            # Attempt 1 inside ARQ -> should raise Retry
            with pytest.raises(Retry):
                await process_document_job({"job_id": "arq1", "job_try": 1, "redis": fake_redis}, "job_dlq_1")
            assert await dlq_depth(fake_redis) == 0

            # Final attempt inside ARQ -> should mark DEAD_LETTERED, push to DLQ, and email alert
            res = await process_document_job({"job_id": "arq1", "job_try": 3, "redis": fake_redis}, "job_dlq_1")
            assert res["status"] == "failed"
            assert res["dead_lettered"] is True

        assert await dlq_depth(fake_redis) == 1
        entries = await list_dlq(redis_client=fake_redis)
        assert len(entries) == 1
        assert entries[0].job_id == "job_dlq_1"
        assert "sk-secret123" not in entries[0].error_message
        assert "[REDACTED]" in entries[0].error_message
        assert alert_mock.await_count == 1
        assert alert_mock.call_args.kwargs["event_type"] == "JOB_DEAD_LETTERED"

        # Replay job from DLQ back into queue
        enqueued: list[str] = []

        async def fake_enqueue(jid: str):
            enqueued.append(jid)

        ok = await replay_dlq_job(
            "job_dlq_1",
            redis_client=fake_redis,
            session_factory=session_factory,
            enqueue_fn=fake_enqueue,
        )
        assert ok is True
        assert enqueued == ["job_dlq_1"]
        assert await dlq_depth(fake_redis) == 0

        async with session_factory() as session:
            replayed_job = (await session.execute(select(Job).where(Job.id == "job_dlq_1"))).scalars().first()
            assert replayed_job.status == "queued"
            assert replayed_job.error_code is None
    finally:
        worker.tasks.WorkerSessionLocal = orig_session_local
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)


@pytest.mark.asyncio
async def test_dr_watchdog_detects_restarts_and_backup(tmp_path: Path):
    import scripts.dr_watchdog as dr

    state_file = tmp_path / "dr_state.json"
    alert_mock = AsyncMock(return_value=True)

    probes_down = {
        "omniroute_api": {"ok": False, "detail": "ConnectError"},
        "opencode_relay": {"ok": True, "detail": "HTTP 200"},
        "openocr_api_health": {"ok": True, "detail": "HTTP 200"},
        "openocr_web": {"ok": True, "detail": "HTTP 200"},
    }
    probes_up = {
        "omniroute_api": {"ok": True, "detail": "HTTP 200"},
        "opencode_relay": {"ok": True, "detail": "HTTP 200"},
        "openocr_api_health": {"ok": True, "detail": "HTTP 200"},
        "openocr_web": {"ok": True, "detail": "HTTP 200"},
    }

    with (
        patch.object(dr, "check_probes", side_effect=[probes_down, probes_up]),
        patch.object(dr, "_is_unit_active", side_effect=lambda u: (u != "omniroute", "inactive" if u == "omniroute" else "active")),
        patch.object(dr, "_restart_unit", return_value=(True, "post-restart state=active")) as restart_mock,
        patch.object(dr, "check_disk_usage", return_value={"ok": True, "used_pct": 27.0, "free_gb": 90.0, "threshold_pct": 90.0}),
        patch.object(dr, "notify_ops_event", alert_mock),
        patch("worker.dlq.dlq_depth", AsyncMock(return_value=0)),
    ):
        report = await dr.run_watchdog_tick(auto_recover=True, state_path=state_file)

    assert restart_mock.called
    assert report["services"]["omniroute"]["healthy"] is True
    assert report["services"]["omniroute"].get("recovered") is True
    assert alert_mock.await_count == 1
    assert alert_mock.call_args.kwargs["event_type"] == "SERVICE_DOWN_AUTO_RECOVERED"

    # Backup test: create dummy omniroute sqlite & mock pg_dump
    fake_sqlite = tmp_path / "storage.sqlite"
    with sqlite3.connect(fake_sqlite) as conn:
        conn.executescript("CREATE TABLE t (x INT); INSERT INTO t VALUES (1);")
    backup_root = tmp_path / "backups"

    with (
        patch.object(dr, "OMNIROUTE_SQLITE", fake_sqlite),
        patch("scripts.dr_watchdog.subprocess.run", return_value=SimpleNamespace(returncode=0, stdout=b"-- sql dump\n", stderr=b"")),
    ):
        snap = dr.run_dr_backup(backup_root=backup_root, keep=2)
        assert (snap / "openocr_postgres.sql.gz").exists()
        assert (snap / "omniroute_storage.sqlite.gz").exists()


@pytest.mark.asyncio
async def test_internal_dlq_endpoint_and_server_5xx_captures_user_and_console(monkeypatch):
    from app.config import settings
    from app.main import _record_server_error_dlq, app
    from app.services import email as email_mod
    from httpx import ASGITransport, AsyncClient
    from starlette.requests import Request

    monkeypatch.setenv("OPENOCR_ENABLE_DLQ_IN_TESTS", "1")
    monkeypatch.setattr(settings, "API_SECRET_KEY", "test-internal-secret-123456")
    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_mod.settings, "SMTP_USER", "ops@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PASSWORD", "pw")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_EMAIL", "ops@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(email_mod.settings, "ALERT_EMAIL", "abdulrehmanwahla845@gmail.com")
    monkeypatch.setattr(email_mod.settings, "OPS_ALERT_ENABLED", True)

    fake_redis = FakeRedis()
    mock_server = MagicMock()
    mock_smtp_cls = MagicMock()
    mock_smtp_cls.return_value.__enter__.return_value = mock_server

    # 1. Invalid internal secret -> 403 Forbidden
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        bad_resp = await client.post(
            "/v1/internal/dlq",
            json={"error_message": "boom"},
            headers={"X-Internal-Secret": "wrong"},
        )
        assert bad_resp.status_code == 403

        # 2. Valid internal DLQ report from Next.js web_api -> stores in DLQ + sends alert with user & console
        with (
            patch("worker.dlq.aioredis.from_url", return_value=fake_redis),
            patch("app.services.email.smtplib.SMTP", mock_smtp_cls),
        ):
            ok_resp = await client.post(
                "/v1/internal/dlq",
                json={
                    "source": "web_api",
                    "endpoint": "POST /api/v1/extract",
                    "http_status": 504,
                    "error_code": "GATEWAY_TIMEOUT",
                    "error_message": "Timed out after 540s",
                    "user_id": "user_504_1",
                    "user_email": "alice@example.com",
                    "user_plan": "pro",
                    "filename": "statement.pdf",
                    "debug_console": "Traceback: key=sk-secret999999 timeout at line 42",
                },
                headers={"X-Internal-Secret": "test-internal-secret-123456"},
            )

    assert ok_resp.status_code == 200
    assert await dlq_depth(fake_redis) == 1
    entries = await list_dlq(redis_client=fake_redis)
    assert entries[0].user_email == "alice@example.com"
    assert entries[0].http_status == 504
    assert "sk-secret999999" not in entries[0].debug_console
    assert "[REDACTED]" in entries[0].debug_console

    sent_msg = mock_server.send_message.call_args[0][0]
    assert sent_msg["Subject"] == "[OpenOCR Alert] SERVER_ERROR_DEAD_LETTERED"
    plain_body = sent_msg.get_body(preferencelist=("plain",)).get_content()
    html_body = sent_msg.get_body(preferencelist=("html",)).get_content()
    assert "alice@example.com" in plain_body
    assert "Debug Console / Traceback" in html_body
    assert "timeout at line 42" in html_body
    assert "sk-secret999999" not in html_body

    # 3. Direct FastAPI _record_server_error_dlq captures request.state user info
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/v1/jobs",
        "headers": [],
        "query_string": b"",
    }
    req = Request(scope)
    req.state.request_id = "req_500_trace_1"
    req.state.user_id = "uid_99"
    req.state.user_email = "bob@example.com"
    req.state.user_plan = "starter"
    with (
        patch("worker.dlq.aioredis.from_url", return_value=fake_redis),
        patch("app.services.email.smtplib.SMTP", mock_smtp_cls),
    ):
        await _record_server_error_dlq(
            request=req,
            status_code=500,
            error_code="INTERNAL_SERVER_ERROR",
            message="Unhandled DB crash",
            debug_console="ZeroDivisionError: division by zero",
        )
    assert await dlq_depth(fake_redis) == 2


@pytest.mark.asyncio
async def test_understand_preserves_omniroute_result_when_escalation_attempt_fails(monkeypatch):
    """If attempt 1 via OmniRoute succeeds with a validation issue and attempt 2 hits 429,
    preserve attempt 1's OmniRoute result instead of triggering paid Gemini fallback."""
    monkeypatch.setenv("OPS_ALERT_ENABLED", "true")
    monkeypatch.setenv("ALERT_EMAIL", "abdulrehmanwahla845@gmail.com")

    class PartialPrimaryProvider:
        base_url = "http://127.0.0.1:20128/v1"

        async def classify(self, pages):
            return ClassificationPayload(category="financial", doc_type="bank_statement", confidence=0.98)

        async def extract(self, pages, doc_type=None, model=None, with_boxes=True):
            if model == "openocr-vision":
                return VisionResult(
                    extracted_data={
                        "fields": {
                            "bank_name": "Acme Bank",
                            "opening_balance": 100.0,
                            "total_deposits": 50.0,
                            "total_withdrawals": 10.0,
                            "closing_balance": 999.0,  # Triggers BANK_STATEMENT_BALANCE_MISMATCH
                        },
                        "boxes": [],
                    },
                    model=model,
                    prompt_tokens=100,
                    completion_tokens=40,
                    latency_ms=120.0,
                    attempts=1,
                )
            raise RuntimeError("Error code: 429 - All credentials cooling down")

    fallback_called = False

    class NeverUsedFallbackProvider:
        async def extract(self, pages, doc_type=None, model=None, with_boxes=True):
            nonlocal fallback_called
            fallback_called = True
            raise AssertionError("Gemini fallback must not be called when attempt 1 succeeded")

    alert_mock = AsyncMock()
    page = RasterPage(page_number=1, width_px=400, height_px=600, image_bytes=b"fake", mime_type="image/png")

    with patch("providers.llm.alerts.notify_omniroute_fallback", alert_mock):
        doc_type, enriched, res, issues, _q = await understand_document_vision(
            pages=[page],
            schema_type="auto",
            vision_provider=PartialPrimaryProvider(),
            escalation_policy=EscalationPolicy(chain=["openocr-vision", "opencode-zen/hy4-flash-free"]),
            fallback_vision_provider=NeverUsedFallbackProvider(),
            fallback_escalation_policy=EscalationPolicy(chain=["gemini-2.5-flash"]),
            with_boxes=False,
        )

    assert doc_type == "bank_statement"
    assert res.model == "openocr-vision"
    assert not fallback_called
    assert alert_mock.await_count == 0
    assert any(i.code == "BANK_STATEMENT_BALANCE_MISMATCH" for i in issues)


@pytest.mark.asyncio
async def test_notify_omniroute_fallback_formats_empty_timeout_and_retries_text_llm(monkeypatch):
    """Empty exception messages (like httpx.ReadTimeout('')) must never yield a blank Failure Reason."""
    from app.services import email as email_mod

    from providers.llm.alerts import notify_omniroute_fallback
    from providers.llm.omniroute_llm import OmniRouteLLMProvider

    monkeypatch.setattr(email_mod.settings, "OPS_ALERT_ENABLED", True)
    monkeypatch.setattr(email_mod.settings, "ALERT_EMAIL", "abdulrehmanwahla845@gmail.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_mod.settings, "SMTP_USER", "sender@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PASSWORD", "app-pass")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_EMAIL", "sender@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", False)

    sent = []

    class FakeSMTP:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def ehlo(self):
            pass

        def starttls(self, context=None):
            pass

        def login(self, u, p):
            pass

        def send_message(self, msg):
            sent.append(msg)

    with patch("app.services.email.smtplib.SMTP", FakeSMTP):
        ok = await notify_omniroute_fallback(
            stage="llm_extract",
            primary_base_url="http://127.0.0.1:20128/v1",
            primary_model="openocr-text",
            fallback_model="gemini-2.5-flash",
            error=httpx.ReadTimeout(""),
        )
    assert ok is True
    assert len(sent) == 1
    plain = sent[0].get_body(preferencelist=("plain",)).get_content()
    assert "- Failure Reason: ReadTimeout" in plain

    # Also verify OmniRouteLLMProvider retries on ReadTimeout and succeeds on attempt 2
    calls = 0

    class MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise httpx.ReadTimeout("")
            return httpx.Response(
                200,
                json={
                    "model": "opencode-zen/muse-ember-1.1-free",
                    "choices": [{"message": {"content": json.dumps({"fields": [], "confidence": 0.95})}}],
                },
            )

    llm = OmniRouteLLMProvider(
        base_url="http://127.0.0.1:20128/v1",
        api_key="sk-test",
        model="openocr-text",
        timeout_seconds=10.0,
        max_retries=2,
    )
    with patch("providers.llm.omniroute_llm.httpx.AsyncClient", MockClient):
        res = await llm.extract("invoice", "Invoice #1", {}, "{{DOCUMENT_TEXT}}")
    assert calls == 2
    assert res.model_name == "opencode-zen/muse-ember-1.1-free"


@pytest.mark.asyncio
async def test_dr_watchdog_skips_false_alert_during_service_startup_grace(tmp_path: Path):
    import scripts.dr_watchdog as dr

    state_file = tmp_path / "dr_state.json"
    alert_mock = AsyncMock(return_value=True)

    probes_booting = {
        "omniroute_api": {"ok": True, "detail": "HTTP 200"},
        "opencode_relay": {"ok": True, "detail": "HTTP 200"},
        "openocr_api_health": {"ok": False, "detail": "URLError: Connection refused"},
        "openocr_web": {"ok": True, "detail": "HTTP 200"},
    }
    probes_ready = {
        "omniroute_api": {"ok": True, "detail": "HTTP 200"},
        "opencode_relay": {"ok": True, "detail": "HTTP 200"},
        "openocr_api_health": {"ok": True, "detail": "HTTP 200"},
        "openocr_web": {"ok": True, "detail": "HTTP 200"},
    }

    with (
        patch.object(dr, "check_probes", side_effect=[probes_booting, probes_ready]),
        patch.object(dr, "_is_unit_active", return_value=(True, "active")),
        patch.object(dr, "_unit_uptime_seconds", return_value=2.0),
        patch.object(dr, "STARTUP_REPROBE_DELAY_SECONDS", 0.0),
        patch.object(dr, "_restart_unit") as restart_mock,
        patch.object(dr, "check_disk_usage", return_value={"ok": True, "used_pct": 27.0, "free_gb": 90.0, "threshold_pct": 90.0}),
        patch.object(dr, "notify_ops_event", alert_mock),
        patch("worker.dlq.dlq_depth", AsyncMock(return_value=0)),
    ):
        report = await dr.run_watchdog_tick(auto_recover=True, state_path=state_file)

    assert report["healthy"] is True
    assert not restart_mock.called
    assert alert_mock.await_count == 0




