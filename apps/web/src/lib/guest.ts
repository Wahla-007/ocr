"use client";

export interface GuestStatus {
  guest_limit: number;
  credits_used: number;
  credits_remaining: number;
  limit_reached: boolean;
  signup_bonus_credits: number;
}

function fnv1aHex(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Generates a lightweight deterministic browser trait token used alongside
 * server IP and signed HttpOnly cookies to enforce the 10-credit guest trial.
 */
export function getClientDeviceFingerprint(): string {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "";
  }
  try {
    let tz = "utc";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "utc";
    } catch {
      tz = "utc";
    }
    const traits = [
      `${window.screen?.width || 0}x${window.screen?.height || 0}x${window.devicePixelRatio || 1}`,
      tz,
      navigator.language || "",
      Array.isArray(navigator.languages) ? navigator.languages.join(",") : "",
      navigator.platform || "",
      String(navigator.hardwareConcurrency || 0),
      String(navigator.maxTouchPoints || 0),
    ].join("|");
    return `fp_${fnv1aHex(traits, 0x811c9dc5)}${fnv1aHex(traits.split("").reverse().join(""), 0x9e3779b1)}`;
  } catch {
    return "";
  }
}

export const guestApi = {
  async getStatus(): Promise<GuestStatus> {
    const fp = getClientDeviceFingerprint();
    const res = await fetch("/v1/guest/status", {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: fp ? { "X-OpenOCR-FP": fp } : undefined,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  },
};
