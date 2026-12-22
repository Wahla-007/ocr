"""Tests verifying unified credit balance and ledger consistency across Auth, Billing, and Usage."""

from unittest.mock import AsyncMock, patch

import pytest
from app.config import settings
from app.main import app
from httpx import ASGITransport, AsyncClient


async def _signup_and_verify(client: AsyncClient, email: str, password: str = "Correct-Horse-Battery-99!") -> str:
    """Helper to register a user, capture verification token, verify email, and establish session."""
    captured_tokens: list[str] = []

    async def fake_send_verify(to_email: str, token: str):
        captured_tokens.append(token)

    with (
        patch("app.api.v1.auth.check_haveibeenpwned_breach", AsyncMock(return_value=False)),
        patch("app.api.v1.auth.EmailService.send_verification_email", side_effect=fake_send_verify),
    ):
        res = await client.post(
            "/v1/auth/signup",
            json={"email": email, "password": password},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert res.status_code == 200
        assert len(captured_tokens) == 1

    verify_res = await client.post(
        "/v1/auth/verify-email",
        json={"token": captured_tokens[0]},
        headers={"X-Requested-With": "OpenOCR-Web"},
    )
    assert verify_res.status_code == 200
    data = verify_res.json()
    assert data["status"] == "success"
    assert data["user"]["email_verified"] is True
    assert data["user"]["credit_balance"] == 20
    return captured_tokens[0]


@pytest.mark.asyncio
async def test_signup_grants_20_credits_and_all_endpoints_match():
    """New signups receive 20 starter credits visible consistently on /me, /login, /status, /ledger, and /usage."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        email = "credits-sync@example.com"
        password = "Correct-Horse-Battery-99!"
        await _signup_and_verify(client, email, password)

        me_res = await client.get("/v1/auth/me")
        assert me_res.status_code == 200
        assert me_res.json()["credit_balance"] == 20

        status_res = await client.get("/v1/billing/status")
        assert status_res.status_code == 200
        assert status_res.json()["credit_balance"] == 20

        ledger_res = await client.get("/v1/billing/ledger")
        assert ledger_res.status_code == 200
        ledger_data = ledger_res.json()
        assert ledger_data["credit_balance"] == 20
        assert len(ledger_data["entries"]) == 1
        assert ledger_data["entries"][0]["entry_type"] == "signup_grant"
        assert ledger_data["entries"][0]["delta"] == 20
        assert ledger_data["entries"][0]["balance_after"] == 20

        usage_res = await client.get("/v1/usage")
        assert usage_res.status_code == 200
        usage_data = usage_res.json()
        assert usage_data["credit_balance"] == 20
        assert usage_data["credits_remaining_today"] == 20

        # Ensure /v1/billing/status still returns real DB balance even when billing is disabled
        with patch.object(settings, "BILLING_ENABLED", False):
            disabled_status = await client.get("/v1/billing/status")
            assert disabled_status.status_code == 200
            assert disabled_status.json()["credit_balance"] == 20

        # Re-login returns the exact same credit balance
        await client.post("/v1/auth/logout", headers={"X-Requested-With": "OpenOCR-Web"})
        login_res = await client.post(
            "/v1/auth/login",
            json={"email": email, "password": password},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert login_res.status_code == 200
        assert login_res.json()["credit_balance"] == 20


@pytest.mark.asyncio
async def test_consume_credits_updates_balance_and_ledger_across_endpoints():
    """POST /v1/billing/consume validates internal secret, prevents overdraft, and syncs all endpoints."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await _signup_and_verify(client, "consume-sync@example.com")

        # Missing or bad internal secret must be rejected
        no_secret = await client.post(
            "/v1/billing/consume",
            json={"pages": 2, "filename": "a.pdf"},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert no_secret.status_code == 403

        bad_secret = await client.post(
            "/v1/billing/consume",
            json={"pages": 2, "filename": "a.pdf"},
            headers={"X-Requested-With": "OpenOCR-Web", "X-Internal-Secret": "wrong-secret"},
        )
        assert bad_secret.status_code == 403

        # Valid server-to-server deduction of 3 pages -> 17 credits remaining
        consume_res = await client.post(
            "/v1/billing/consume",
            json={"pages": 3, "filename": "invoice.pdf"},
            headers={
                "X-Requested-With": "OpenOCR-Web",
                "X-Internal-Secret": settings.API_SECRET_KEY,
            },
        )
        assert consume_res.status_code == 200
        consumed = consume_res.json()
        assert consumed["charged"] == 3
        assert consumed["credit_balance"] == 17

        # Verify every endpoint agrees on 17
        assert (await client.get("/v1/auth/me")).json()["credit_balance"] == 17
        assert (await client.get("/v1/billing/status")).json()["credit_balance"] == 17
        assert (await client.get("/v1/usage")).json()["credit_balance"] == 17

        ledger = (await client.get("/v1/billing/ledger")).json()
        assert ledger["credit_balance"] == 17
        assert len(ledger["entries"]) == 2
        assert ledger["entries"][0]["entry_type"] == "usage"
        assert ledger["entries"][0]["delta"] == -3
        assert ledger["entries"][0]["balance_after"] == 17
        assert ledger["entries"][0]["reason"] == "Document extraction (invoice.pdf)"
        assert ledger["entries"][1]["entry_type"] == "signup_grant"
        assert ledger["entries"][1]["delta"] == 20
        assert ledger["entries"][1]["balance_after"] == 20

        # Overdraft (18 > 17) must fail with 402 and leave balance untouched at 17
        overdraft = await client.post(
            "/v1/billing/consume",
            json={"pages": 18, "filename": "huge.pdf"},
            headers={
                "X-Requested-With": "OpenOCR-Web",
                "X-Internal-Secret": settings.API_SECRET_KEY,
            },
        )
        assert overdraft.status_code == 402
        assert (await client.get("/v1/auth/me")).json()["credit_balance"] == 17
        assert (await client.get("/v1/billing/ledger")).json()["credit_balance"] == 17


@pytest.mark.asyncio
async def test_duplicate_signup_does_not_double_grant_credits():
    """Repeated signup attempt for an existing email must not award extra starter credits."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        email = "nodup@example.com"
        password = "Correct-Horse-Battery-99!"
        await _signup_and_verify(client, email, password)

        with (
            patch("app.api.v1.auth.check_haveibeenpwned_breach", AsyncMock(return_value=False)),
            patch("app.api.v1.auth.EmailService.send_existing_account_notification", AsyncMock()),
        ):
            dup_res = await client.post(
                "/v1/auth/signup",
                json={"email": email, "password": password},
                headers={"X-Requested-With": "OpenOCR-Web"},
            )
            assert dup_res.status_code == 200

        ledger = (await client.get("/v1/billing/ledger")).json()
        assert ledger["credit_balance"] == 20
        assert len(ledger["entries"]) == 1
