// Icon values are stored as raw strings (A23): either a material-symbols name
// ("lightbulb") or an image — an absolute URL/data URI, a root-relative path, or
// a broker-relative path ("adapter/name.png", served by the ioBroker web server).
import type { PageRegistry, TemplateRegistry } from "#lib/types/display.ts";
import { FALLBACK_BROKER } from "#lib/broker-config.ts";
import { isHtmlIcon } from "#lib/config/icon-html.ts";

export interface IconOwner {
  adapter: string;
  instance?: string;
}

/** Is this icon value an image (URL, root-relative path, broker-relative path
 *  like `adapter/name.png`) rather than a material-symbols name? (A23) */
export function isImageIcon(raw: string | undefined): boolean {
  const value = String(raw ?? "").trim();
  if (!value) return false;
  // HTML/SVG markup is an icon, not a path: its closing tags contain slashes,
  // so the path heuristics below would otherwise turn it into an image URL.
  if (isHtmlIcon(value)) return false;
  // A symbol name is snake_case and never contains a path separator.
  if (value.includes("/")) return true;
  return /\.(png|jpe?g|gif|svg|webp|ico|bmp|avif)([?#].*)?$/i.test(value);
}

/** The adapter (and instance) an object id belongs to (A65). */
export function ownerOf(id: string): IconOwner {
  const parts = String(id ?? "").split(".");
  if (parts[0] === "system" && parts[1] === "adapter") {
    return { adapter: parts[2] ?? "", instance: parts[3] };
  }
  return { adapter: parts[0] ?? "", instance: parts[1] };
}

/** The footer's host setting, where the app keeps the broker it talks to. */
const HOST_KEY = "__VISUAL__:hostPort";

/** The live connection's origin, for a dev server that is not the broker. */
let liveBrokerBase = "";

/** An explicit broker web base for a production-built tool served by Vite. */
let webBaseOverride = "";

export function setIconWebBase(base: string): void {
  webBaseOverride = String(base ?? "")
    .trim()
    .replace(/\/+$/, "");
}

/** The connection layer publishes where it actually talks to ioBroker. */
export function setIconBrokerBase(url: string): void {
  try {
    const parsed = new URL(String(url ?? ""));
    const protocol =
      parsed.protocol === "wss:"
        ? "https:"
        : parsed.protocol === "ws:"
          ? "http:"
          : parsed.protocol;
    liveBrokerBase =
      protocol === "http:" || protocol === "https:"
        ? `${protocol}//${parsed.host}`
        : "";
  } catch {
    liveBrokerBase = "";
  }
}

/** The ioBroker base an icon path hangs off (A66): the configured Host:Port,
 *  else the configured broker fallback, else this origin — in production the
 *  app is served from `/adapter/ihome/…`, where root-relative already means the
 *  broker. */
export function iconBase(): string {
  // A production-built tool served by the Vite dev server gets the broker's
  // web base from its host; that base is authoritative for file reads/writes.
  if (webBaseOverride) return webBaseOverride;
  // The dev server is not the broker: the operator pins the web adapter here
  // (the socket can be on another port, usually 8081). Production is served by
  // the web adapter, so its page origin stays authoritative.
  const devWeb = String(import.meta.env.VITE_IOBROKER_ORIGIN ?? "").trim();
  if (import.meta.env.DEV && devWeb) return devWeb.replace(/\/+$/, "");
  const g = globalThis as {
    localStorage?: { getItem(key: string): string | null };
    location?: { origin: string; protocol: string };
  };
  let hostPort = "";
  try {
    const raw = g.localStorage?.getItem(HOST_KEY);
    if (raw) hostPort = String(JSON.parse(raw) ?? "").trim();
  } catch {
    hostPort = "";
  }
  if (!hostPort) hostPort = FALLBACK_BROKER;
  // A dev server is not the broker; use the origin the socket actually uses.
  // Production is served by the broker, so the page origin stays authoritative.
  if (!hostPort && import.meta.env.DEV && liveBrokerBase) return liveBrokerBase;
  if (!hostPort) return g.location?.origin ?? "";
  return `${g.location?.protocol === "https:" ? "https:" : "http:"}//${hostPort}`;
}

/** A document icon is stored as the deployed path (`/ihome/icons/…`). The Vite
 *  dev server serves the app at `/`, so the base segment must go there. A
 *  broker-owned path keeps its meaning (it hangs off the broker, not the app). */
function documentIconPath(value: string): string {
  if (!import.meta.env.DEV) return value;
  if (value === "/ihome" || value.startsWith("/ihome/")) {
    return value.slice("/ihome".length) || "/";
  }
  return value;
}

/** The `src` for an image icon (A66): absolutes and data URIs pass through, a
 *  broker path gets the ioBroker base, and a bare filename the file's adapter.
 *  A symbol name is returned untouched — it is not a path. */
export function iconSrc(
  raw: string | undefined,
  owner?: string,
  base?: string,
): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (/^data:/i.test(value)) return value;
  if (/^(https?:)?\/\//i.test(value)) return value;
  if (!isImageIcon(value)) return value;
  const root = base ?? iconBase();
  // A leading slash is broker-root-relative, except for the app's own
  // deployed document paths (/ihome/…). Without this, /iqontrol/… would ride
  // the Vite dev server's origin (localhost) instead of the broker.
  if (value.startsWith("/")) {
    if (value === "/ihome" || value.startsWith("/ihome/")) {
      return documentIconPath(value);
    }
    return root + value;
  }
  if (value.startsWith("adapter/")) return `${root}/${value}`;
  const adapter = owner ? ownerOf(owner).adapter : "";
  return `${root}/${adapter ? `adapter/${adapter}/` : ""}${value}`;
}

/** Every `icon` string anywhere in the two documents, deduped and sorted — the
 *  picker's "document" tab. */
export function collectDocumentIcons(
  reg: PageRegistry,
  templates: TemplateRegistry,
): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      // `icon` covers pages, sections and rule icons (A23); `glyph` is the slot
      // icon's own field (A51).
      if (
        (key === "icon" || key === "glyph") &&
        typeof child === "string" &&
        child.trim()
      ) {
        found.add(child.trim());
      }
      walk(child);
    }
  };
  walk(reg);
  walk(templates);
  return [...found].sort();
}
