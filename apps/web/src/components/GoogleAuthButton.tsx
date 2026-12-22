"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { authApi, validateInternalRedirect } from "@/lib/auth";

interface GoogleAuthButtonProps {
  mode: "login" | "signup";
  nextPath?: string | null;
  disabled?: boolean;
  onError?: (message: string) => void;
}

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Google Sign-In is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and restart openocr-api.",
  cancelled: "Google sign-in was cancelled. You can try again or use your email address.",
  invalid_state: "Google sign-in session expired. Please try again.",
  verification_failed: "Could not verify your Google account email. Please try again.",
  account_disabled: "This account has been deactivated. Contact support for help.",
  oauth_failed: "Google sign-in failed unexpectedly. Please try again.",
};

export function getGoogleErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return GOOGLE_ERROR_MESSAGES[code] || "Google sign-in could not be completed. Please try again.";
}

export function GoogleAuthButton({
  mode,
  nextPath,
  disabled = false,
  onError,
}: GoogleAuthButtonProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    let active = true;
    authApi
      .getGoogleAuthConfig()
      .then((res) => {
        if (active) setConfigured(Boolean(res?.enabled));
      })
      .catch(() => {
        if (active) setConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleClick = async () => {
    if (disabled || redirecting) return;

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("openocr-network-error"));
      }
      onError?.("No internet connection. Please reconnect before signing in with Google.");
      return;
    }

    let isEnabled = configured;
    if (isEnabled === null) {
      try {
        const res = await authApi.getGoogleAuthConfig();
        isEnabled = Boolean(res?.enabled);
        setConfigured(isEnabled);
      } catch {
        isEnabled = null;
      }
    }

    if (isEnabled === false) {
      onError?.(GOOGLE_ERROR_MESSAGES.not_configured);
      return;
    }

    setRedirecting(true);
    const safeNext = validateInternalRedirect(nextPath, "/");
    const targetUrl = `/v1/auth/google/start?mode=${encodeURIComponent(mode)}&next=${encodeURIComponent(safeNext)}`;
    window.location.href = targetUrl;
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || redirecting}
      className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-[8px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#050505] hover:bg-zinc-50 dark:hover:bg-[#111216] hover:border-zinc-300 dark:hover:border-zinc-600 text-xs font-medium text-zinc-900 dark:text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
    >
      {redirecting ? (
        <Loader2 className="w-4 h-4 animate-spin text-purple-600 dark:text-[#9281f7]" />
      ) : (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
          />
        </svg>
      )}
      <span>
        {redirecting
          ? "Connecting to Google..."
          : mode === "signup"
          ? "Sign up with Google"
          : "Continue with Google"}
      </span>
    </button>
  );
}
