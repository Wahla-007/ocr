"""Tests for Safepay Pro subscription plans, APP_PUBLIC_URL redirects, and /v1/extract paywall."""

import hashlib
import hmac
import io
import json
from unittest.mock import patch

import pytest
from app.billing.providers.safepay import SafepayProvider
from app.config import settings
from app.main import app
from httpx import ASGITransport, AsyncClient
from PIL import Image
from tests.test_credits_consistency import _signup_and_verify


def _make_multipage_pdf(pages: int) -> bytes:
    imgs = [Image.new("RGB", (300, 200), "white") for _ in range(pages)]
    buf = io.BytesIO()
    imgs[0].save(buf, format="PDF", save_all=True, append_images=imgs[1:] if pages > 1 else [])
    return buf.getvalue()


@pytest.mark.asyncio
async def test_pro_scale_safepay_checkout_and_fulfillment():
    """Verify sub_pro_monthly_usd and sub_pro_monthly_pkr resolve in catalog, checkout, and activate Pro."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        email = "pro-safepay@example.com"
        await _signup_and_verify(client, email)

        with patch.object(settings, "APP_PUBLIC_URL", "http://172.198.59.158"):
            usd_checkout = await client.post(
                "/v1/billing/checkout",
                json={"plan_code": "sub_pro_monthly_usd", "idempotency_key": "idem_pro_usd_001"},
                headers={"X-Requested-With": "OpenOCR-Web"},
            )
            assert usd_checkout.status_code == 200
            usd_data = usd_checkout.json()
            assert usd_data["plan_code"] == "sub_pro_monthly_usd"
            assert usd_data["amount_minor"] == 4900
            assert usd_data["currency"] == "USD"
            assert "sandbox.api.getsafepay.com/checkout/pay" in usd_data["checkout_url"]
            assert "http%3A%2F%2F172.198.59.158%2Fbilling%2Fsuccess" in usd_data["checkout_url"]

            pkr_checkout = await client.post(
                "/v1/billing/checkout",
                json={"plan_code": "sub_pro_monthly_pkr", "idempotency_key": "idem_pro_pkr_001"},
                headers={"X-Requested-With": "OpenOCR-Web"},
            )
            assert pkr_checkout.status_code == 200
            pkr_data = pkr_checkout.json()
            assert pkr_data["amount_minor"] == 1370000
            assert pkr_data["currency"] == "PKR"

        webhook_payload = json.dumps(
            {
                "id": "evt_pro_safepay_001",
                "type": "payment.completed",
                "data": {
                    "tracker": f"track_test_{usd_data['order_id']}_4900",
                    "order_id": usd_data["order_id"],
                    "amount": 49.00,
                    "currency": "USD",
                },
            }
        ).encode("utf-8")
        signature = hmac.new(
            settings.SAFEPAY_WEBHOOK_SECRET.encode("utf-8"),
            webhook_payload,
            hashlib.sha512,
        ).hexdigest()
        wh_res = await client.post(
            "/v1/billing/webhooks/safepay",
            content=webhook_payload,
            headers={
                "Content-Type": "application/json",
                "X-SFPY-SIGNATURE": signature,
            },
        )
        assert wh_res.status_code == 200

        me_res = await client.get("/v1/auth/me")
        assert me_res.status_code == 200
        assert me_res.json()["plan"] == "pro"
        assert me_res.json()["credit_balance"] == 60020

        status_res = await client.get("/v1/billing/status")
        assert status_res.status_code == 200
        assert status_res.json()["user_plan"] == "pro"
        assert status_res.json()["subscription"]["plan_code"] == "sub_pro_monthly_usd"


@pytest.mark.asyncio
async def test_v1_extract_enforces_paywall_for_insufficient_credits():
    """Verify POST /v1/extract returns 402 when authenticated user has insufficient credits."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        email = "paywall-gate@example.com"
        await _signup_and_verify(client, email)

        # Drain 19 of 20 credits leaving 1 credit
        consume_res = await client.post(
            "/v1/billing/consume",
            json={"pages": 19, "filename": "drain.pdf"},
            headers={
                "X-Requested-With": "OpenOCR-Web",
                "X-Internal-Secret": settings.API_SECRET_KEY,
            },
        )
        assert consume_res.status_code == 200
        assert consume_res.json()["credit_balance"] == 1

        # Uploading a 3-page PDF with 1 credit remaining must return 402 INSUFFICIENT_CREDITS
        pdf_3p = _make_multipage_pdf(3)
        res_multi = await client.post(
            "/v1/extract",
            files={"file": ("three_pages.pdf", io.BytesIO(pdf_3p), "application/pdf")},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert res_multi.status_code == 402
        assert res_multi.json()["error"]["code"] == "INSUFFICIENT_CREDITS"

        # Drain the last 1 credit -> 0 balance blocks single-page upload too
        await client.post(
            "/v1/billing/consume",
            json={"pages": 1, "filename": "last.pdf"},
            headers={
                "X-Requested-With": "OpenOCR-Web",
                "X-Internal-Secret": settings.API_SECRET_KEY,
            },
        )
        pdf_1p = _make_multipage_pdf(1)
        res_zero = await client.post(
            "/v1/extract",
            files={"file": ("one_page.pdf", io.BytesIO(pdf_1p), "application/pdf")},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert res_zero.status_code == 402
        assert res_zero.json()["error"]["code"] == "INSUFFICIENT_CREDITS"


def test_safepay_checkout_url_includes_env_and_redirect_url():
    """Verify hosted checkout URL sets env, redirect_url, success_url, and cancel_url."""
    sp = SafepayProvider(
        env="sandbox",
        api_key="sec_live_test_key",
        v1_secret="v1_live_secret",
        webhook_secret="wh_live_secret",
    )
    url = sp._build_checkout_url(
        beacon_token="track_abc",
        order_id="ord_1",
        success_url="http://172.198.59.158/billing/success?order_id=ord_1",
        cancel_url="http://172.198.59.158/billing/cancel?order_id=ord_1",
    )
    assert "env=sandbox" in url
    assert "redirect_url=http%3A%2F%2F172.198.59.158%2Fbilling%2Fsuccess" in url
    assert "success_url=http%3A%2F%2F172.198.59.158%2Fbilling%2Fsuccess" in url
    assert "cancel_url=http%3A%2F%2F172.198.59.158%2Fbilling%2Fcancel" in url


@pytest.mark.asyncio
async def test_safepay_status_falls_back_to_order_tracker_endpoint():
    """Verify fetch_payment_status falls back to /order/v1/{tracker} when reporter lacks unsettled tx."""
    import httpx

    states = iter(["TRACKER_STARTED", "TRACKER_ENDED"])

    def handler(request: httpx.Request) -> httpx.Response:
        if "/reporter/api/v1/payments/" in str(request.url):
            return httpx.Response(500, json={"message": "cannot find tracker"})
        st = next(states)
        return httpx.Response(
            200,
            json={"data": {"token": "track_123", "amount": 2800, "currency": "PKR", "state": st}},
        )

    sp = SafepayProvider(env="sandbox", api_key="sec_real_key_only", v1_secret="v1_real_secret")
    orig_client = httpx.AsyncClient
    with patch(
        "app.billing.providers.safepay.httpx.AsyncClient",
        side_effect=lambda *a, **kw: orig_client(transport=httpx.MockTransport(handler), **kw),
    ):
        res_pending = await sp.fetch_payment_status("track_123")
        assert res_pending.is_paid is False
        assert res_pending.status == "pending"

        res_paid = await sp.fetch_payment_status("track_123")
        assert res_paid.is_paid is True
        assert res_paid.status == "paid"
        assert res_paid.amount_minor == 280000
        assert res_paid.currency == "PKR"


@pytest.mark.asyncio
async def test_safepay_webhook_accepts_payment_succeeded_event():
    """Verify payment.succeeded webhook event fulfills pending order and grants credits."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await _signup_and_verify(client, "succeeded-wh@example.com")
        co = await client.post(
            "/v1/billing/checkout",
            json={"plan_code": "pack_starter_pkr", "idempotency_key": "idem_wh_succ_01"},
            headers={"X-Requested-With": "OpenOCR-Web"},
        )
        assert co.status_code == 200
        order_id = co.json()["order_id"]

        body = json.dumps(
            {
                "id": "evt_payment_succeeded_01",
                "type": "payment.succeeded",
                "data": {
                    "tracker": f"track_test_{order_id}_280000",
                    "order_id": order_id,
                    "amount": 2800.0,
                    "currency": "PKR",
                },
            }
        ).encode("utf-8")
        sig = hmac.new(settings.SAFEPAY_WEBHOOK_SECRET.encode(), body, hashlib.sha512).hexdigest()
        wh = await client.post(
            "/v1/billing/webhooks/safepay",
            content=body,
            headers={"Content-Type": "application/json", "X-SFPY-SIGNATURE": sig},
        )
        assert wh.status_code == 200
        assert (await client.get("/v1/auth/me")).json()["credit_balance"] == 3020

        # Ensure double-appended ?order_id=... callback URLs from Safepay still resolve the order
        poll_res = await client.get(f"/v1/billing/orders/{order_id}%3Forder_id%3D{order_id}")
        assert poll_res.status_code == 200
        assert poll_res.json()["id"] == order_id
        assert poll_res.json()["status"] == "paid"
