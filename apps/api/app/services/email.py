"""Email notification service with SMTP transport, failure isolation, and PII masking."""

import asyncio
import logging
import os
import smtplib
import socket
import ssl
import sys
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import Any

from app.config import settings
from app.security.password import is_reserved_email_domain

from providers.llm.alerts import (
    redact_sensitive,
    render_openocr_email_html,
    tone_for_ops_event,
)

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

            if (
                "@" in email
                and is_reserved_email_domain(email.rsplit("@", 1)[1])
                and (
                    "pytest" not in sys.modules
                    or os.environ.get("OPENOCR_STRICT_EMAIL_DOMAINS_IN_TESTS") == "1"
                )
            ):
                logger.warning(f"[EMAIL DISPATCH] Skipped '{subject}' to reserved non-routable domain ({masked}).")
                return False

            await asyncio.to_thread(_send_smtp_sync, email, subject, text_body, html_body)
            logger.info(f"[EMAIL DISPATCH] Sent '{subject}' via SMTP to {masked}.")
            return True
        except Exception as exc:
            logger.error(f"Failed to dispatch '{subject}' email to {masked}: {exc!r}")
            return False

    @classmethod
    async def send_verification_email(cls, email: str, raw_token: str) -> bool:
        masked = mask_email(email)
        base_url = _get_app_base_url()
        verify_url = f"{base_url}/verify-email?token={raw_token}"
        text_body = (
            "Welcome to OpenOCR.\n\n"
            "Please confirm your email address by opening the link below:\n"
            f"{verify_url}\n\n"
            "This verification link expires in 24 hours. "
            "If you did not create an OpenOCR account, you can ignore this email.\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Account Verification",
            title="Confirm your email address",
            paragraphs=[
                "Welcome to OpenOCR. Confirm your email address below to activate your Light Table Studio account and start an authenticated session immediately.",
            ],
            status_label="Action Required",
            tone="signal",
            cta_label="Confirm Email Address",
            cta_url=verify_url,
            metadata_rows=[
                ("Account", email),
                ("Link Validity", "24 hours (single-use)"),
            ],
            footnote="If you did not create an OpenOCR account, you can safely ignore this message.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        reset_url = f"{base_url}/reset-password?token={raw_token}"
        text_body = (
            "A password reset was requested for your OpenOCR account.\n\n"
            "Open the link below to choose a new password:\n"
            f"{reset_url}\n\n"
            "This link expires in 15 minutes. If you did not request this, you can safely ignore this email.\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Account Security",
            title="Reset your OpenOCR password",
            paragraphs=[
                "We received a request to reset the password for your OpenOCR account. Use the button below to choose a new password.",
            ],
            status_label="Password Reset",
            tone="signal",
            cta_label="Reset Password",
            cta_url=reset_url,
            metadata_rows=[
                ("Account", email),
                ("Link Validity", "15 minutes (single-use)"),
            ],
            footnote="If you did not request a password reset, no changes have been made and you can safely ignore this email.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        login_url = f"{base_url}/login"
        text_body = (
            "Someone attempted to sign up for OpenOCR using your email address.\n\n"
            f"You already have an OpenOCR account. You can sign in at:\n{login_url}\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Account Notice",
            title="You already have an OpenOCR account",
            paragraphs=[
                "Someone attempted to register a new OpenOCR account using this email address.",
                "Your existing account remains active and unchanged. You can sign in directly using your password.",
            ],
            status_label="Existing Account",
            tone="neutral",
            cta_label="Sign in to OpenOCR",
            cta_url=login_url,
            footnote="If this was not you, no further action is needed.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        text_body = (
            "Your OpenOCR account was temporarily locked due to multiple consecutive failed login attempts.\n\n"
            f"Lockout expires at: {locked_until_str}\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Security Alert",
            title="Account access temporarily paused",
            paragraphs=[
                "Your OpenOCR account was temporarily locked after consecutive failed login attempts to protect against unauthorized access.",
            ],
            status_label="Locked",
            tone="error",
            cta_label="Reset Password",
            cta_url=f"{base_url}/reset-password",
            metadata_rows=[
                ("Account", email),
                ("Lockout Expires", locked_until_str),
            ],
            footnote="If you forgot your password, you can initiate a password reset at any time.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        text_body = (
            "Your OpenOCR account password was changed and all active sessions were revoked.\n\n"
            "If you did not perform this change, please reset your password immediately.\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Security Confirmation",
            title="Your OpenOCR password was changed",
            paragraphs=[
                "Your account password was updated and all previously active sessions were revoked for security.",
            ],
            status_label="Sessions Revoked",
            tone="warning",
            cta_label="Sign in to OpenOCR",
            cta_url=f"{base_url}/login",
            metadata_rows=[
                ("Account", email),
                ("Session Policy", "All prior sessions invalidated"),
            ],
            footnote="If you did not authorize this change, reset your password immediately.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        text_body = (
            f"Thank you for your OpenOCR payment.\n\n"
            f"Invoice: {invoice_number}\n"
            f"Plan: {plan_name}\n"
            f"Amount: {amount_display}\n"
            f"Credits Granted: +{credits_granted}\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Billing Receipt",
            title="Payment confirmed for OpenOCR",
            paragraphs=[
                "Your payment has been processed cleanly and your extraction credits have been posted to your account ledger.",
            ],
            status_label="Paid",
            tone="success",
            cta_label="View Billing & Credits",
            cta_url=f"{base_url}/billing",
            metadata_rows=[
                ("Invoice", invoice_number),
                ("Plan", plan_name),
                ("Amount Paid", amount_display),
                ("Credits Granted", f"+{credits_granted:,}"),
            ],
            footnote="Keep this receipt for your accounting records. Credits are available immediately across the API and Light Table Studio.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        clean_reason = reason or "Payment declined or expired"
        text_body = (
            "We could not process your recent OpenOCR payment.\n\n"
            f"Reason: {clean_reason}\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Billing Notice",
            title="We could not process your payment",
            paragraphs=[
                "Your recent OpenOCR payment attempt was not completed and no charges were settled.",
            ],
            status_label="Payment Failed",
            tone="error",
            cta_label="Retry in Billing",
            cta_url=f"{base_url}/billing",
            metadata_rows=[
                ("Account", email),
                ("Reason", clean_reason),
            ],
            footnote="You can retry checkout or choose another payment method from your Billing page.",
            app_url=base_url,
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
        base_url = _get_app_base_url()
        display_plan = plan_name or "Plan"
        text_body = (
            f"Your OpenOCR subscription ({display_plan}) cancellation is confirmed.\n\n"
            f"Your access remains active until: {end_date}\n"
        )
        html_body = render_openocr_email_html(
            eyebrow="Subscription Update",
            title="Subscription cancellation confirmed",
            paragraphs=[
                f"Your {display_plan} subscription has been set to cancel at the end of the current billing period. Your existing credits and plan access remain active until the date below.",
            ],
            status_label="Canceled",
            tone="neutral",
            cta_label="Manage Billing",
            cta_url=f"{base_url}/billing",
            metadata_rows=[
                ("Plan", display_plan),
                ("Access Active Until", end_date),
            ],
            footnote="You can reactivate or switch plans anytime in OpenOCR Billing.",
            app_url=base_url,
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

    @classmethod
    async def send_ops_alert_email(
        cls,
        event_type: str,
        summary: str,
        details: dict[str, Any] | None = None,
        to_email: str | None = None,
        console_block: str | None = None,
    ) -> bool:
        """Sends an operational failure/fallback/recovery notification to the admin email."""
        enabled_env = os.environ.get("OPS_ALERT_ENABLED")
        enabled = settings.OPS_ALERT_ENABLED
        if enabled_env is not None and enabled_env.strip():
            enabled = enabled and (enabled_env.strip().lower() in {"1", "true", "yes", "on"})
        if not enabled:
            return False

        target = (to_email or settings.ALERT_EMAIL or os.environ.get("ALERT_EMAIL", "") or "").strip()
        if not target:
            logger.debug(f"Skipping ops alert '{event_type}': ALERT_EMAIL not configured.")
            return False

        clean_event = _sanitize_header(event_type or "OPS_ALERT")
        clean_summary = redact_sensitive(summary, max_len=500)
        safe_console = redact_sensitive(console_block, max_len=1800) if console_block else ""
        timestamp = datetime.now(UTC).isoformat()
        host = socket.gethostname()

        safe_details: list[tuple[str, str]] = [
            ("Event", clean_event),
            ("Timestamp (UTC)", timestamp),
            ("Host", host),
        ]
        for k, v in (details or {}).items():
            safe_details.append((_sanitize_header(str(k)), redact_sensitive(str(v), max_len=350)))

        lines = [f"OpenOCR Operational Alert: {clean_event}", "", clean_summary, ""]
        for k, v in safe_details:
            lines.append(f"- {k}: {v}")
        if safe_console:
            lines.extend(["", "--- Debug Console / Traceback ---", safe_console])
        text_body = "\n".join(lines) + "\n"

        html_body = render_openocr_email_html(
            eyebrow="Operational Telemetry",
            title=clean_summary,
            paragraphs=[
                "Automated monitoring for OpenOCR logged an operational event requiring review.",
            ],
            status_label=clean_event.replace("_", " "),
            tone=tone_for_ops_event(clean_event),
            metadata_rows=safe_details,
            console_block=safe_console or None,
            footnote="Secret keys, tokens, and document payloads are redacted automatically from telemetry alerts.",
            app_url=_get_app_base_url(),
        )

        masked = mask_email(target)
        return await cls._dispatch_email(
            email=target,
            subject=f"[OpenOCR Alert] {clean_event}",
            text_body=text_body,
            html_body=html_body,
            dev_log=f"[OPS ALERT DISPATCH] {clean_event} -> {masked}: {clean_summary}",
            level="warning",
        )
