#!/usr/bin/env python3
"""Disaster Recovery (DR) Watchdog, Automated Backup & Outage Alerting for OpenOCR + OmniRoute.

Responsibilities:
1. Checks systemd services, HTTP health probes, Redis DLQ depth, and disk space.
2. Auto-restarts failed services (`omniroute`, `openocr-*`, `postgresql`, `redis-server`, `nginx`).
3. Emails ALERT_EMAIL on outages, failed auto-recoveries, recoveries, and backup failures,
   with persisted state deduplication to avoid alert floods during ongoing incidents.
4. Creates rotated compressed backups of PostgreSQL (`openocr`) and OmniRoute SQLite (`--backup`).
"""

from __future__ import annotations

import argparse
import asyncio
import gzip
import json
import logging
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
for p in (ROOT, ROOT / "apps" / "api", ROOT / "apps" / "worker", ROOT / "providers"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from providers.llm.alerts import notify_ops_event, redact_sensitive  # noqa: E402

logger = logging.getLogger("openocr.dr_watchdog")

MANAGED_SERVICES: tuple[tuple[str, str | None], ...] = (
    ("postgresql", None),
    ("redis-server", None),
    ("openocr-s3", None),
    ("omniroute", "omniroute_api"),
    ("openocr-api", "openocr_api_health"),
    ("openocr-worker", None),
    ("openocr-web", "openocr_web"),
    ("nginx", None),
)

DEFAULT_STATE_PATH = Path(os.environ.get("DR_STATE_PATH", "/var/lib/openocr/dr_state.json"))
DEFAULT_BACKUP_DIR = Path(os.environ.get("DR_BACKUP_DIR", "/var/backups/openocr"))
OMNIROUTE_SQLITE = Path(
    os.environ.get("OMNIROUTE_SQLITE_PATH", "/home/azureuser/.omniroute/storage.sqlite")
)
REMINDER_INTERVAL_SECONDS = 1800
DISK_ALERT_THRESHOLD_PCT = 90.0
STARTUP_GRACE_SECONDS = 20.0
STARTUP_REPROBE_DELAY_SECONDS = 5.0


def _probe_http(url: str, headers: dict[str, str] | None = None, timeout: float = 6.0) -> tuple[bool, str]:
    req = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode(errors="replace")
            return 200 <= resp.status < 300, f"HTTP {resp.status} ({len(body)} bytes)"
    except urllib.error.HTTPError as exc:
        return False, f"HTTP {exc.code}: {exc.reason}"
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"


def _is_unit_active(unit: str) -> tuple[bool, str]:
    try:
        proc = subprocess.run(
            ["systemctl", "is-active", unit],
            capture_output=True,
            text=True,
            timeout=5,
        )
        state = (proc.stdout or proc.stderr).strip() or "unknown"
        return proc.returncode == 0 and state == "active", state
    except Exception as exc:
        return False, f"systemctl_error: {exc}"


def _unit_uptime_seconds(unit: str) -> float | None:
    """Returns seconds since the systemd unit entered active state, or None if unavailable."""
    try:
        proc = subprocess.run(
            ["systemctl", "show", "-p", "ActiveEnterTimestampMonotonic", "--value", unit],
            capture_output=True,
            text=True,
            timeout=5,
        )
        raw = (proc.stdout or "").strip()
        if proc.returncode == 0 and raw.isdigit():
            enter_usec = int(raw)
            if enter_usec > 0:
                return max(0.0, time.monotonic() - (enter_usec / 1_000_000.0))
    except Exception:
        pass
    return None


def _restart_unit(unit: str) -> tuple[bool, str]:
    cmd = ["systemctl", "restart", unit] if os.geteuid() == 0 else ["sudo", "-n", "systemctl", "restart", unit]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout).strip()
            return False, f"restart exit={proc.returncode}: {err[:200]}"
        time.sleep(5)
        ok, state = _is_unit_active(unit)
        return ok, f"post-restart state={state}"
    except Exception as exc:
        return False, f"restart exception: {exc}"


def check_probes() -> dict[str, dict[str, Any]]:
    omni_key = os.environ.get("OMNIROUTE_API_KEY", "").strip()
    omni_headers = {"Authorization": f"Bearer {omni_key}"} if omni_key else {}
    omni_base = os.environ.get("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1").rstrip("/")

    checks = {
        "omniroute_api": _probe_http(f"{omni_base}/models", headers=omni_headers),
        "opencode_relay": _probe_http("http://127.0.0.1:20199/health"),
        "openocr_api_health": _probe_http("http://127.0.0.1:8001/health"),
        "openocr_web": _probe_http("http://127.0.0.1:3000/"),
    }
    return {name: {"ok": ok, "detail": detail} for name, (ok, detail) in checks.items()}


def check_disk_usage(path: str = "/") -> dict[str, Any]:
    usage = shutil.disk_usage(path)
    pct = round((usage.used / usage.total) * 100.0, 2)
    return {
        "ok": pct < DISK_ALERT_THRESHOLD_PCT,
        "used_pct": pct,
        "free_gb": round(usage.free / (1024**3), 2),
        "threshold_pct": DISK_ALERT_THRESHOLD_PCT,
    }


def _load_state(state_path: Path) -> dict[str, Any]:
    try:
        if state_path.exists():
            return json.loads(state_path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return {"active_incidents": {}, "last_dlq_count": 0}


def _save_state(state_path: Path, state: dict[str, Any]) -> None:
    try:
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps(state, indent=2), encoding="utf-8")
    except Exception as exc:
        logger.warning("Failed saving DR state to %s: %r", state_path, exc)


async def run_watchdog_tick(
    auto_recover: bool = True,
    state_path: Path = DEFAULT_STATE_PATH,
) -> dict[str, Any]:
    """Executes one DR health check + auto-recovery pass with stateful email notifications."""
    from worker.dlq import dlq_depth

    state = _load_state(state_path)
    active_incidents: dict[str, dict[str, Any]] = dict(state.get("active_incidents") or {})
    now_ts = time.time()

    probes = check_probes()
    disk = check_disk_usage("/")
    try:
        current_dlq = await dlq_depth()
    except Exception as exc:
        current_dlq = -1
        logger.warning("Failed querying Redis DLQ depth: %r", exc)

    service_results: dict[str, dict[str, Any]] = {}
    detected_failures: dict[str, str] = {}
    recovery_actions: list[str] = []

    for unit, probe_name in MANAGED_SERVICES:
        unit_ok, unit_state = _is_unit_active(unit)
        probe_ok = True
        probe_detail = "n/a"
        if probe_name and probe_name in probes:
            probe_ok = bool(probes[probe_name]["ok"])
            probe_detail = str(probes[probe_name]["detail"])

        # For omniroute, also flag if its opencode_relay sidecar is unresponsive
        extra_ok = True
        extra_detail = ""
        if unit == "omniroute":
            extra_ok = bool(probes["opencode_relay"]["ok"])
            extra_detail = f"; relay={probes['opencode_relay']['detail']}"

        healthy = unit_ok and probe_ok and extra_ok
        if not healthy and unit_ok:
            uptime_sec = _unit_uptime_seconds(unit)
            if uptime_sec is not None and uptime_sec < STARTUP_GRACE_SECONDS:
                logger.info(
                    "%s is freshly started (uptime=%.1fs < %.0fs); re-probing in %.0fs before alerting.",
                    unit,
                    uptime_sec,
                    STARTUP_GRACE_SECONDS,
                    STARTUP_REPROBE_DELAY_SECONDS,
                )
                await asyncio.sleep(STARTUP_REPROBE_DELAY_SECONDS)
                probes = check_probes()
                if probe_name and probe_name in probes:
                    probe_ok = bool(probes[probe_name]["ok"])
                    probe_detail = str(probes[probe_name]["detail"])
                if unit == "omniroute":
                    extra_ok = bool(probes["opencode_relay"]["ok"])
                    extra_detail = f"; relay={probes['opencode_relay']['detail']}"
                healthy = unit_ok and probe_ok and extra_ok

        service_results[unit] = {
            "healthy": healthy,
            "systemd": unit_state,
            "probe": probe_detail + extra_detail,
        }

        if not healthy:
            reason = f"systemd={unit_state}, probe={probe_detail}{extra_detail}"
            if auto_recover:
                rec_ok, rec_msg = _restart_unit(unit)
                recovery_actions.append(f"{unit}: {rec_msg}")
                probes_after = check_probes()
                recheck_probe = (
                    probes_after[probe_name]["ok"]
                    if probe_name and probe_name in probes_after
                    else True
                )
                if rec_ok and recheck_probe:
                    service_results[unit]["healthy"] = True
                    service_results[unit]["recovered"] = True
                    detected_failures[unit] = f"{reason} -> AUTO-RECOVERED ({rec_msg})"
                else:
                    detected_failures[unit] = f"{reason} -> RECOVERY FAILED ({rec_msg})"
            else:
                detected_failures[unit] = reason

    if not disk["ok"]:
        detected_failures["disk_root"] = (
            f"Root disk usage {disk['used_pct']}% >= {disk['threshold_pct']}% "
            f"({disk['free_gb']} GB free)"
        )

    # Alert on newly appearing or still-broken issues (respecting reminder cooldown)
    new_or_reminded: dict[str, str] = {}
    still_broken_components: set[str] = set()
    for comp, desc in detected_failures.items():
        is_still_down = comp == "disk_root" or not service_results.get(comp, {}).get("healthy")
        if is_still_down:
            still_broken_components.add(comp)
        prev = active_incidents.get(comp)
        if prev is None or (now_ts - float(prev.get("last_alert_ts", 0))) >= REMINDER_INTERVAL_SECONDS:
            new_or_reminded[comp] = desc
            if is_still_down:
                active_incidents[comp] = {
                    "first_seen_ts": prev.get("first_seen_ts", now_ts) if prev else now_ts,
                    "last_alert_ts": now_ts,
                    "detail": desc,
                }

    # Note any resolved incidents that were previously still down
    resolved_components = [
        comp for comp in list(active_incidents.keys()) if comp not in still_broken_components
    ]
    for comp in resolved_components:
        active_incidents.pop(comp, None)

    if new_or_reminded:
        event_type = "SYSTEM_OUTAGE_DETECTED" if still_broken_components else "SERVICE_DOWN_AUTO_RECOVERED"
        await notify_ops_event(
            event_type=event_type,
            summary=(
                f"Detected {len(new_or_reminded)} infrastructure/service issue(s): "
                + ", ".join(sorted(new_or_reminded.keys()))
            ),
            details={
                "Affected Components": json.dumps(new_or_reminded),
                "Recovery Actions": "; ".join(recovery_actions) or "None",
                "DLQ Depth": current_dlq,
                "Root Disk": f"{disk['used_pct']}% used ({disk['free_gb']} GB free)",
            },
        )
    elif resolved_components:
        await notify_ops_event(
            event_type="SYSTEM_RECOVERED",
            summary=f"Previously degraded components recovered: {', '.join(sorted(resolved_components))}",
            details={
                "Recovered": ", ".join(sorted(resolved_components)),
                "DLQ Depth": current_dlq,
            },
        )

    state["active_incidents"] = active_incidents
    state["last_dlq_count"] = max(current_dlq, 0)
    state["last_check_utc"] = datetime.now(UTC).isoformat()
    _save_state(state_path, state)

    return {
        "timestamp": state["last_check_utc"],
        "healthy": len(detected_failures) == 0,
        "services": service_results,
        "probes": probes,
        "disk": disk,
        "dlq_depth": current_dlq,
        "detected_failures": detected_failures,
        "recovery_actions": recovery_actions,
    }


def run_dr_backup(
    backup_root: Path = DEFAULT_BACKUP_DIR,
    keep: int = 7,
) -> Path:
    """Creates a compressed snapshot of PostgreSQL DB + OmniRoute SQLite state."""
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    snap_dir = backup_root / stamp
    snap_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(backup_root, 0o700)
    os.chmod(snap_dir, 0o700)

    # 1. PostgreSQL dump
    db_url = os.environ.get("DATABASE_URL_SYNC") or os.environ.get("DATABASE_URL", "")
    # Normalize asyncpg URL to libpq URI if needed
    pg_uri = db_url.replace("postgresql+asyncpg://", "postgresql://").replace(
        "postgresql+psycopg2://", "postgresql://"
    )
    pg_out = snap_dir / "openocr_postgres.sql.gz"
    cmd = ["pg_dump", pg_uri] if pg_uri else ["sudo", "-n", "-u", "postgres", "pg_dump", "openocr"]
    proc = subprocess.run(cmd, capture_output=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"pg_dump failed: {redact_sensitive(proc.stderr.decode(errors='replace'))}")
    with gzip.open(pg_out, "wb") as gz:
        gz.write(proc.stdout)
    os.chmod(pg_out, 0o600)

    # 2. Hot SQLite backup for OmniRoute
    if OMNIROUTE_SQLITE.exists():
        tmp_sqlite = snap_dir / "omniroute_storage.sqlite"
        with sqlite3.connect(str(OMNIROUTE_SQLITE)) as src, sqlite3.connect(str(tmp_sqlite)) as dst:
            src.backup(dst)
        sqlite_gz = snap_dir / "omniroute_storage.sqlite.gz"
        with tmp_sqlite.open("rb") as f_in, gzip.open(sqlite_gz, "wb") as f_out:
            shutil.copyfileobj(f_in, f_out)
        tmp_sqlite.unlink(missing_ok=True)
        os.chmod(sqlite_gz, 0o600)

    # 3. Rotate oldest backups
    snapshots = sorted([p for p in backup_root.iterdir() if p.is_dir()], key=lambda p: p.name)
    for old_dir in snapshots[:-keep]:
        shutil.rmtree(old_dir, ignore_errors=True)

    logger.info("DR backup snapshot saved to %s", snap_dir)
    return snap_dir


async def _main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    parser = argparse.ArgumentParser(description="OpenOCR Disaster Recovery Watchdog")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--check", action="store_true", help="Run watchdog check & auto-recover")
    group.add_argument("--status", action="store_true", help="Read-only health status check")
    group.add_argument("--backup", action="store_true", help="Create rotated DB + OmniRoute backup")
    args = parser.parse_args()

    if args.backup:
        try:
            snap = run_dr_backup()
            print(json.dumps({"ok": True, "snapshot": str(snap)}))
            return 0
        except Exception as exc:
            await notify_ops_event(
                event_type="DR_BACKUP_FAILED",
                summary="Automated Disaster Recovery backup failed.",
                details={"Error": redact_sensitive(str(exc), max_len=350)},
            )
            print(json.dumps({"ok": False, "error": redact_sensitive(str(exc))}), file=sys.stderr)
            return 1

    report = await run_watchdog_tick(auto_recover=args.check)
    print(json.dumps(report, indent=2))
    return 0 if report["healthy"] else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))
