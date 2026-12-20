"""Zero-knowledge operational alerting helpers for LLM/Vision/Worker components."""

import asyncio
import html
import logging
import os
import re
import smtplib
import socket
import ssl
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import Any

logger = logging.getLogger("openocr.ops.alerts")

_SECRET_PATTERNS = [
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"sk-[0-9A-Za-z_-]{8,}"),
    re.compile(r"ocr_(?:live|test)_[0-9A-Za-z_-]{8,}"),
    re.compile(r"(Bearer\s+)[^\s,;\"']+", re.IGNORECASE),
    re.compile(r"((?:api_?key|password|secret|token)\s*[:=]\s*)[^\s,;\"']+", re.IGNORECASE),
]


def redact_sensitive(text: str, max_len: int = 400) -> str:
    """Strips secret keys/tokens from operational alerts and logs."""
    cleaned = str(text or "")
    for pat in _SECRET_PATTERNS:
        if pat.groups >= 1:
            cleaned = pat.sub(r"\1[REDACTED]", cleaned)
        else:
            cleaned = pat.sub("[REDACTED]", cleaned)
    if len(cleaned) > max_len:
        cleaned = cleaned[: max_len - 3] + "..."
    return cleaned


_EMAIL_TONES: dict[str, tuple[str, str, str]] = {
    # (badge_bg, badge_border, badge_text) matching apps/web/src/app/globals.css
    "signal": ("#f5f3ff", "#ddd6fe", "#7c3aed"),
    "success": ("#f0fdf4", "#bbf7d0", "#16a34a"),
    "warning": ("#fffbeb", "#fde68a", "#d97706"),
    "error": ("#fef2f2", "#fecaca", "#dc2626"),
    "neutral": ("#f4f4f5", "#e4e4e7", "#27272a"),
}


def tone_for_ops_event(event_type: str) -> str:
    """Maps an operational event type to an OpenOCR semantic tone."""
    ev = (event_type or "").upper()
    if "RECOVERED" in ev and "AUTO_RECOVERED" not in ev:
        return "success"
    if "FALLBACK" in ev or "AUTO_RECOVERED" in ev or "RETRY" in ev:
        return "warning"
    if "OUTAGE" in ev or "DEAD_LETTER" in ev or "FAILED" in ev or "CRITICAL" in ev:
        return "error"
    return "signal"


def render_openocr_email_html(
    *,
    eyebrow: str,
    title: str,
    paragraphs: list[str],
    status_label: str | None = None,
    tone: str = "signal",
    cta_label: str | None = None,
    cta_url: str | None = None,
    metadata_rows: list[tuple[str, str]] | None = None,
    console_block: str | None = None,
    footnote: str | None = None,
    app_url: str | None = None,
) -> str:
    """Renders HTML emails coherent with OpenOCR's Archivist Light Table design system."""
    badge_bg, badge_border, badge_fg = _EMAIL_TONES.get(tone, _EMAIL_TONES["signal"])
    font_sans = (
        "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    )
    font_serif = "'Newsreader', Georgia, 'Times New Roman', Times, serif"
    font_mono = "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace"

    status_html = ""
    if status_label:
        status_html = (
            f'<span style="display:inline-block;padding:3px 8px;border-radius:6px;'
            f"border:1px solid {badge_border};background-color:{badge_bg};color:{badge_fg};"
            f"font-family:{font_mono};font-size:10px;font-weight:600;letter-spacing:0.08em;"
            f'text-transform:uppercase;line-height:1.4;">{html.escape(status_label)}</span>'
        )

    body_paragraphs_html = "".join(
        f'<p style="margin:0 0 14px 0;font-family:{font_sans};font-size:14px;'
        f'line-height:1.6;color:#27272a;">{html.escape(p)}</p>'
        for p in paragraphs
        if p
    )

    cta_html = ""
    if cta_label and cta_url:
        safe_url = html.escape(cta_url, quote=True)
        cta_html = (
            '<table role="presentation" cellspacing="0" cellpadding="0" border="0" '
            'style="margin:22px 0 18px 0;">'
            "<tr>"
            '<td style="border-radius:6px;background-color:#7c3aed;">'
            f'<a href="{safe_url}" target="_blank" '
            f'style="display:inline-block;padding:10px 18px;font-family:{font_sans};'
            "font-size:13px;font-weight:600;color:#ffffff;text-decoration:none;"
            f'border-radius:6px;border:1px solid #6d28d9;">{html.escape(cta_label)}</a>'
            "</td>"
            "</tr>"
            "</table>"
            f'<div style="margin:0 0 16px 0;padding:10px 12px;background-color:#f4f4f5;'
            f'border:1px solid #e4e4e7;border-radius:6px;">'
            f'<div style="font-family:{font_mono};font-size:10px;letter-spacing:0.08em;'
            f'text-transform:uppercase;color:#71717a;margin-bottom:4px;">Direct Link</div>'
            f'<a href="{safe_url}" style="font-family:{font_mono};font-size:11px;'
            f'color:#7c3aed;word-break:break-all;text-decoration:underline;">{safe_url}</a>'
            "</div>"
        )

    rows_html = ""
    if metadata_rows:
        tr_items = []
        for idx, (label, val) in enumerate(metadata_rows):
            border_top = "border-top:1px solid #e4e4e7;" if idx > 0 else ""
            tr_items.append(
                "<tr>"
                f'<td style="padding:9px 12px;{border_top}font-family:{font_mono};'
                'font-size:11px;color:#71717a;white-space:nowrap;vertical-align:top;'
                f'width:36%;">{html.escape(label)}</td>'
                f'<td style="padding:9px 12px;{border_top}font-family:{font_mono};'
                "font-size:12px;color:#09090b;font-weight:500;word-break:break-word;"
                f'font-variant-numeric:tabular-nums;">{html.escape(val)}</td>'
                "</tr>"
            )
        rows_html = (
            '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" '
            'style="margin:18px 0 16px 0;background-color:#f4f4f5;border:1px solid #e4e4e7;'
            'border-radius:6px;border-collapse:separate;border-spacing:0;">'
            + "".join(tr_items)
            + "</table>"
        )

    footnote_html = ""
    if footnote:
        footnote_html = (
            f'<p style="margin:14px 0 0 0;font-family:{font_sans};font-size:12px;'
            f'line-height:1.55;color:#71717a;">{html.escape(footnote)}</p>'
        )

    console_html = ""
    if console_block and console_block.strip():
        console_html = (
            '<div style="margin:16px 0 14px 0;background-color:#f4f4f5;'
            'border:1px solid #e4e4e7;border-radius:6px;overflow:hidden;">'
            f'<div style="padding:7px 12px;border-bottom:1px solid #e4e4e7;font-family:{font_mono};'
            'font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;'
            'color:#71717a;background-color:#fafafa;">Debug Console / Traceback</div>'
            f'<pre style="margin:0;padding:12px;font-family:{font_mono};font-size:11px;'
            'line-height:1.5;color:#09090b;white-space:pre-wrap;word-break:break-word;">'
            f"{html.escape(console_block)}</pre>"
            "</div>"
        )

    brand_link = html.escape((app_url or "").rstrip("/"), quote=True) if app_url else ""
    footer_right = (
        f'<a href="{brand_link}" style="font-family:{font_mono};font-size:11px;'
        'color:#7c3aed;text-decoration:none;">Open Workspace</a>'
        if brand_link
        else ""
    )

    return (
        "<!DOCTYPE html>"
        '<html lang="en">'
        "<head>"
        '<meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1.0">'
        f"<title>{html.escape(title)}</title>"
        "</head>"
        '<body style="margin:0;padding:0;background-color:#f4f4f5;color:#09090b;'
        f'-webkit-font-smoothing:antialiased;">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" '
        'style="background-color:#f4f4f5;padding:32px 16px;">'
        "<tr>"
        '<td align="center">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" '
        'style="max-width:580px;background-color:#ffffff;border:1px solid #e4e4e7;'
        'border-radius:8px;overflow:hidden;">'
        # Subtle Studio Hairline Top Accent (signal #7c3aed 2px rule)
        '<tr><td colspan="2" style="height:2px;background-color:#7c3aed;font-size:0;line-height:0;">&nbsp;</td></tr>'
        # Header Lockup matching Header.tsx: `//` dark mark + OpenOCR serif + v1.2 mono tag
        '<tr><td style="padding:18px 24px;border-bottom:1px solid #e4e4e7;">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">'
        "<tr>"
        '<td style="vertical-align:middle;">'
        '<table role="presentation" cellspacing="0" cellpadding="0" border="0">'
        "<tr>"
        '<td style="width:24px;height:24px;background-color:#09090b;color:#ffffff;'
        f"border-radius:4px;text-align:center;vertical-align:middle;font-family:{font_mono};"
        'font-size:11px;font-weight:700;letter-spacing:-0.03em;">//</td>'
        '<td style="padding-left:10px;vertical-align:middle;">'
        f'<span style="font-family:{font_serif};font-size:17px;font-weight:700;'
        'color:#09090b;letter-spacing:-0.02em;">OpenOCR</span>'
        f'&nbsp;<span style="display:inline-block;padding:2px 6px;border-radius:6px;'
        f'border:1px solid #e4e4e7;background-color:#f4f4f5;color:#71717a;font-family:{font_mono};'
        'font-size:10px;vertical-align:middle;">v1.2</span>'
        "</td>"
        "</tr>"
        "</table>"
        "</td>"
        f'<td align="right" style="vertical-align:middle;">{status_html}</td>'
        "</tr>"
        "</table>"
        "</td></tr>"
        # Main Content
        '<tr><td style="padding:26px 24px 24px 24px;">'
        f'<div style="margin:0 0 8px 0;font-family:{font_mono};font-size:11px;'
        f'font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;">'
        f"{html.escape(eyebrow)}</div>"
        f'<h1 style="margin:0 0 14px 0;font-family:{font_serif};font-size:22px;'
        f'font-weight:700;line-height:1.25;letter-spacing:-0.02em;color:#09090b;">'
        f"{html.escape(title)}</h1>"
        f"{body_paragraphs_html}"
        f"{cta_html}"
        f"{rows_html}"
        f"{console_html}"
        f"{footnote_html}"
        "</td></tr>"
        # Studio Footer
        '<tr><td style="padding:14px 24px;background-color:#fafafa;border-top:1px solid #e4e4e7;">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">'
        "<tr>"
        f'<td style="font-family:{font_mono};font-size:11px;color:#71717a;">'
        "OpenOCR // Light Table Studio"
        "</td>"
        f'<td align="right">{footer_right}</td>'
        "</tr>"
        "</table>"
        "</td></tr>"
        "</table>"
        "</td>"
        "</tr>"
        "</table>"
        "</body>"
        "</html>"
    )


def _send_direct_smtp(
    event_type: str,
    summary: str,
    details: dict[str, Any] | None,
    console_block: str | None = None,
) -> bool:
    """Standalone SMTP fallback when running outside the FastAPI package context."""
    to_email = os.environ.get("ALERT_EMAIL", "").strip()
    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    enabled = os.environ.get("OPS_ALERT_ENABLED", "true").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    if not enabled or not to_email:
        return False

    clean_event = event_type.replace("\r", "").replace("\n", "").strip()
    clean_summary = redact_sensitive(summary, max_len=500)
    timestamp = datetime.now(UTC).isoformat()
    host = socket.gethostname()
    metadata_rows: list[tuple[str, str]] = [
        ("Event", clean_event),
        ("Timestamp (UTC)", timestamp),
        ("Host", host),
    ]
    for k, v in (details or {}).items():
        clean_k = str(k).replace("\r", "").replace("\n", "").strip()
        metadata_rows.append((clean_k, redact_sensitive(str(v), max_len=350)))

    safe_console = redact_sensitive(console_block, max_len=1800) if console_block else ""
    lines = [f"OpenOCR Operational Alert: {clean_event}", "", clean_summary, ""]
    for k, v in metadata_rows:
        lines.append(f"- {k}: {v}")
    if safe_console:
        lines.extend(["", "--- Debug Console / Traceback ---", safe_console])
    text_body = "\n".join(lines) + "\n"

    if not smtp_host:
        logger.warning("[OPS ALERT] %s: %s", clean_event, clean_summary)
        return True

    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_password = os.environ.get("SMTP_PASSWORD", "")
    from_email = os.environ.get("SMTP_FROM_EMAIL", smtp_user).strip()
    from_name = os.environ.get("SMTP_FROM_NAME", "OpenOCR").replace("\r", "").replace("\n", "")
    port = int(os.environ.get("SMTP_PORT", "587"))
    use_ssl = os.environ.get("SMTP_USE_SSL", "false").lower() in {"1", "true", "yes"}
    use_tls = os.environ.get("SMTP_USE_TLS", "true").lower() in {"1", "true", "yes"}
    timeout = int(os.environ.get("SMTP_TIMEOUT_SECONDS", "15"))

    html_body = render_openocr_email_html(
        eyebrow="Operational Telemetry",
        title=clean_summary,
        paragraphs=[
            "Automated runtime monitoring on OpenOCR detected an operational state change requiring visibility."
        ],
        status_label=clean_event.replace("_", " "),
        tone=tone_for_ops_event(clean_event),
        metadata_rows=metadata_rows,
        console_block=safe_console or None,
        footnote="Secret keys, tokens, and document payloads are automatically redacted from all telemetry emails.",
        app_url=os.environ.get("APP_PUBLIC_URL") or os.environ.get("NEXT_PUBLIC_APP_URL") or None,
    )

    msg = EmailMessage()
    msg["From"] = f"{from_name} <{from_email}>" if from_name else from_email
    msg["To"] = to_email.replace("\r", "").replace("\n", "").strip()
    msg["Subject"] = f"[OpenOCR Alert] {clean_event}"
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    tls_ctx = ssl.create_default_context()
    if use_ssl:
        with smtplib.SMTP_SSL(smtp_host, port, timeout=timeout, context=tls_ctx) as srv:
            if smtp_user and smtp_password:
                srv.login(smtp_user, smtp_password)
            srv.send_message(msg)
    else:
        with smtplib.SMTP(smtp_host, port, timeout=timeout) as srv:
            if use_tls:
                srv.ehlo()
                srv.starttls(context=tls_ctx)
                srv.ehlo()
            if smtp_user and smtp_password:
                srv.login(smtp_user, smtp_password)
            srv.send_message(msg)
    return True


async def notify_ops_event(
    event_type: str,
    summary: str,
    details: dict[str, Any] | None = None,
    console_block: str | None = None,
) -> bool:
    """Safely sends an operational notification email (never raises)."""
    try:
        from app.services.email import EmailService

        return await EmailService.send_ops_alert_email(
            event_type=event_type,
            summary=summary,
            details=details,
            console_block=console_block,
        )
    except ImportError:
        try:
            return await asyncio.to_thread(
                _send_direct_smtp, event_type, summary, details, console_block
            )
        except Exception as exc:
            logger.error("Failed standalone ops alert '%s': %r", event_type, exc)
            return False
    except Exception as exc:
        logger.error("Failed ops alert '%s': %r", event_type, exc)
        return False


def _format_error_reason(error: BaseException | str) -> str:
    """Returns a non-empty redacted reason even when exceptions (e.g. httpx.ReadTimeout) have empty str()."""
    if isinstance(error, BaseException):
        detail = str(error).strip()
        raw = f"{type(error).__name__}: {detail}" if detail else f"{type(error).__name__} (empty exception message)"
    else:
        raw = str(error).strip() or "Unknown error"
    return redact_sensitive(raw, max_len=350)


async def notify_omniroute_fallback(
    stage: str,
    primary_base_url: str,
    primary_model: str,
    fallback_model: str,
    error: BaseException | str,
    extra_details: dict[str, Any] | None = None,
) -> bool:
    """Notifies ops whenever OmniRoute fails and Gemini fallback is invoked."""
    import traceback

    reason = _format_error_reason(error)
    details: dict[str, Any] = {
        "Stage": stage,
        "Primary Provider": "omniroute",
        "Primary Base URL": primary_base_url,
        "Primary Model": primary_model,
        "Fallback Provider": "gemini",
        "Fallback Model": fallback_model,
        "Failure Reason": reason,
    }
    if extra_details:
        details.update(extra_details)

    console_block: str | None = None
    if isinstance(error, BaseException):
        tb_txt = "".join(traceback.format_exception(type(error), error, error.__traceback__)).strip()
        if tb_txt:
            console_block = tb_txt

    return await notify_ops_event(
        event_type="OMNIROUTE_FAILED_GEMINI_FALLBACK_USED",
        summary=(
            f"OmniRoute failed during {stage} ({primary_model}); "
            f"automatically fell back to Gemini ({fallback_model})."
        ),
        details=details,
        console_block=console_block,
    )
