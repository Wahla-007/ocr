"""Internal server-to-server Dead-Letter Queue ingestion endpoint."""

import hmac
import uuid
from typing import Any

from app.config import settings
from fastapi import APIRouter, Header, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from worker.dlq import DeadLetterEntry, push_to_dlq

router = APIRouter(prefix="/internal", tags=["Internal"])


class InternalDLQReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str = Field(default="web_api", max_length=32)
    endpoint: str = Field(default="POST /api/v1/extract", max_length=256)
    http_status: int = Field(default=500, ge=400, le=599)
    error_code: str = Field(default="SERVER_ERROR", max_length=64)
    error_message: str = Field(default="Server-side error", max_length=2000)
    user_id: str | None = Field(default=None, max_length=64)
    user_email: str | None = Field(default=None, max_length=255)
    user_plan: str | None = Field(default=None, max_length=32)
    request_id: str | None = Field(default=None, max_length=64)
    filename: str | None = Field(default=None, max_length=255)
    debug_console: str = Field(default="", max_length=8000)
    metadata: dict[str, Any] = Field(default_factory=dict)


@router.post("/dlq")
async def report_server_error_to_dlq(
    payload: InternalDLQReport,
    x_internal_secret: str | None = Header(None, alias="X-Internal-Secret"),
):
    """Receives server-side 5xx/504 failure diagnostics from internal services (e.g. Next.js)."""
    expected_secret = settings.API_SECRET_KEY or ""
    if not x_internal_secret or not expected_secret or not hmac.compare_digest(
        x_internal_secret, expected_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Invalid internal secret."},
        )

    entry_id = f"srv_{uuid.uuid4().hex[:12]}"
    entry = DeadLetterEntry(
        job_id=entry_id,
        user_id=payload.user_id,
        user_email=payload.user_email,
        user_plan=payload.user_plan,
        error_code=payload.error_code,
        error_message=payload.error_message,
        attempts=1,
        max_attempts=1,
        source=payload.source,
        endpoint=payload.endpoint,
        http_status=payload.http_status,
        request_id=payload.request_id,
        debug_console=payload.debug_console,
        payload={
            "filename": payload.filename,
            **(payload.metadata or {}),
        },
    )
    stored = await push_to_dlq(entry, notify=True)
    return {"ok": True, "entry_id": entry_id, "stored": stored}
