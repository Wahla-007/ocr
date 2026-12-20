/**
 * Copies text to the clipboard across both Secure Contexts (HTTPS / localhost)
 * and plain HTTP origins (e.g. http://<public-ip>) where `navigator.clipboard`
 * is undefined or restricted by the browser.
 */
function fallbackCopyText(text: string): boolean {
  if (typeof document === "undefined") {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "1px";
  textarea.style.height = "1px";
  textarea.style.padding = "0";
  textarea.style.border = "none";
  textarea.style.outline = "none";
  textarea.style.boxShadow = "none";
  textarea.style.background = "transparent";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";

  const activeEl = document.activeElement as HTMLElement | null;
  const dialogContainer = activeEl?.closest('[role="dialog"]') as HTMLElement | null;
  const mountTarget = dialogContainer ?? document.body;
  mountTarget.appendChild(textarea);

  let copied = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    mountTarget.removeChild(textarea);
    if (activeEl && typeof activeEl.focus === "function") {
      try {
        activeEl.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors
      }
    }
  }

  return copied;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }

  if (window.isSecureContext && navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below handles denied permissions or unfocused documents
    }
  }

  return fallbackCopyText(text);
}
