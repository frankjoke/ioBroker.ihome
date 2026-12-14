/** A link slot's URL and target, shared by the link row and the tile's face
 *  action icon so the two can never point at different places. */
import { frameUrl, safeFrameUrl } from "#lib/config/frame-url.ts";
import { renderHtmlTemplate } from "#lib/config/html-template.ts";
import type { Slot } from "#lib/types/display.ts";

export interface LinkEnv {
  dev: boolean;
  origin: string;
  pageOrigin: string;
}

export interface LinkTarget {
  rawUrl: string;
  href: string;
  newTab: boolean;
  label: string;
}

/** The app environment a link resolves its relative paths against. */
export function linkEnvironment(): LinkEnv {
  return {
    dev: import.meta.env.DEV,
    origin: import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
    pageOrigin: globalThis.location?.origin ?? "",
  };
}

/** The broker id a link slot's state source names ("" for a fixed URL). */
export function linkStateId(
  slot: Slot,
  resolveId: (ref: string) => string,
): string {
  return slot.source &&
    typeof slot.source === "object" &&
    slot.source.kind === "state"
    ? resolveId(slot.source.stateId)
    : "";
}

/** The URL text: a non-empty string state value, else the fixed fallback. */
export function linkRawUrl(slot: Slot, stateValue: unknown): string {
  if (typeof stateValue === "string" && stateValue.trim()) return stateValue;
  return typeof slot.options?.url === "string" ? slot.options.url : "";
}

/** The safe, app-resolved href; "" when the URL is empty or unsafe. */
export function linkHref(
  rawUrl: string,
  placeholder: (key: string) => unknown,
  env: LinkEnv,
): string {
  const text = renderHtmlTemplate(rawUrl, placeholder).trim();
  if (!text) return "";
  const checked = safeFrameUrl(text);
  if (!checked) return "";
  return frameUrl(checked, env);
}

export function linkLabel(slot: Slot): string {
  return slot.label || "Link";
}

export function linkTarget(
  slot: Slot,
  stateValue: unknown,
  placeholder: (key: string) => unknown,
  env: LinkEnv,
): LinkTarget {
  const rawUrl = linkRawUrl(slot, stateValue);
  return {
    rawUrl,
    href: linkHref(rawUrl, placeholder, env),
    newTab: slot.options?.newTab === true,
    label: linkLabel(slot),
  };
}
