"""Email notification service with SMTP transport, failure isolation, and PII masking."""

import asyncio
import html
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.config import settings

logger = logging.getLogger("openocr.services.email")


def mask_email(email: str) -> str:
    """Masks an email address for safe logging (e.g., j***e@example.com)."""
    try:
        user, domain = email.split("@", 1)
        if len(user) <= 2:
            masked_user = user[0] + "*"
        else:
            masked_user = user[0] + "*" * (len(user) - 2) + user[-1]
        return f"{masked_user}@{domain}"
    except Exception:
        return "***@***"


def _sanitize_header(value: str) -> str:
    """Strips CR/LF characters to prevent SMTP header injection."""
    return value.replace("\r", "").replace("\n", "").strip()


def _get_app_base_url() -> str:
    """Resolves the canonical public web URL for email action links."""
    base = (
        settings.APP_PUBLIC_URL
        or settings.NEXT_PUBLIC_APP_URL
        or (settings.CORS_ORIGINS[0] if settings.CORS_ORIGINS else "http://localhost:3000")
    )
    return base.rstrip("/")


def _send_smtp_sync(
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> None:
    """Synchronously builds and delivers a transactional email over SMTP."""
    if "\r" in to_email or "\n" in to_email:
        raise ValueError("Invalid recipient email address")

    from_email = _sanitize_header(settings.SMTP_FROM_EMAIL or settings.SMTP_USER)
    from_name = _sanitize_header(settings.SMTP_FROM_NAME or "OpenOCR")
    clean_subject = _sanitize_header(subject)
    clean_to = _sanitize_header(to_email)

    msg = EmailMessage()
    msg["From"] = f"{from_name} <{from_email}>" if from_name else from_email
    msg["To"] = clean_to
    msg["Subject"] = clean_subject
    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    host = settings.SMTP_HOST.strip()
    port = settings.SMTP_PORT
    timeout = settings.SMTP_TIMEOUT_SECONDS
    tls_context = ssl.create_default_context()

    if settings.SMTP_USE_SSL:
        with smtplib.SMTP_SSL(host, port, timeout=timeout, context=tls_context) as server:
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=timeout) as server:
            if settings.SMTP_USE_TLS:
                server.ehlo()
                server.starttls(context=tls_context)
                server.ehlo()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)


class EmailService:
    """
    Handles transactional security and billing emails:
    - Verification tokens
    - Password reset links
    - Account lockout warnings
    - Existing account alerts (anti-enumeration)
    - Password change confirmations
    - Payment receipts, failures, and subscription cancellations

    Fails safely: Never raises unhandled exceptions to client requests.
    """

    @classmethod
    async def _dispatch_email(
        cls,
        email: str,
        subject: str,
        text_body: str,
        html_body: str | None,
        dev_log: str,
        level: str = "info",
    ) -> bool:
        masked = mask_email(email)
        try:
            if not settings.SMTP_HOST.strip():
                log_fn = getattr(logger, level, logger.info)
                log_fn(dev_log)
                return True

            await asyncio.to_thread(_send_smtp_sync, email, subject, text_body, html_body)
            logger.info(f"[EMAIL DISPATCH] Sent '{subject}' via SMTP to {masked}.")
            return True
        except Exception as exc:
            logger.error(f"Failed to dispatch '{subject}' email to {masked}: {exc!r}")
            return False

    @classmethod
    async def send_verification_email(cls, email: str, raw_token: str) -> bool:
        masked = mask_email(email)
        verify_url = f"{_get_app_base_url()}/verify-email?token={raw_token}"
        safe_url = html.escape(verify_url, quote=True)
        text_body = (
            "Welcome to OpenOCR.\n\n"
            "Please confirm your email address by opening the link below:\n"
            f"{verify_url}\n\n"
            "This verification link expires in 24 hours. "
            "If you did not create an OpenOCR account, you can ignore this email.\n"
        )
        html_body = (
            "<p>Welcome to <strong>OpenOCR</strong>.</p>"
            "<p>Please confirm your email address by clicking the link below:</p>"
            f'<p><a href="{safe_url}">Confirm Email Address</a></p>'
            "<p>This verification link expires in 24 hours. "
            "If you did not create an OpenOCR account, you can ignore this email.</p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="Verify your OpenOCR email address",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Verification email sent to {masked}. Action URL: {verify_url}",
        )

    @classmethod
    async def send_password_reset_email(cls, email: str, raw_token: str) -> bool:
        masked = mask_email(email)
        reset_url = f"{_get_app_base_url()}/reset-password?token={raw_token}"
        safe_url = html.escape(reset_url, quote=True)
        text_body = (
            "A password reset was requested for your OpenOCR account.\n\n"
            "Open the link below to choose a new password:\n"
            f"{reset_url}\n\n"
            "This link expires in 15 minutes. If you did not request this, you can safely ignore this email.\n"
        )
        html_body = (
            "<p>A password reset was requested for your OpenOCR account.</p>"
            f'<p><a href="{safe_url}">Reset Password</a></p>'
            "<p>This link expires in 15 minutes. If you did not request this, you can safely ignore this email.</p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="Reset your OpenOCR password",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Password reset link sent to {masked}. Action URL: {reset_url}",
        )

    @classmethod
    async def send_existing_account_notification(cls, email: str) -> bool:
        masked = mask_email(email)
        login_url = f"{_get_app_base_url()}/login"
        safe_url = html.escape(login_url, quote=True)
        text_body = (
            "Someone attempted to sign up for OpenOCR using your email address.\n\n"
            f"You already have an OpenOCR account. You can sign in at:\n{login_url}\n"
        )
        html_body = (
            "<p>Someone attempted to sign up for OpenOCR using your email address.</p>"
            f'<p>You already have an OpenOCR account. <a href="{safe_url}">Sign in here</a>.</p>'
        )
        return await cls._dispatch_email(
            email=email,
            subject="OpenOCR account notification",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Sent 'You already have an OpenOCR account' notification to {masked}.",
        )

    @classmethod
    async def send_lockout_warning_email(cls, email: str, locked_until_str: str) -> bool:
        masked = mask_email(email)
        safe_locked_until = html.escape(locked_until_str)
        text_body = (
            "Your OpenOCR account was temporarily locked due to multiple consecutive failed login attempts.\n\n"
            f"Lockout expires at: {locked_until_str}\n"
        )
        html_body = (
            "<p>Your OpenOCR account was temporarily locked due to multiple consecutive failed login attempts.</p>"
            f"<p>Lockout expires at: <code>{safe_locked_until}</code></p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="Security alert: OpenOCR account temporarily locked",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Account lockout alert sent to {masked}. Locked until: {locked_until_str}",
            level="warning",
        )

    @classmethod
    async def send_password_changed_notification(cls, email: str) -> bool:
        masked = mask_email(email)
        text_body = (
            "Your OpenOCR account password was changed and all active sessions were revoked.\n\n"
            "If you did not perform this change, please reset your password immediately.\n"
        )
        html_body = (
            "<p>Your OpenOCR account password was changed and all active sessions were revoked.</p>"
            "<p>If you did not perform this change, please reset your password immediately.</p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="Your OpenOCR password was changed",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Sent 'Your password was changed' alert to {masked}.",
        )

    @classmethod
    async def send_payment_receipt_email(
        cls,
        email: str,
        invoice_number: str,
        amount_display: str,
        plan_name: str,
        credits_granted: int,
    ) -> bool:
        masked = mask_email(email)
        text_body = (
            f"Thank you for your OpenOCR payment.\n\n"
            f"Invoice: {invoice_number}\n"
            f"Plan: {plan_name}\n"
            f"Amount: {amount_display}\n"
            f"Credits Granted: +{credits_granted}\n"
        )
        html_body = (
            "<p>Thank you for your OpenOCR payment.</p>"
            "<ul>"
            f"<li><strong>Invoice:</strong> {html.escape(invoice_number)}</li>"
            f"<li><strong>Plan:</strong> {html.escape(plan_name)}</li>"
            f"<li><strong>Amount:</strong> {html.escape(amount_display)}</li>"
            f"<li><strong>Credits Granted:</strong> +{credits_granted}</li>"
            "</ul>"
        )
        return await cls._dispatch_email(
            email=email,
            subject=f"OpenOCR Payment Receipt ({invoice_number})",
            text_body=text_body,
            html_body=html_body,
            dev_log=(
                f"[EMAIL DISPATCH] Payment receipt for {invoice_number} sent to {masked}. "
                f"Amount: {amount_display}, Plan: {plan_name}, Credits: +{credits_granted}"
            ),
        )

    @classmethod
    async def send_payment_failed_email(cls, email: str, reason: str = "") -> bool:
        masked = mask_email(email)
        text_body = (
            "We could not process your recent OpenOCR payment.\n\n"
            f"Reason: {reason or 'Payment declined or expired'}\n"
        )
        html_body = (
            "<p>We could not process your recent OpenOCR payment.</p>"
            f"<p><strong>Reason:</strong> {html.escape(reason or 'Payment declined or expired')}</p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="OpenOCR payment failed",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[EMAIL DISPATCH] Payment failure notification sent to {masked}. Reason: {reason}",
            level="warning",
        )

    @classmethod
    async def send_subscription_canceled_email(
        cls, email: str, end_date: str, plan_name: str = ""
    ) -> bool:
        masked = mask_email(email)
        text_body = (
            f"Your OpenOCR subscription ({plan_name or 'Plan'}) cancellation is confirmed.\n\n"
            f"Your access remains active until: {end_date}\n"
        )
        html_body = (
            f"<p>Your OpenOCR subscription ({html.escape(plan_name or 'Plan')}) cancellation is confirmed.</p>"
            f"<p>Your access remains active until: <strong>{html.escape(end_date)}</strong></p>"
        )
        return await cls._dispatch_email(
            email=email,
            subject="OpenOCR subscription cancellation confirmed",
            text_body=text_body,
            html_body=html_body,
            dev_log=(
                f"[EMAIL DISPATCH] Subscription ({plan_name}) cancellation confirmation sent to {masked}. "
                f"Active until: {end_date}"
            ),
        )
