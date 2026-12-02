// The icon an ioBroker object carries, and the icon a device inherits from the
// objects behind its controls (A65). Pure: the caller passes the object map, so
// nothing here touches the socket, the DOM or a store.

import type { DeviceType } from "#lib/types/device.ts";
import { PRESETS } from "#lib/config/presets.ts";
import { iconSrc, isImageIcon, ownerOf } from "#lib/utils/icon-url.ts";

const FIELDS = ["modelIcon", "extIcon", "icon"] as const;

/** Infrastructure objects carry a page/adapter logo, not a device's face: skip
 *  them while walking a state's path (0_userdata.0 is a `meta` root with the
 *  page icon; ihome.0 is an instance with the adapter icon). */
const INFRASTRUCTURE_TYPES = new Set(["meta", "instance", "adapter"]);

/** The first icon field an object carries, in A65's order. */
export function objectIconValue(
  obj: unknown,
): { field: (typeof FIELDS)[number]; value: string } | undefined {
  const common = (obj as { common?: Record<string, unknown> } | undefined)
    ?.common;
  for (const field of FIELDS) {
    const value = common?.[field];
    if (typeof value === "string" && value.trim()) {
      return { field, value: value.trim() };
    }
  }
  return undefined;
}

/** The adapter a plugin page URL points at: the first path segment. */
export function pluginPageAdapter(url: string): string | undefined {
  const value = String(url ?? "").trim();
  if (!value) return undefined;
  let path = value;
  if (/^https?:\/\//i.test(value)) {
    try {
      path = new URL(value).pathname;
    } catch {
      return undefined;
    }
  }
  const segment = path.split("/").filter(Boolean)[0] ?? "";
  return /^[A-Za-z0-9_-]+$/.test(segment) ? segment : undefined;
}

/** The icon a plugin page shows: its configured icon, else the adapter's own. */
export function pluginPageIcon(
  objects: Map<string, any>,
  page: { icon?: string; url: string },
): { value: string; owner?: string } | undefined {
  const configured = String(page.icon ?? "").trim();
  if (configured && configured !== "web_asset") {
    return { value: configured };
  }
  const adapter = pluginPageAdapter(page.url);
  if (adapter) {
    const hit = adapterIcon(objects, adapter);
    if (hit) return hit;
  }
  return configured ? { value: configured } : undefined;
}

/** The adapter's own icon: its instance object first, then the package. */
export function adapterIcon(
  objects: Map<string, any>,
  adapter: string,
): { value: string; owner: string } | undefined {
  const name = String(adapter ?? "").trim();
  if (!name) return undefined;
  for (const id of [`system.adapter.${name}.0`, `system.adapter.${name}`]) {
    const hit = objectIconValue(objects.get(id));
    if (hit) return { value: hit.value, owner: id };
  }
  return undefined;
}

/**
 * The icon an object id resolves to (A65): walk the id's own path upward and
 * take the nearest object that carries any icon field; with none, the adapter —
 * its instance first, then the package.
 */
export function resolveIcon(
  objects: Map<string, any>,
  id: string,
): { from: string; value: string } | undefined {
  let cur = String(id ?? "");
  while (cur) {
    const obj = objects.get(cur);
    const hit =
      obj && !INFRASTRUCTURE_TYPES.has(String(obj.type))
        ? objectIconValue(obj)
        : undefined;
    if (hit) return { from: cur, value: hit.value };
    const cut = cur.lastIndexOf(".");
    if (cut < 0) break;
    cur = cur.slice(0, cut);
  }
  const { adapter, instance } = ownerOf(id);
  if (!adapter) return undefined;
  const candidates = instance
    ? [`system.adapter.${adapter}.${instance}`, `system.adapter.${adapter}`]
    : [`system.adapter.${adapter}`];
  for (const candidate of candidates) {
    const hit = objectIconValue(objects.get(candidate));
    if (hit) return { from: candidate, value: hit.value };
  }
  return undefined;
}

/** Instance/package objects are not state-path icons; their icon is the fallback. */
const STATE_ROW_SKIP = new Set(["instance", "adapter"]);

/**
 * The icon a state row shows: the nearest meta/folder/device ancestor with an
 * icon (including the state itself), else the adapter's own icon.
 */
export function stateRowIcon(
  objects: Map<string, any>,
  id: string,
): { from: string; value: string } | undefined {
  let cur = String(id ?? "");
  while (cur) {
    const obj = objects.get(cur);
    const hit =
      obj && !STATE_ROW_SKIP.has(String(obj.type))
        ? objectIconValue(obj)
        : undefined;
    if (hit) return { from: cur, value: hit.value };
    const cut = cur.lastIndexOf(".");
    if (cut < 0) break;
    cur = cur.slice(0, cut);
  }
  const { adapter, instance } = ownerOf(id);
  if (!adapter) return undefined;
  // Prefer the instance's local icon file over the package's remote extIcon.
  for (const candidate of [
    instance ? `system.adapter.${adapter}.${instance}` : "",
    `system.adapter.${adapter}`,
  ]) {
    if (!candidate) continue;
    const local = objects.get(candidate)?.common?.icon;
    if (typeof local === "string" && local.trim()) {
      return { from: candidate, value: local.trim() };
    }
  }
  const hit = adapterIcon(objects, adapter);
  return hit ? { from: hit.owner, value: hit.value } : undefined;
}

/** The device's icon: the first of its controls whose reading resolves (A65). */
export function deviceObjectIcon(
  objects: Map<string, any>,
  stateIds: (string | undefined)[],
): { from: string; value: string } | undefined {
  for (const stateId of stateIds) {
    if (!stateId) continue;
    const hit = resolveIcon(objects, stateId);
    if (hit) return hit;
  }
  return undefined;
}

/** Default glyphs for the ioBroker roles, so a tile built from a bare state has
 *  a face instead of a blank slot. Ordered: the first match wins. */
const ROLE_GLYPHS: [RegExp, string][] = [
  // Specific families first: `switch.light` is a light, `switch.lock` a lock,
  // not the generic switch glyph.
  [/lock/i, "lock"],
  [/light|lamp/i, "lightbulb"],
  [/door|window|contact/i, "sensor_door"],
  [/motion|presence/i, "directions_walk"],
  [/button|press/i, "touch_app"],
  [/switch|socket|plug|outlet/i, "power_settings_new"],
  [/temperature/i, "thermostat"],
  [/humidity|moisture/i, "water_drop"],
  [/battery/i, "battery_full"],
  [/indicator|connected/i, "sensors"],
  [/text|json/i, "text_fields"],
  [/time|date|timestamp/i, "schedule"],
  [/power|energy|consumption/i, "bolt"],
  [/level|dimmer|brightness/i, "brightness_6"],
  [/color/i, "palette"],
  [/volume|audio/i, "volume_up"],
  [/position|blind|shutter/i, "blinds"],
  [/co2|air|quality/i, "air"],
  [/illuminance|lux/i, "light_mode"],
  [/pressure/i, "compress"],
];

/** The same role defaults, labelled for the icon pool. */
export const ROLE_GLYPH_DEFAULTS: { name: string; glyph: string }[] = [
  { name: "Switch / plug", glyph: "power_settings_new" },
  { name: "Button", glyph: "touch_app" },
  { name: "Motion", glyph: "directions_walk" },
  { name: "Door / window", glyph: "sensor_door" },
  { name: "Light", glyph: "lightbulb" },
  { name: "Temperature", glyph: "thermostat" },
  { name: "Humidity", glyph: "water_drop" },
  { name: "Battery", glyph: "battery_full" },
  { name: "Text / JSON", glyph: "text_fields" },
  { name: "Time / date", glyph: "schedule" },
  { name: "Connected", glyph: "sensors" },
  { name: "Power / energy", glyph: "bolt" },
  { name: "Brightness", glyph: "brightness_6" },
  { name: "Colour", glyph: "palette" },
  { name: "Volume", glyph: "volume_up" },
  { name: "Blind / shutter", glyph: "blinds" },
  { name: "Lock", glyph: "lock" },
  { name: "Air quality", glyph: "air" },
  { name: "Illuminance", glyph: "light_mode" },
  { name: "Pressure", glyph: "compress" },
];

/** The glyph a role suggests; a harmless fallback for a bare boolean. */
export function glyphForRole(
  role: unknown,
  type?: unknown,
): string | undefined {
  const text = String(role ?? "");
  for (const [pattern, glyph] of ROLE_GLYPHS) {
    if (pattern.test(text)) return glyph;
  }
  return type === "boolean" ? "toggle_on" : undefined;
}

/** The glyph a type's preset puts on its headline slot — the tile's look icon. */
export function presetGlyph(type: DeviceType): string | undefined {
  for (const slot of PRESETS[type]?.slots ?? []) {
    const glyph = slot.icon?.glyph;
    if (glyph) return glyph;
  }
  return undefined;
}

/**
 * A device's face: its own icon, else a real object icon, else the type's preset
 * glyph instead of the bare adapter fallback. A variable-created state carries
 * no icon of its own, so the adapter logo (iHome / 0_userdata) would be shown —
 * uninformative, and not what the tile's look shows.
 */
export function deviceFaceIcon(
  own: string | undefined,
  iconHit: { from: string; value: string } | undefined,
  type: DeviceType,
): string | undefined {
  if (own) return own;
  if (iconHit && !iconHit.from.startsWith("system.adapter.")) {
    return iconSrc(iconHit.value, iconHit.from);
  }
  return (
    presetGlyph(type) ??
    (iconHit ? iconSrc(iconHit.value, iconHit.from) : undefined)
  );
}

/**
 * The **portable** form of a broker icon for a document (A66): a bare filename
 * gains the adapter that owns it (`adapter/<adapter>/<file>`), which is the
 * ioBroker-root-relative path `iconSrc` later resolves against whatever host is
 * configured. Absolutes, data URIs, symbols and already-prefixed paths are left
 * alone; so is a leading `/` (a root path with nothing to prefix).
 */
/** An icon value as it should be stored on an ioBroker object. The picker
 *  shows adapter icons as `adapter/<adapter>/<file>`; admin resolves an
 *  object's `common.icon` against the object's own adapter (or its own port),
 *  so a bare or root-relative form breaks there. With the broker's web base
 *  the value becomes an absolute URL, which every consumer can load. */
export function objectIconStoreValue(value: string, base = ""): string {
  const icon = String(value ?? "").trim();
  if (!icon) return "";
  // The picker hands the value back with or without the leading slash.
  if (!/^\/?adapter\//.test(icon)) return icon;
  const path = icon.replace(/^\/+/, "");
  const root = String(base ?? "")
    .trim()
    .replace(/\/+$/, "");
  return root ? `${root}/${path}` : `/${path}`;
}

export function brokerIconPath(value: string, ownerId: string): string {
  const icon = String(value ?? "").trim();
  if (!icon) return "";
  // A symbol name is not a path; absolutes, data URIs and already-prefixed
  // paths have nothing to prefix.
  if (!isImageIcon(icon)) return icon;
  if (/^(https?:)?\/\//i.test(icon) || /^data:/i.test(icon)) return icon;
  if (icon.startsWith("adapter/") || icon.startsWith("/")) return icon;
  const adapter = ownerOf(ownerId).adapter;
  return adapter ? `adapter/${adapter}/${icon}` : icon;
}
