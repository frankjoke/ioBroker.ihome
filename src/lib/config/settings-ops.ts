// Everything the settings document is allowed to be: parse and merge. The
// store and the layout call this module instead of restating them.

export type Settings = Record<string, unknown>;

export function parseSettings(raw: unknown): Settings | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Settings;
}

/** The document a first read gets: a never-written state (null/undefined/"")
 *  is an empty document — it gets seeded; malformed content stays unreadable
 *  and is never overwritten on load. */
export function settingsDocument(raw: unknown): Settings | null {
  if (raw === null || raw === undefined || raw === "") return {};
  return parseSettings(raw);
}

export function mergeSettings(
  current: Settings,
  patch: Partial<Settings>,
): Settings {
  return { ...current, ...patch };
}

/** The UI page's "hide the pencil" flag. */
export function effectiveHidePencil(value: unknown): boolean {
  return value === true;
}
