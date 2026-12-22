"""Multi-signal anonymous guest credit tracking & restriction engine (Redis + IP + HMAC cookie + device fingerprint)."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import secrets
import sys
import time
from dataclasses import dataclass

import redis.asyncio as aioredis
from app.config import settings
from app.logging import logger
from fastapi import Request

GUEST_COOKIE_NAME = "openocr_guest_id"
_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 3600  # 30 days
_NO_KEY = "__none__"

# Atomic Lua script: computes monotonic max across IP, signed cookie, and device buckets.
# When ARGV[1] (pages) > 0, checks remaining >= pages and updates all active buckets atomically.
_GUEST_QUOTA_LUA = """
local used = 0
for i = 1, 3 do
  local k = KEYS[i]
  if k and k ~= "__none__" then
    local v = tonumber(redis.call("GET", k) or "0") or 0
    if v > used then
      used = v
    end
  end
end

local pages = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local remaining = math.max(0, limit - used)

if pages <= 0 then
  return {1, used, remaining}
end

if remaining < pages then
  return {0, used, remaining}
end

local new_used = used + pages
for i = 1, 3 do
  local k = KEYS[i]
  if k and k ~= "__none__" then
    redis.call("SET", k, tostring(new_used), "EX", ttl)
  end
end

local new_remaining = math.max(0, limit - new_used)
return {1, new_used, new_remaining}
"""

_redis_client: aioredis.Redis | None = None
_memory_lock = asyncio.Lock()
_memory_buckets: dict[str, tuple[int, float]] = {}
_memory_gid_ips: dict[str, list[str]] = {}


def reset_guest_quota_memory_store() -> None:
    """Clears in-memory guest quota fallback buckets (used during automated test runs)."""
    _memory_buckets.clear()
    _memory_gid_ips.clear()


def _signing_secret() -> bytes:
    secret = (settings.API_SECRET_KEY or "openocr-guest-secret").encode("utf-8")
    return secret


def _hmac_key(namespace: str, value: str) -> str:
    digest = hmac.new(
        _signing_secret(),
        f"guest:{namespace}:{value}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"openocr:guest:{namespace}:{digest}"


def mint_guest_token() -> str:
    """Creates a signed opaque visitor token (`<hex32>.<hmac32>`) for HttpOnly cookie persistence."""
    raw = secrets.token_hex(16)
    sig = hmac.new(_signing_secret(), f"gid:{raw}".encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    return f"{raw}.{sig}"


def verify_guest_token(token: str | None) -> str | None:
    """Verifies a signed guest visitor token and returns the raw identifier, or None if invalid."""
    if not token or "." not in token:
        return None
    parts = token.strip().split(".", 1)
    if len(parts) != 2:
        return None
    raw, sig = parts
    if len(raw) != 32 or len(sig) != 32:
        return None
    expected = hmac.new(
        _signing_secret(), f"gid:{raw}".encode("utf-8"), hashlib.sha256
    ).hexdigest()[:32]
    if hmac.compare_digest(sig, expected):
        return raw
    return None


def _normalize_ip_and_subnet(raw_ip: str | None) -> tuple[str, str]:
    """
    Normalizes client IP and coarse regional subnet:
    - Unwraps IPv4-mapped IPv6 addresses (`::ffff:1.2.3.4` -> `1.2.3.4`).
    - Groups global IPv6 addresses by `/64` prefix to defeat OS IPv6 privacy address rotation.
    - Returns `(normalized_ip_bucket, regional_subnet_prefix)`.
    """
    candidate = (raw_ip or "").split(",", 1)[0].strip() or "127.0.0.1"
    try:
        ip_obj = ipaddress.ip_address(candidate)
        if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
            ip_obj = ip_obj.ipv4_mapped

        if isinstance(ip_obj, ipaddress.IPv6Address):
            if ip_obj.is_loopback:
                return "::1", "::1/128"
            ip_net = str(ipaddress.ip_network(f"{ip_obj}/64", strict=False))
            sub_net = str(ipaddress.ip_network(f"{ip_obj}/48", strict=False))
            return ip_net, sub_net

        ipv4_str = str(ip_obj)
        sub_net = str(ipaddress.ip_network(f"{ip_obj}/16", strict=False))
        return ipv4_str, sub_net
    except ValueError:
        return candidate[:64], "unknown"


def extract_client_ip(request: Request, override_ip: str | None = None) -> str:
    """Resolves the client IP from reverse-proxy headers or socket peer address."""
    if override_ip and override_ip.strip():
        return override_ip.strip()
    real_ip = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
    if real_ip and real_ip.strip():
        return real_ip.strip()
    fwd_for = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if fwd_for and fwd_for.strip():
        return fwd_for.split(",", 1)[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _build_redis_keys(
    *,
    client_ip: str,
    guest_raw_id: str | None,
    fingerprint: str | None,
    user_agent: str | None,
) -> list[str]:
    norm_ip, subnet = _normalize_ip_and_subnet(client_ip)
    ip_key = _hmac_key("ip", norm_ip)
    gid_key = _hmac_key("gid", guest_raw_id) if guest_raw_id else _NO_KEY

    clean_fp = (fingerprint or "").strip()[:128]
    if clean_fp:
        ua_norm = (user_agent or "").strip()[:120]
        dev_key = _hmac_key("dev", f"{subnet}|{ua_norm}|{clean_fp}")
    else:
        dev_key = _NO_KEY

    return [ip_key, gid_key, dev_key]


def _get_redis_client() -> aioredis.Redis | None:
    """Returns shared Redis client (or None during pytest runs so tests stay isolated)."""
    if "pytest" in sys.modules:
        return None
    global _redis_client
    if _redis_client is None:
        _redis_client = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
    return _redis_client


async def _run_memory_quota(
    keys: list[str],
    gid_raw_key: str,
    ip_key: str,
    pages: int,
    limit: int,
    ttl: int,
) -> tuple[bool, int, int]:
    now = time.monotonic()
    async with _memory_lock:
        used = 0
        for k in keys:
            if k == _NO_KEY:
                continue
            item = _memory_buckets.get(k)
            if item:
                val, exp = item
                if exp > now:
                    used = max(used, val)
                else:
                    _memory_buckets.pop(k, None)

        remaining = max(0, limit - used)
        if pages <= 0:
            return True, used, remaining
        if remaining < pages:
            return False, used, remaining

        new_used = used + pages
        exp_ts = now + ttl
        for k in keys:
            if k != _NO_KEY:
                _memory_buckets[k] = (new_used, exp_ts)

        # Sync prior IPs linked to this guest session so toggling VPN on/off doesn't restore quota
        if gid_raw_key != _NO_KEY:
            linked_ips = _memory_gid_ips.setdefault(gid_raw_key, [])
            if ip_key not in linked_ips and len(linked_ips) < 3:
                linked_ips.append(ip_key)
            for peer_ip_key in linked_ips:
                prev_item = _memory_buckets.get(peer_ip_key)
                prev_val = prev_item[0] if prev_item and prev_item[1] > now else 0
                if new_used > prev_val:
                    _memory_buckets[peer_ip_key] = (new_used, exp_ts)

        return True, new_used, max(0, limit - new_used)


async def _eval_quota(
    keys: list[str],
    gid_hash_suffix: str | None,
    pages: int,
    limit: int,
    ttl: int,
) -> tuple[bool, int, int]:
    client = _get_redis_client()
    if client is not None:
        try:
            res = await client.eval(_GUEST_QUOTA_LUA, 3, keys[0], keys[1], keys[2], pages, limit, ttl)
            allowed = bool(int(res[0]))
            used = int(res[1])
            remaining = int(res[2])
            if allowed and pages > 0 and gid_hash_suffix:
                peer_set_key = f"openocr:guest:gid_ips:{gid_hash_suffix}"
                try:
                    existing_peers = await client.lrange(peer_set_key, 0, 2)
                    if keys[0] not in existing_peers and len(existing_peers) < 3:
                        await client.rpush(peer_set_key, keys[0])
                        existing_peers.append(keys[0])
                    await client.expire(peer_set_key, ttl)
                    for peer_ip_key in existing_peers:
                        if peer_ip_key != keys[0]:
                            await client.set(peer_ip_key, str(used), ex=ttl)
                except Exception:
                    pass
            return allowed, used, remaining
        except Exception as exc:
            logger.warning(f"Guest quota Redis fallback triggered: {exc!r}")

    return await _run_memory_quota(keys, keys[1], keys[0], pages, limit, ttl)


@dataclass
class GuestQuotaResult:
    allowed: bool
    credits_used: int
    credits_remaining: int
    guest_limit: int
    limit_reached: bool
    signup_bonus_credits: int
    guest_cookie_value: str


async def evaluate_guest_quota(
    request: Request,
    *,
    pages: int = 0,
    override_ip: str | None = None,
    override_guest_cookie: str | None = None,
    override_fingerprint: str | None = None,
    override_user_agent: str | None = None,
) -> GuestQuotaResult:
    """
    Checks (`pages=0`) or consumes (`pages > 0`) anonymous guest credits across IP,
    signed HttpOnly guest cookie, and regional subnet + browser fingerprint buckets.
    """
    limit = max(1, int(getattr(settings, "GUEST_FREE_CREDITS", 10)))
    ttl = max(60, int(getattr(settings, "GUEST_QUOTA_TTL_SECONDS", 604800)))
    signup_bonus = max(1, int(getattr(settings, "SIGNUP_FREE_CREDITS", 20)))

    client_ip = extract_client_ip(request, override_ip)
    cookie_token = (
        override_guest_cookie
        if override_guest_cookie is not None
        else request.cookies.get(GUEST_COOKIE_NAME)
    )
    raw_gid = verify_guest_token(cookie_token)
    if raw_gid:
        effective_cookie_value = cookie_token.strip()
    else:
        effective_cookie_value = mint_guest_token()
        raw_gid = verify_guest_token(effective_cookie_value)

    fingerprint = (
        override_fingerprint
        if override_fingerprint is not None
        else (request.headers.get("x-openocr-fp") or request.headers.get("X-OpenOCR-FP"))
    )
    user_agent = (
        override_user_agent
        if override_user_agent is not None
        else request.headers.get("user-agent")
    )

    keys = _build_redis_keys(
        client_ip=client_ip,
        guest_raw_id=raw_gid,
        fingerprint=fingerprint,
        user_agent=user_agent,
    )

    gid_suffix = (
        hmac.new(_signing_secret(), f"guest:gid:{raw_gid}".encode("utf-8"), hashlib.sha256).hexdigest()
        if raw_gid
        else None
    )
    allowed, used, remaining = await _eval_quota(
        keys,
        gid_hash_suffix=gid_suffix,
        pages=pages,
        limit=limit,
        ttl=ttl,
    )
    return GuestQuotaResult(
        allowed=allowed,
        credits_used=used,
        credits_remaining=remaining,
        guest_limit=limit,
        limit_reached=remaining <= 0,
        signup_bonus_credits=signup_bonus,
        guest_cookie_value=effective_cookie_value,
    )


def guest_cookie_max_age() -> int:
    """Returns persistent cookie max-age in seconds for openocr_guest_id."""
    return _COOKIE_MAX_AGE_SECONDS
