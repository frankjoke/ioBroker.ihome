import type { Device, DeviceType } from "#lib/types/device.ts";
import type {
  Group,
  Page,
  PageRegistry,
  Placement,
} from "#lib/types/display.ts";
import { enumsOfState } from "#lib/config/rooms.ts";
import { num, parseDoc, unwrapDoc } from "#lib/config/doc-parse.ts";
import { SIZE_UNIT } from "#lib/config/size-ops.ts";

/** A device reduced to what filtering needs. */
export interface FilterableDevice {
  id: string;
  name: string;
  type: DeviceType;
  room?: string;
  functions?: string[];
  favorites?: string[];
  tags?: string[];
  /** Controls that will render — hidden ones do not count. */
  visibleControls: number;
}

/** One tile of a section: its placement. */
export interface ResolvedTile {
  placement: Placement;
}

/** What the display renders: a section and its tiles, in order. */
export interface ResolvedGroup {
  group: Group;
  tiles: ResolvedTile[];
}

/**
 * One section's tiles: its placements in order, each with the device it points
 * at. A placement whose device is gone is skipped (the section keeps its other
 * tiles), and a device with nothing to show is skipped unless the section asks
 * for empties.
 */
export function resolveSection(
  group: Group,
  /** The display's filter: a secured tile is dropped outside the LAN. */
  include?: (placement: Placement) => boolean,
): ResolvedTile[] {
  return (group.tiles ?? [])
    .filter((placement) => include?.(placement) ?? true)
    .map((placement) => ({ placement }));
}

/**
 * Resolve a page for the display: every section's placements, in order.
 * Membership is explicit now (A8), so the same device may appear in more than
 * one section — nothing is claimed — and an empty section stays visible when
 * it has a title or asks for empties.
 */
export function resolvePage(
  page: Page,
  include?: (placement: Placement) => boolean,
): ResolvedGroup[] {
  return (page.groups ?? [])
    .map((group) => ({ group, tiles: resolveSection(group, include) }))
    .filter(
      (r) =>
        r.tiles.length > 0 ||
        r.group.showEmpty === true ||
        Boolean(r.group.title?.trim()),
    );
}

/** The page-registry schema version this build writes (A15). */
export const PAGE_REGISTRY_VERSION = 2;

/**
 * The first-run page set: one Home page with a getting-started tile. Rooms and
 * functions are not seeded automatically — a fresh install should open on a
 * page the user can shape, not on generated sections that may not match how
 * they organise their devices.
 */
export const SEED_HOME_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; height: 100%; background: transparent; }
  body {
    box-sizing: border-box;
    padding: 12px;
    font: 13px/1.45 system-ui, sans-serif;
    color: #9aa0a6;
  }
  h2 { margin: 0 0 6px; font-size: 16px; color: #4a9eff; }
  p { margin: 0 0 8px; }
  ul { margin: 0; padding-left: 1.1rem; }
  li { margin: 2px 0; }
  a { color: #4a9eff; text-decoration: none; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <h2>Welcome to iHome</h2>
  <p>This page is yours. A few ways to start:</p>
  <ul>
    <li><a href="#/templates" target="_top">Templates</a> — apply a ready-made tile.</li>
    <li><a href="#/devices" target="_top">Devices</a> — add a state or device.</li>
    <li>
      <a href="#/tool/workbench?tab=logic" target="_top">Logic</a> — automate
      it.
    </li>
    <li>Use the pencil in the top bar to edit this page and add tiles.</li>
  </ul>
</body>
</html>`;

export function seedPages(): PageRegistry {
  return {
    version: 0,
    updatedAt: Date.now(),
    seeded: true,
    sizeUnit: SIZE_UNIT,
    pages: [
      {
        id: "home",
        title: "Home",
        icon: "home",
        groups: [
          {
            id: "getting-started",
            title: "Start",
            tiles: [
              {
                id: "welcome",
                tile: {
                  size: { w: 12, h: 4 },
                  slots: [
                    {
                      kind: "html",
                      label: "Getting started",
                      options: { html: SEED_HOME_HTML },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * Read a persisted page registry. Anything unusable returns null so the caller
 * can seed instead of losing the pages that are already loaded.
 */
function isPlacement(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return false;
  // v1 placements carry a device; v2 placements do not (and must carry a tile
  // config — a tile without a slot has nothing to show). Both parse.
  if (t.device !== undefined && (typeof t.device !== "string" || !t.device)) {
    return false;
  }
  if (t.device === undefined && (!t.tile || typeof t.tile !== "object")) {
    return false;
  }
  if (t.title !== undefined && typeof t.title !== "string") return false;
  if (t.hideTitle !== undefined && typeof t.hideTitle !== "boolean") {
    return false;
  }
  if (t.newLine !== undefined && typeof t.newLine !== "boolean") return false;
  if (t.tile !== undefined && (!t.tile || typeof t.tile !== "object")) {
    return false;
  }
  return true;
}

function isGroup(v: unknown): v is Group {
  if (!v || typeof v !== "object") return false;
  const g = v as Record<string, unknown>;
  if (typeof g.id !== "string" || !g.id) return false;
  // `member` is a filter hint now (A8) — a section may carry no member at all —
  // but when it is there it must still be an object.
  if (!(g.member === undefined || (!!g.member && typeof g.member === "object")))
    return false;
  // A missing list is a legacy section the migration completes; a list that is
  // there must actually be placements. Accepting junk here would let the
  // migration overwrite it with `[]` and let the renderer throw on `null`.
  if (g.tiles === undefined) return true;
  if (!Array.isArray(g.tiles) || !g.tiles.every(isPlacement)) return false;
  const ids = (g.tiles as { id: string }[]).map((t) => t.id);
  return new Set(ids).size === ids.length;
}

function isPage(v: unknown): v is Page {
  if (!v || typeof v !== "object") return false;
  const page = v as Record<string, unknown>;
  return (
    typeof page.id === "string" &&
    !!page.id &&
    Array.isArray(page.groups) &&
    page.groups.every(isGroup)
  );
}

export function parsePageRegistry(raw: unknown): PageRegistry | null {
  return parseDoc(raw, (value) => {
    const pages = value.pages;
    if (!Array.isArray(pages)) return null;
    // A document the renderer would crash on is not a document we accept.
    if (!pages.every(isPage)) return null;
    return {
      version: num(value.version, 0),
      updatedAt: num(value.updatedAt, Date.now()),
      ...(value.seeded ? { seeded: true } : {}),
      ...(value.sizeUnit === 2 ? { sizeUnit: 2 } : {}),
      pages: pages as Page[],
    };
  });
}

/**
 * Decide what the page registry should be after loading: the stored pages when
 * there are any, otherwise a first-run seed, otherwise nothing.
 *
 * Seeding hangs off "the document has no pages", not off "the state read
 * succeeded": a freshly created ioBroker state has an object but no value, and
 * reading it reports *not found* — the empty case and the missing case look the
 * same from here, and both must seed.
 */
export type LoadedPages =
  | { kind: "loaded"; registry: PageRegistry }
  | { kind: "seeded"; registry: PageRegistry }
  | { kind: "absent"; registry: null }
  | { kind: "invalid"; registry: null };

/**
 * May the stored document be written back after this load? Only a document we
 * actually read (`loaded`) or one we just seeded may be replaced — an `absent`
 * (nothing loaded, e.g. a dropped socket) or `invalid` (unreadable) read must
 * never be overwritten with whatever is in memory.
 */
export function mayWritePages(kind: LoadedPages["kind"] | null): boolean {
  return kind === "loaded" || kind === "seeded";
}

export function loadPages(
  raw: unknown,
  seed?: () => PageRegistry,
): LoadedPages {
  const value = unwrapDoc(raw);
  if (value === undefined || value === null || value === "") {
    const fresh = seed?.();
    return fresh
      ? { kind: "seeded", registry: fresh }
      : { kind: "absent", registry: null };
  }
  const parsed = parsePageRegistry(value);
  // A stored document is authoritative — including an empty one (the user may
  // have deleted every page on purpose). Unreadable content is reported, not
  // replaced: overwriting it would destroy whatever was there.
  return parsed
    ? { kind: "loaded", registry: parsed }
    : { kind: "invalid", registry: null };
}

/**
 * Fill in `functions` / `favorites` on devices that have none, from the
 * membership the broker already maintains on the *states* (ioBroker admin /
 * rega keeps `enum.functions.*` and `enum.favorites.*` member lists). Explicit
 * assignments are never overwritten, and a device with no state-backed control
 * is left alone.
 *
 * The display filters on the device fields (spec §4.1.6: explicit, not derived),
 * so this is the one-time bridge from what the broker knows to what the display
 * reads. The phase-4 editors maintain it from there.
 */
export function backfillEnumFields(
  devices: Device[],
  enums: any,
): { devices: Device[]; changed: number } {
  let changed = 0;
  const out = (devices ?? []).map((device) => {
    if (device.functions?.length || device.favorites?.length) return device;
    const functions = new Set<string>();
    const favorites = new Set<string>();
    for (const control of device.controls ?? []) {
      if (!control.stateId) continue;
      for (const id of enumsOfState(enums, control.stateId, "functions")) {
        functions.add(id);
      }
      for (const id of enumsOfState(enums, control.stateId, "favorites")) {
        favorites.add(id);
      }
    }
    if (!functions.size && !favorites.size) return device;
    changed++;
    return {
      ...device,
      ...(functions.size ? { functions: [...functions] } : {}),
      ...(favorites.size ? { favorites: [...favorites] } : {}),
    };
  });
  return { devices: out, changed };
}

/** What the display shows while no page can be rendered yet. */
export type PlaceholderReason = "connecting" | "unreadable" | "none";

/**
 * Which notice the display deserves while it has no page to draw. "No pages
 * yet" is the *last* of the three: on a fresh start the document arrives a
 * moment after the socket, and a page-less first paint is a promise the app
 * has not kept yet. `absent`/`invalid` mean the read came back empty-handed —
 * that is "could not be read", never "there are no pages".
 */
export function pagePlaceholder(
  connected: boolean,
  kind: LoadedPages["kind"] | null,
): PlaceholderReason {
  if (!connected || kind === null) return "connecting";
  if (kind === "absent" || kind === "invalid") return "unreadable";
  return "none";
}
