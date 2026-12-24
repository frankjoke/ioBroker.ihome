/* global window, document */

/**
 * Read clipboard text when the browser allows it. Browsers only expose this on
 * a secure context and may still require a permission grant; plain-http LAN
 * origins return null so the caller can focus the field instead.
 */
export async function readClipboardText(): Promise<string | null> {
  if (!navigator.clipboard?.readText || !window.isSecureContext) return null;
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

/**
 * Copy text with the async Clipboard API, falling back to `execCommand` on a
 * plain-http origin (the LAN PWA), where `navigator.clipboard` is blocked.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through to the selection fallback */
    }
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-9999px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}
