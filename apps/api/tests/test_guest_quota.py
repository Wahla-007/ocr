"""Tests for multi-signal guest 10-credit tracking and sign-in enforcement."""

import io

import pytest
from app.billing.guest_quota import GUEST_COOKIE_NAME
from app.config import settings
from app.main import app
from httpx import ASGITransport, AsyncClient
from PIL import Image


def _make_pdf(pages: int) -> bytes:
    imgs = [Image.new("RGB", (300, 200), "white") for _ in range(pages)]
    buf = io.BytesIO()
    imgs[0].save(buf, format="PDF", save_all=True, append_images=imgs[1:] if pages > 1 else [])
    return buf.getvalue()


@pytest.mark.asyncio
async def test_guest_status_starts_at_10_and_sets_signed_cookie():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://openocr.pro") as client:
        res = await client.get("/v1/guest/status", headers={"X-Real-IP": "203.0.113.5"})
        assert res.status_code == 200
        data = res.json()
        assert data["guest_limit"] == 10
        assert data["credits_used"] == 0
        assert data["credits_remaining"] == 10
        assert data["limit_reached"] is False
        assert data["signup_bonus_credits"] == 20
        assert GUEST_COOKIE_NAME in res.cookies


@pytest.mark.asyncio
async def test_guest_restriction_tracks_ip_cookie_and_fingerprint_across_bypass_attempts():
    transport = ASGITransport(app=app)
    secret_hdr = {"X-Internal-Secret": settings.API_SECRET_KEY}

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Guest consumes 6 credits on IP1 with fingerprint fp_user1
        c1 = await client.post(
            "/v1/guest/consume",
            json={
                "pages": 6,
                "client_ip": "203.0.113.10",
                "fingerprint": "fp_user1",
                "user_agent": "Mozilla/5.0 Chrome/131",
            },
            headers=secret_hdr,
        )
        assert c1.status_code == 200
        d1 = c1.json()
        assert d1["allowed"] is True
        assert d1["credits_used"] == 6
        assert d1["credits_remaining"] == 4
        cookie_val = d1["guest_cookie_value"]

        # 2. Incognito check (cookie stripped, SAME IP): only 4 credits remain
        incog = await client.post(
            "/v1/guest/check",
            json={"pages": 1, "client_ip": "203.0.113.10"},
            headers=secret_hdr,
        )
        assert incog.status_code == 200
        assert incog.json()["credits_remaining"] == 4

        # 3. IP changes (e.g. VPN/mobile hotspot) keeping signed guest cookie: consumes remaining 4
        c2 = await client.post(
            "/v1/guest/consume",
            json={
                "pages": 4,
                "client_ip": "198.51.100.44",
                "guest_cookie": cookie_val,
                "fingerprint": "fp_user1",
                "user_agent": "Mozilla/5.0 Chrome/131",
            },
            headers=secret_hdr,
        )
        assert c2.status_code == 200
        assert c2.json()["allowed"] is True
        assert c2.json()["credits_remaining"] == 0
        assert c2.json()["limit_reached"] is True

        # 4. Subsequent attempt via incognito on same IP -> blocked
        blocked_ip = await client.post(
            "/v1/guest/consume",
            json={"pages": 1, "client_ip": "203.0.113.10"},
            headers=secret_hdr,
        )
        assert blocked_ip.status_code == 200
        assert blocked_ip.json()["allowed"] is False
        assert blocked_ip.json()["credits_remaining"] == 0

        # 5. Subsequent attempt via regional VPN switch (/16 subnet) + same fingerprint, no cookie -> blocked
        blocked_fp = await client.post(
            "/v1/guest/consume",
            json={
                "pages": 1,
                "client_ip": "198.51.200.99",
                "fingerprint": "fp_user1",
                "user_agent": "Mozilla/5.0 Chrome/131",
            },
            headers=secret_hdr,
        )
        assert blocked_fp.status_code == 200
        assert blocked_fp.json()["allowed"] is False
        assert blocked_fp.json()["credits_remaining"] == 0

        # 6. Completely separate user still gets full 10 credits
        other = await client.post(
            "/v1/guest/check",
            json={"pages": 1, "client_ip": "192.0.2.88", "fingerprint": "fp_other"},
            headers=secret_hdr,
        )
        assert other.status_code == 200
        assert other.json()["allowed"] is True
        assert other.json()["credits_remaining"] == 10


@pytest.mark.asyncio
async def test_guest_ipv6_prefix_blocks_privacy_extension_rotation():
    transport = ASGITransport(app=app)
    secret_hdr = {"X-Internal-Secret": settings.API_SECRET_KEY}

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res1 = await client.post(
            "/v1/guest/consume",
            json={"pages": 10, "client_ip": "2001:db8:42:99::1111"},
            headers=secret_hdr,
        )
        assert res1.json()["allowed"] is True
        assert res1.json()["credits_remaining"] == 0

        # Same /64 prefix, different interface ID, no cookie -> still blocked
        res2 = await client.post(
            "/v1/guest/consume",
            json={"pages": 1, "client_ip": "2001:db8:42:99::aaaa"},
            headers=secret_hdr,
        )
        assert res2.json()["allowed"] is False
        assert res2.json()["credits_remaining"] == 0


@pytest.mark.asyncio
async def test_anonymous_v1_extract_rejects_above_10_guest_credits():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 11-page PDF exceeds the 10-credit guest trial limit cleanly with 402
        big_pdf = _make_pdf(11)
        resp = await client.post(
            "/v1/extract",
            files={"file": ("eleven_pages.pdf", io.BytesIO(big_pdf), "application/pdf")},
            headers={"X-Real-IP": "198.51.100.250"},
        )
        assert resp.status_code == 402
        err = resp.json()["error"]
        assert err["code"] == "GUEST_CREDIT_LIMIT_REACHED"
        assert "1 credit = 1 page" in err["message"]
        assert "1 credit short" in err["message"]
        assert "20 free credits" in err["message"]
