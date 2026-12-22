"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";

type ConnectivityState = "online" | "offline" | "reconnected";

const PROBE_PATH = "/favicon.ico";
const OFFLINE_POLL_MS = 5000;
const RECONNECTED_BANNER_MS = 3500;

async function probeConnectivity(timeoutMs: number = 4000): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }
  try {
    const res = await fetch(`${PROBE_PATH}?_net=${Date.now()}`, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.status > 0;
  } catch {
    return false;
  }
}

export function NetworkStatusBanner() {
  const [status, setStatus] = useState<ConnectivityState>("online");
  const [checking, setChecking] = useState(false);
  const statusRef = useRef<ConnectivityState>("online");
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setStatusSynced = useCallback((next: ConnectivityState) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const markReconnected = useCallback(() => {
    clearHideTimer();
    setStatusSynced("reconnected");
    hideTimerRef.current = setTimeout(() => {
      setStatusSynced("online");
    }, RECONNECTED_BANNER_MS);
  }, [clearHideTimer, setStatusSynced]);

  const markOffline = useCallback(() => {
    clearHideTimer();
    setStatusSynced("offline");
  }, [clearHideTimer, setStatusSynced]);

  const verifyConnection = useCallback(
    async (explicitRetry: boolean = false) => {
      if (explicitRetry) {
        setChecking(true);
      }
      const reachable = await probeConnectivity();
      if (explicitRetry) {
        setChecking(false);
      }
      if (reachable) {
        if (statusRef.current === "offline") {
          markReconnected();
        }
      } else {
        markOffline();
      }
      return reachable;
    },
    [markOffline, markReconnected]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (navigator.onLine === false) {
      markOffline();
    }

    const handleOffline = () => {
      markOffline();
    };

    const handleOnline = () => {
      void verifyConnection(false);
    };

    const handleNetworkErrorEvent = () => {
      if (navigator.onLine === false) {
        markOffline();
      } else {
        void verifyConnection(false);
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible" && statusRef.current === "offline") {
        void verifyConnection(false);
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("openocr-network-error", handleNetworkErrorEvent);
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      clearHideTimer();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("openocr-network-error", handleNetworkErrorEvent);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [clearHideTimer, markOffline, verifyConnection]);

  useEffect(() => {
    if (status !== "offline") return;
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void verifyConnection(false);
      }
    }, OFFLINE_POLL_MS);
    return () => clearInterval(interval);
  }, [status, verifyConnection]);

  if (status === "online") {
    return null;
  }

  const isOffline = status === "offline";

  return (
    <div
      className="fixed top-[66px] left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-1.5rem)] max-w-md pointer-events-none"
      role="status"
      aria-live="assertive"
    >
      <div
        className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-[8px] border shadow-2xl backdrop-blur-md transition-all ${
          isOffline
            ? "bg-zinc-950/95 dark:bg-[#0b0e14]/95 text-white border-red-500/60 shadow-red-950/30"
            : "bg-zinc-950/95 dark:bg-[#0b0e14]/95 text-white border-[#3ad389]/60 shadow-emerald-950/30"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0 ${
              isOffline
                ? "bg-red-500/15 text-[#ff9592] border border-red-500/30"
                : "bg-[#3ad389]/15 text-[#3ad389] border border-[#3ad389]/30"
            }`}
          >
            {isOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isOffline
                    ? "bg-[#ff9592] animate-pulse shadow-[0_0_8px_#ff9592]"
                    : "bg-[#3ad389] shadow-[0_0_8px_#3ad389]"
                }`}
              />
              <span className="text-xs font-mono font-bold tracking-tight truncate">
                {isOffline ? "No internet connection" : "Back online"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-300 truncate mt-0.5">
              {isOffline
                ? "You are offline. Uploads and sign-in wait until network returns."
                : "Connection restored — OpenOCR services reachable."}
            </p>
          </div>
        </div>

        {isOffline && (
          <button
            type="button"
            onClick={() => void verifyConnection(true)}
            disabled={checking}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-zinc-700 hover:border-white text-[11px] font-mono text-zinc-200 hover:text-white transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${checking ? "animate-spin" : ""}`} />
            <span>{checking ? "Checking" : "Retry"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
