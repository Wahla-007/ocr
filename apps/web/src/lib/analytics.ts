/**
 * Privacy-respecting GA4 / GTM analytics event helper.
 * Never transmits document payloads, filenames, emails, or tokens.
 */
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function trackEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>
): void {
  if (typeof window === "undefined" || typeof window.gtag !== "function") {
    return;
  }
  try {
    window.gtag("event", eventName, params || {});
  } catch {
    // Never break UI interactions on analytics failures
  }
}
