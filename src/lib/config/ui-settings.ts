// The display defaults a User Interface settings document may carry: the keys,
// their ranges, the CSS custom properties the shell publishes, and the 1×1
// module at a scale. One home, so the page, the shell and the display cannot
// disagree about a value.

import { isHexColor } from "#lib/config/appearance.ts";
import type { Settings } from "#lib/config/settings-ops.ts";
import type { BreakpointDef } from "#lib/config/size-ops.ts";

export const UI_DEFAULTS = {
  primary: 0.99,
  secondary: 0.924,
  tileScale: 1,
  reloadMinutes: 0,
  textFont: "inter" as FontId,
  valueFont: "inter" as FontId,
  ageHalf: true,
};

/** The faces a tile may wear. The text face dresses names, labels and badges;
 *  the value face dresses the readings. Both are display-only: the config
 *  pages always use `--font-family`, so a choice can never reshape an editor. */
export const FONTS = [
  {
    id: "inter",
    label: "Inter",
    stack: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "jakarta",
    label: "Plus Jakarta Sans",
    stack:
      '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "intertight",
    label: "Inter Tight · denser",
    stack:
      '"Inter Tight", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "plex",
    label: "IBM Plex Sans",
    stack:
      '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "plexcond",
    label: "IBM Plex Sans Condensed · denser",
    stack:
      '"IBM Plex Sans Condensed", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "robotocond",
    label: "Roboto Condensed · denser",
    stack:
      '"Roboto Condensed", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "grotesk",
    label: "Space Grotesk",
    stack:
      '"Space Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: "mono",
    label: "JetBrains Mono",
    stack: '"JetBrains Mono", ui-monospace, monospace',
  },
] as const;

export type FontId = (typeof FONTS)[number]["id"];

const FONT_IDS = new Set<string>(FONTS.map((f) => f.id));

export const UI_LIMITS = {
  primary: { min: 0.7, max: 1.6, step: 0.02 },
  secondary: { min: 0.6, max: 1.4, step: 0.02 },
  tileScale: { min: 0.7, max: 1.5, step: 0.05 },
  reloadMinutes: { min: 0, max: 1440, step: 1 },
};

export interface UiDefaults {
  pageBackground?: string;
  sectionBackground?: string;
  tileBackground?: string;
  primary: number;
  secondary: number;
  tileScale: number;
  /** Whole minutes between background data refreshes; 0 is off. */
  reloadMinutes: number;
  /** The tile's text face (names, labels, badges). */
  textFont: FontId;
  /** The tile's reading face (values, units). */
  valueFont: FontId;
  /** Show the ½ step in minute/hour/day ages; off keeps the width steady. */
  ageHalf: boolean;
}

function font(value: unknown, fallback: FontId): FontId {
  return typeof value === "string" && FONT_IDS.has(value)
    ? (value as FontId)
    : fallback;
}

function colour(value: unknown): string | undefined {
  const text = typeof value === "string" ? value : undefined;
  return isHexColor(text) ? text : undefined;
}

function number(
  value: unknown,
  limit: { min: number; max: number },
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(limit.max, Math.max(limit.min, value));
}

export function effectiveUi(settings: Settings): UiDefaults {
  return {
    pageBackground: colour(settings["ui.pageBackground"]),
    sectionBackground: colour(settings["ui.sectionBackground"]),
    tileBackground: colour(settings["ui.tileBackground"]),
    primary: number(
      settings["ui.primaryText"],
      UI_LIMITS.primary,
      UI_DEFAULTS.primary,
    ),
    secondary: number(
      settings["ui.secondaryText"],
      UI_LIMITS.secondary,
      UI_DEFAULTS.secondary,
    ),
    tileScale: number(
      settings["ui.tileScale"],
      UI_LIMITS.tileScale,
      UI_DEFAULTS.tileScale,
    ),
    reloadMinutes: Math.round(
      number(
        settings["ui.reloadMinutes"],
        UI_LIMITS.reloadMinutes,
        UI_DEFAULTS.reloadMinutes,
      ),
    ),
    textFont: font(settings["ui.textFont"], UI_DEFAULTS.textFont),
    valueFont: font(settings["ui.valueFont"], UI_DEFAULTS.valueFont),
    ageHalf: settings["ui.ageHalf"] !== false,
  };
}

/** Whole rem values as CSS wants them: 0.9 → "0.9", 0.75 → "0.75", trailing zeros dropped. */
function rem(value: number): string {
  return `${Math.round(value * 1000) / 1000}rem`;
}

export function uiCss(ui: UiDefaults): string {
  const parts: string[] = [];
  if (ui.pageBackground) parts.push(`--ui-page-bg: ${ui.pageBackground};`);
  if (ui.sectionBackground)
    parts.push(`--ui-section-bg: ${ui.sectionBackground};`);
  if (ui.tileBackground) parts.push(`--ui-tile-bg: ${ui.tileBackground};`);
  parts.push(`--ui-value-size: ${rem(ui.primary)};`);
  // The tile name keeps its current ratio to the main reading (12 px / 14.4 px).
  parts.push(`--ui-name-size: ${rem((ui.primary * 12) / 14.4)};`);
  parts.push(`--ui-secondary-size: ${rem(ui.secondary)};`);
  parts.push(`--ui-font-text: ${stack(ui.textFont)};`);
  parts.push(`--ui-font-value: ${stack(ui.valueFont)};`);
  return parts.join(" ");
}

function stack(id: FontId): string {
  return FONTS.find((f) => f.id === id)!.stack;
}

/** The 1×1 module at a scale, rounded to 0.1 px so the emitted CSS stays short. */
export function scaledTile(
  def: BreakpointDef,
  scale: number,
): { w: number; h: number } {
  return {
    w: Math.round(def.tileW * scale * 10) / 10,
    h: Math.round(def.tileH * scale * 10) / 10,
  };
}
