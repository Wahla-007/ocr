"""Anonymous Guest Credit Status & Internal Consumption Endpoints."""

import hmac

from app.billing.guest_quota import (
    GUEST_COOKIE_NAME,
    evaluate_guest_quota,
    guest_cookie_max_age,
)
from app.config import settings
from fastapi import APIRouter, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

router = APIRouter(prefix="/guest", tags=["Guest Credits"])


class GuestStatusResponse(BaseModel):
    guest_limit: int
    credits_used: int
    credits_remaining: int
    limit_reached: bool
    signup_bonus_credits: int


class InternalGuestQuotaRequest(BaseModel):
    pages: int = Field(default=1, ge=0, le=500)
    client_ip: str | None = Field(default=None, max_length=128)
    guest_cookie: str | None = Field(default=None, max_length=256)
    fingerprint: str | None = Field(default=None, max_length=128)
    user_agent: str | None = Field(default=None, max_length=512)


class InternalGuestQuotaResponse(GuestStatusResponse):
    allowed: bool
    guest_cookie_value: str


def _verify_internal_secret(x_internal_secret: str | None) -> None:
    expected = settings.API_SECRET_KEY or ""
    if not expected or not x_internal_secret or not hmac.compare_digest(x_internal_secret, expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Invalid internal service credential."},
        )


def attach_guest_cookie(response: Response, request: Request, cookie_value: str) -> None:
    """Persists the signed HttpOnly guest tracking cookie onto the HTTP response."""
    fwd_proto = (request.headers.get("x-forwarded-proto") or "").split(",", 1)[0].strip().lower()
    is_https = request.url.scheme == "https" or fwd_proto == "https" or settings.is_production
    response.set_cookie(
        key=GUEST_COOKIE_NAME,
        value=cookie_value,
        max_age=guest_cookie_max_age(),
        httponly=True,
        samesite="lax",
        secure=is_https,
        path="/",
    )


@router.get("/status", response_model=GuestStatusResponse)
async def get_guest_status(request: Request, response: Response):
    """Returns current unauthenticated guest credit remaining count and attaches guest tracking cookie."""
    result = await evaluate_guest_quota(request, pages=0)
    attach_guest_cookie(response, request, result.guest_cookie_value)
    return GuestStatusResponse(
        guest_limit=result.guest_limit,
        credits_used=result.credits_used,
        credits_remaining=result.credits_remaining,
        limit_reached=result.limit_reached,
        signup_bonus_credits=result.signup_bonus_credits,
    )


@router.post("/check", response_model=InternalGuestQuotaResponse)
async def internal_check_guest_quota(
    payload: InternalGuestQuotaRequest,
    request: Request,
    x_internal_secret: str | None = Header(None, alias="X-Internal-Secret"),
):
    """Server-to-server check whether anonymous guest has enough credits remaining."""
    _verify_internal_secret(x_internal_secret)
    result = await evaluate_guest_quota(
        request,
        pages=0,
        override_ip=payload.client_ip,
        override_guest_cookie=payload.guest_cookie,
        override_fingerprint=payload.fingerprint,
        override_user_agent=payload.user_agent,
    )
    allowed = result.credits_remaining >= max(1, payload.pages)
    return InternalGuestQuotaResponse(
        allowed=allowed,
        guest_limit=result.guest_limit,
        credits_used=result.credits_used,
        credits_remaining=result.credits_remaining,
        limit_reached=result.limit_reached,
        signup_bonus_credits=result.signup_bonus_credits,
        guest_cookie_value=result.guest_cookie_value,
    )


@router.post("/consume", response_model=InternalGuestQuotaResponse)
async def internal_consume_guest_quota(
    payload: InternalGuestQuotaRequest,
    request: Request,
    x_internal_secret: str | None = Header(None, alias="X-Internal-Secret"),
):
    """Server-to-server atomic deduction of anonymous guest credits."""
    _verify_internal_secret(x_internal_secret)
    result = await evaluate_guest_quota(
        request,
        pages=max(1, payload.pages),
        override_ip=payload.client_ip,
        override_guest_cookie=payload.guest_cookie,
        override_fingerprint=payload.fingerprint,
        override_user_agent=payload.user_agent,
    )
    return InternalGuestQuotaResponse(
        allowed=result.allowed,
        guest_limit=result.guest_limit,
        credits_used=result.credits_used,
        credits_remaining=result.credits_remaining,
        limit_reached=result.limit_reached,
        signup_bonus_credits=result.signup_bonus_credits,
        guest_cookie_value=result.guest_cookie_value,
    )
