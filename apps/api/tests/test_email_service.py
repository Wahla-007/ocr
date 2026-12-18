"""Unit tests for EmailService SMTP delivery and fallback behavior."""

import logging
import smtplib
from unittest.mock import MagicMock, patch

import pytest
from app.services.email import EmailService


@pytest.mark.asyncio
async def test_email_fallback_logs_when_smtp_host_empty(monkeypatch, caplog):
    from app.services import email as email_mod

    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "")
    monkeypatch.setattr(email_mod.settings, "APP_PUBLIC_URL", "http://172.198.59.158")

    with caplog.at_level(logging.INFO, logger="openocr.services.email"):
        ok = await EmailService.send_verification_email("alice@example.com", "tok_dev_123")

    assert ok is True
    assert "http://172.198.59.158/verify-email?token=tok_dev_123" in caplog.text


@pytest.mark.asyncio
async def test_email_sends_via_smtp_starttls(monkeypatch, caplog):
    from app.services import email as email_mod

    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_mod.settings, "SMTP_USER", "mailer@example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PASSWORD", "app-secret")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_EMAIL", "noreply@openocr.org")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_NAME", "OpenOCR\r\nInjected")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(email_mod.settings, "APP_PUBLIC_URL", "http://172.198.59.158")

    mock_server = MagicMock()
    mock_smtp_cls = MagicMock()
    mock_smtp_cls.return_value.__enter__.return_value = mock_server

    with (
        patch("app.services.email.smtplib.SMTP", mock_smtp_cls),
        caplog.at_level(logging.INFO, logger="openocr.services.email"),
    ):
        ok = await EmailService.send_verification_email("alice@example.com", "secret_tok_999")

    assert ok is True
    mock_smtp_cls.assert_called_once_with(
        "smtp.example.com", 587, timeout=email_mod.settings.SMTP_TIMEOUT_SECONDS
    )
    mock_server.starttls.assert_called_once()
    mock_server.login.assert_called_once_with("mailer@example.com", "app-secret")
    mock_server.send_message.assert_called_once()

    sent_msg = mock_server.send_message.call_args[0][0]
    assert sent_msg["To"] == "alice@example.com"
    assert sent_msg["From"] == "OpenOCRInjected <noreply@openocr.org>"
    assert "http://172.198.59.158/verify-email?token=secret_tok_999" in sent_msg.get_body(
        preferencelist=("plain",)
    ).get_content()
    # Ensure secret token and password are never leaked into logs when SMTP is active
    assert "secret_tok_999" not in caplog.text
    assert "app-secret" not in caplog.text


@pytest.mark.asyncio
async def test_email_sends_via_smtp_ssl(monkeypatch):
    from app.services import email as email_mod

    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PORT", 465)
    monkeypatch.setattr(email_mod.settings, "SMTP_USER", "user@gmail.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_PASSWORD", "app-secret")
    monkeypatch.setattr(email_mod.settings, "SMTP_FROM_EMAIL", "user@gmail.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", False)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", True)
    monkeypatch.setattr(email_mod.settings, "APP_PUBLIC_URL", "http://172.198.59.158")

    mock_server = MagicMock()
    mock_ssl_cls = MagicMock()
    mock_ssl_cls.return_value.__enter__.return_value = mock_server

    with patch("app.services.email.smtplib.SMTP_SSL", mock_ssl_cls):
        ok = await EmailService.send_password_reset_email("bob@example.com", "reset_tok_456")

    assert ok is True
    mock_ssl_cls.assert_called_once()
    mock_server.login.assert_called_once_with("user@gmail.com", "app-secret")
    mock_server.send_message.assert_called_once()
    sent_msg = mock_server.send_message.call_args[0][0]
    assert "http://172.198.59.158/reset-password?token=reset_tok_456" in sent_msg.get_body(
        preferencelist=("plain",)
    ).get_content()


@pytest.mark.asyncio
async def test_email_smtp_failure_returns_false_without_raising(monkeypatch):
    from app.services import email as email_mod

    monkeypatch.setattr(email_mod.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(email_mod.settings, "SMTP_USE_TLS", True)

    with patch(
        "app.services.email.smtplib.SMTP", side_effect=smtplib.SMTPConnectError(421, "Service down")
    ):
        ok = await EmailService.send_payment_failed_email("bob@example.com", "card_declined")

    assert ok is False
