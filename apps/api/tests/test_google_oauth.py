"""Integration tests for Google OAuth 2.0 Sign-In / Sign-Up flow."""

from urllib.parse import parse_qs, urlparse

import pytest
from app.api.v1 import auth as auth_module
from app.config import settings
from app.db.models import User
from app.db.session import get_db
from app.main import app
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select


@pytest.mark.asyncio
async def test_google_oauth_unconfigured_redirects_safely(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://openocr.pro") as client:
        cfg = await client.get("/v1/auth/google/config")
        assert cfg.status_code == 200
        assert cfg.json()["enabled"] is False

        start_login = await client.get("/v1/auth/google/start?mode=login", follow_redirects=False)
        assert start_login.status_code == 302
        assert "/login?google_error=not_configured" in start_login.headers["location"]

        start_signup = await client.get("/v1/auth/google/start?mode=signup", follow_redirects=False)
        assert start_signup.status_code == 302
        assert "/signup?google_error=not_configured" in start_signup.headers["location"]


@pytest.mark.asyncio
async def test_google_oauth_new_user_signup_and_session(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setattr(settings, "APP_PUBLIC_URL", "https://openocr.pro")

    captured: dict = {}

    async def fake_exchange(*, code, code_verifier, redirect_uri, expected_nonce):
        captured["code"] = code
        captured["code_verifier"] = code_verifier
        captured["redirect_uri"] = redirect_uri
        captured["expected_nonce"] = expected_nonce
        return {"email": "google.user@example.com", "sub": "sub_12345"}

    monkeypatch.setattr(auth_module, "_exchange_google_code", fake_exchange)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://openocr.pro") as client:
        start = await client.get(
            "/v1/auth/google/start?mode=signup&next=//evil.example.com",
            follow_redirects=False,
        )
        assert start.status_code == 302
        auth_loc = urlparse(start.headers["location"])
        assert auth_loc.netloc == "accounts.google.com"
        qs = parse_qs(auth_loc.query)
        assert qs["client_id"] == ["test-client-id.apps.googleusercontent.com"]
        assert qs["redirect_uri"] == ["https://openocr.pro/v1/auth/google/callback"]
        assert qs["code_challenge_method"] == ["S256"]
        state = qs["state"][0]

        callback = await client.get(
            f"/v1/auth/google/callback?code=auth_code_123&state={state}",
            follow_redirects=False,
        )
        assert callback.status_code == 302
        # Open-redirect sanitized to /
        assert callback.headers["location"] == "https://openocr.pro/"
        assert captured["code"] == "auth_code_123"
        assert captured["redirect_uri"] == "https://openocr.pro/v1/auth/google/callback"

        # Session cookie must already be active and user credited 10 starter credits
        me = await client.get("/v1/auth/me")
        assert me.status_code == 200
        me_data = me.json()
        assert me_data["email"] == "google.user@example.com"
        assert me_data["email_verified"] is True
        assert me_data["credit_balance"] == 10


@pytest.mark.asyncio
async def test_google_oauth_invalid_state_rejected(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setattr(settings, "APP_PUBLIC_URL", "https://openocr.pro")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://openocr.pro") as client:
        cb = await client.get(
            "/v1/auth/google/callback?code=fake&state=bogus_state",
            follow_redirects=False,
        )
        assert cb.status_code == 302
        assert "/login?google_error=invalid_state" in cb.headers["location"]


@pytest.mark.asyncio
async def test_google_oauth_clears_unverified_password_to_prevent_prehijack(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setattr(settings, "APP_PUBLIC_URL", "https://openocr.pro")

    email = "prehijack.victim@example.com"
    attacker_pw = "AttackerPreSetPass 2026!"

    async def fake_exchange(*, code, code_verifier, redirect_uri, expected_nonce):
        return {"email": email, "sub": "sub_victim"}

    monkeypatch.setattr(auth_module, "_exchange_google_code", fake_exchange)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://openocr.pro") as client:
        signup = await client.post(
            "/v1/auth/signup",
            json={"email": email, "password": attacker_pw},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert signup.status_code == 200

        start = await client.get("/v1/auth/google/start?mode=login", follow_redirects=False)
        state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
        cb = await client.get(
            f"/v1/auth/google/callback?code=ok_code&state={state}",
            follow_redirects=False,
        )
        assert cb.status_code == 302

        # Attacker password must no longer work after Google account ownership verification
        attacker_login = await client.post(
            "/v1/auth/login",
            json={"email": email, "password": attacker_pw},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert attacker_login.status_code == 401

        db_factory = app.dependency_overrides[get_db]
        async for session in db_factory():
            res = await session.execute(select(User).where(User.email == email))
            u = res.scalar_one()
            assert u.email_verified_at is not None
            assert u.password_hash == ""
