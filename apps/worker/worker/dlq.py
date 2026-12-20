"""Dead-Letter Queue (DLQ) persistence, inspection, alerting, and replay for OpenOCR worker."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import redis.asyncio as aioredis
from app.db.models import Job
from arq import create_pool
from arq.connections import RedisSettings
from pydantic import BaseModel, Field
from sqlalchemy import select
from worker.config import worker_settings
from worker.db import WorkerSessionLocal

from providers.llm.alerts import notify_ops_event, redact_sensitive

logger = logging.getLogger("openocr.worker.dlq")

DLQ_STREAM_SUFFIX = ":stream"
DLQ_INDEX_SUFFIX = ":index"
DLQ_LIST_MAX = 1000
DLQ_STREAM_MAX = 5000


class DeadLetterEntry(BaseModel):
    job_id: str
    user_id: str | None = None
    user_email: str | None = None
    user_plan: str | None = None
    doc_type: str | None = None
    error_code: str = "EXTRACTION_FAILED"
    error_message: str = ""
    attempts: int = 1
    max_attempts: int = 3
    failed_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())
    source: str = "worker"
    endpoint: str | None = None
    http_status: int | None = None
    request_id: str | None = None
    debug_console: str = ""
    payload: dict[str, Any] = Field(default_factory=dict)


def _format_user_label(entry: DeadLetterEntry) -> str:
    parts: list[str] = []
    if entry.user_email:
        parts.append(entry.user_email)
    if entry.user_id:
        parts.append(f"id={entry.user_id}")
    if entry.user_plan:
        parts.append(f"plan={entry.user_plan}")
    return " | ".join(parts) if parts else "anonymous / unauthenticated"


def _get_dlq_keys() -> tuple[str, str, str]:
    base_key = (worker_settings.DLQ_REDIS_KEY or "openocr:dlq").strip()
    return base_key, f"{base_key}{DLQ_STREAM_SUFFIX}", f"{base_key}{DLQ_INDEX_SUFFIX}"


async def push_to_dlq(
    entry: DeadLetterEntry,
    redis_client: aioredis.Redis | None = None,
    notify: bool = True,
) -> bool:
    """Stores a failed job or server-side error in the Redis DLQ and alerts ops."""
    list_key, stream_key, index_key = _get_dlq_keys()
    safe_entry = entry.model_copy(
        update={
            "error_message": redact_sensitive(entry.error_message, max_len=400),
            "debug_console": redact_sensitive(entry.debug_console, max_len=1800)
            if entry.debug_console
            else "",
        }
    )
    serialized = safe_entry.model_dump_json()

    owns_client = redis_client is None
    client = redis_client or aioredis.from_url(worker_settings.REDIS_URL, decode_responses=True)
    stored = False
    try:
        pipe = client.pipeline()
        pipe.lpush(list_key, serialized)
        pipe.ltrim(list_key, 0, DLQ_LIST_MAX - 1)
        pipe.hset(index_key, safe_entry.job_id, serialized)
        pipe.xadd(
            stream_key,
            {
                "job_id": safe_entry.job_id,
                "source": safe_entry.source,
                "error_code": safe_entry.error_code,
                "data": serialized,
            },
            maxlen=DLQ_STREAM_MAX,
            approximate=True,
        )
        await pipe.execute()
        stored = True
        logger.error(
            "Moved %s (%s) to DLQ (%s, attempts=%d/%d)",
            safe_entry.job_id,
            safe_entry.endpoint or safe_entry.source,
            safe_entry.error_code,
            safe_entry.attempts,
            safe_entry.max_attempts,
        )
    except Exception as exc:
        logger.warning("Failed writing %s to Redis DLQ: %r", safe_entry.job_id, exc)
    finally:
        if owns_client:
            try:
                await client.aclose()
            except Exception:
                pass

    if notify:
        is_server_err = safe_entry.http_status is not None or safe_entry.source in {
            "api",
            "web_api",
            "server",
        }
        event_type = "SERVER_ERROR_DEAD_LETTERED" if is_server_err else "JOB_DEAD_LETTERED"
        summary = (
            (
                f"Server-side error HTTP {safe_entry.http_status or 500} on "
                f"{safe_entry.endpoint or safe_entry.source} ({safe_entry.error_code}) "
                f"recorded in DLQ."
            )
            if is_server_err
            else (
                f"Job {safe_entry.job_id} failed permanently after {safe_entry.attempts} "
                f"attempt(s) and was moved to the Dead-Letter Queue."
            )
        )
        details: dict[str, Any] = {
            "Entry ID": safe_entry.job_id,
            "User": _format_user_label(safe_entry),
            "Source / Endpoint": safe_entry.endpoint or safe_entry.source,
            "Error Code": safe_entry.error_code,
            "Attempts": f"{safe_entry.attempts}/{safe_entry.max_attempts}",
            "Stored in Redis DLQ": stored,
            "Failure Reason": safe_entry.error_message,
        }
        if safe_entry.http_status is not None:
            details["HTTP Status"] = safe_entry.http_status
        if safe_entry.request_id:
            details["Request ID"] = safe_entry.request_id

        await notify_ops_event(
            event_type=event_type,
            summary=summary,
            details=details,
            console_block=safe_entry.debug_console or None,
        )
    return stored


async def list_dlq(
    limit: int = 50,
    redis_client: aioredis.Redis | None = None,
) -> list[DeadLetterEntry]:
    """Lists active unresolved Dead-Letter Queue entries ordered newest-first."""
    _, _, index_key = _get_dlq_keys()
    owns_client = redis_client is None
    client = redis_client or aioredis.from_url(worker_settings.REDIS_URL, decode_responses=True)
    try:
        raw_map: dict[str, str] = await client.hgetall(index_key)
        entries: list[DeadLetterEntry] = []
        for raw_json in raw_map.values():
            try:
                entries.append(DeadLetterEntry.model_validate_json(raw_json))
            except Exception:
                continue
        entries.sort(key=lambda e: e.failed_at, reverse=True)
        return entries[:limit]
    finally:
        if owns_client:
            await client.aclose()


async def replay_dlq_job(
    job_id: str,
    redis_client: aioredis.Redis | None = None,
    session_factory=None,
    enqueue_fn=None,
) -> bool:
    """Requeues a dead-lettered job in Postgres + ARQ and removes it from the active DLQ index."""
    _, _, index_key = _get_dlq_keys()
    owns_client = redis_client is None
    client = redis_client or aioredis.from_url(worker_settings.REDIS_URL, decode_responses=True)
    db_factory = session_factory or WorkerSessionLocal

    try:
        raw = await client.hget(index_key, job_id)
        if not raw:
            return False

        async with db_factory() as session:
            stmt = select(Job).where(Job.id == job_id)
            job = (await session.execute(stmt)).scalars().first()
            if not job:
                await client.hdel(index_key, job_id)
                return False
            job.status = "queued"
            job.error_code = None
            job.completed_at = None
            await session.commit()

        if enqueue_fn is not None:
            await enqueue_fn(job_id)
        else:
            pool = await create_pool(RedisSettings.from_dsn(worker_settings.REDIS_URL))
            try:
                await pool.enqueue_job("process_document_job", job_id)
            finally:
                await pool.aclose()

        await client.hdel(index_key, job_id)
        logger.info("Replayed job %s from DLQ back into worker queue.", job_id)
        return True
    finally:
        if owns_client:
            await client.aclose()


async def replay_all_dlq(
    limit: int = 25,
    redis_client: aioredis.Redis | None = None,
    session_factory=None,
    enqueue_fn=None,
) -> list[str]:
    """Replays up to `limit` dead-lettered jobs."""
    entries = await list_dlq(limit=limit, redis_client=redis_client)
    replayed: list[str] = []
    for entry in entries:
        ok = await replay_dlq_job(
            entry.job_id,
            redis_client=redis_client,
            session_factory=session_factory,
            enqueue_fn=enqueue_fn,
        )
        if ok:
            replayed.append(entry.job_id)
    return replayed


async def dlq_depth(redis_client: aioredis.Redis | None = None) -> int:
    """Returns count of active unresolved jobs currently in the DLQ index."""
    _, _, index_key = _get_dlq_keys()
    owns_client = redis_client is None
    client = redis_client or aioredis.from_url(worker_settings.REDIS_URL, decode_responses=True)
    try:
        return int(await client.hlen(index_key))
    finally:
        if owns_client:
            await client.aclose()
