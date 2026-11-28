// One generic reader for the web adapter's directory listings and for the
// picker pages some icon adapters ship: fetch a base path, take its links, and
// treat slash-terminated ones as folders and image ones as icons.

import { keywordWords } from "#lib/config/icon-library.ts";

export interface SourceEntry {
  /** Site-absolute path (`/icons-freepic/gadgets/`). */
  path: string;
  label: string;
  kind: "folder" | "icon";
}

const ICON_EXT = /\.(svg|png|jpe?g|webp|gif|ico)$/i;

export interface IconSourceChoice {
  path: string;
  label: string;
}

/** The roots the adapter browser offers: every installed adapter with "icon" in
 *  its name (web serves it at `/<adapter>/`), the iqontrol image folder and
 *  every `*.meta` file space. */
export function iconSourceChoices(
  adapterNames: Iterable<string>,
  metaSpaces: Iterable<string>,
): IconSourceChoice[] {
  const choices = new Map<string, IconSourceChoice>();
  const adapters = [...adapterNames];
  for (const name of adapters) {
    if (!name || !/icon/i.test(name)) continue;
    choices.set(`/${name}/`, { path: `/${name}/`, label: name });
  }
  // iqontrol's www carries both `images/` and `userimages/`, so its root is the
  // one entry; the separate meta space would only duplicate the latter.
  if (adapters.includes("iqontrol")) {
    choices.set("/iqontrol/", { path: "/iqontrol/", label: "iqontrol" });
  }
  for (const id of metaSpaces) {
    if (!id || id === "iqontrol.meta") continue;
    choices.set(`/${id}/`, { path: `/${id}/`, label: id });
  }
  return [...choices.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function parseListing(html: string, baseHref: string): SourceEntry[] {
  const base = new URL(baseHref);
  const seen = new Set<string>();
  const entries: SourceEntry[] = [];
  const attribute = /(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let match: RegExpExecArray | null;
  while ((match = attribute.exec(html))) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("?")) continue;
    // The listing's own parent link.
    if (raw === "." || raw === ".." || raw.startsWith("../")) continue;
    let url: URL;
    try {
      url = new URL(raw, base);
    } catch {
      continue;
    }
    // Only this ioBroker's own files; an external icon link would need its own
    // source.
    if (url.origin !== base.origin) continue;
    const pathname = url.pathname;
    if (!pathname || pathname === base.pathname) continue;
    const folder = pathname.endsWith("/");
    if (!folder && !ICON_EXT.test(pathname)) continue;
    if (seen.has(pathname)) continue;
    const segments = pathname.split("/").filter(Boolean);
    const label = folder
      ? segments[segments.length - 1]
      : (segments[segments.length - 1] ?? "").replace(ICON_EXT, "");
    if (!label) continue;
    seen.add(pathname);
    entries.push({ path: pathname, label, kind: folder ? "folder" : "icon" });
  }
  return entries;
}

export interface DirRow {
  file?: string;
  isDir?: boolean;
}

/** Entries from the file API's `readDir`, so adapter folders need no HTML
 *  listing fetch: `/<namespace>/<folder>/` maps to `namespace` + `folder`. */
export function sourceEntriesFromDir(
  pathname: string,
  rows: DirRow[],
): SourceEntry[] {
  const base = String(pathname ?? "").replace(/^\/+|\/+$/g, "");
  const entries = new Map<string, SourceEntry>();
  for (const row of rows) {
    const name = String(row?.file ?? "").trim();
    if (!name) continue;
    const isDir = row.isDir === true;
    if (!isDir && !ICON_EXT.test(name)) continue;
    const path = `/${base}/${name}${isDir ? "/" : ""}`;
    entries.set(path, {
      path,
      label: isDir ? name : name.replace(ICON_EXT, ""),
      kind: isDir ? "folder" : "icon",
    });
  }
  return [...entries.values()].sort((a, b) =>
    a.kind === b.kind
      ? a.label.localeCompare(b.label)
      : a.kind === "folder"
        ? -1
        : 1,
  );
}

function pathSegments(value: string): string[] {
  return String(value ?? "")
    .replace(/^https?:\/\/[^/]+/i, "")
    .split("/")
    .filter(Boolean);
}

/** Keywords are the folder names between the source base and the file. */
export function keywordsFromPath(basePath: string, path: string): string[] {
  const base = pathSegments(basePath);
  const folders = pathSegments(path).slice(0, -1);
  const rest =
    base.length && base.every((segment, index) => folders[index] === segment)
      ? folders.slice(base.length)
      : folders;
  return [...new Set(rest.flatMap((segment) => keywordWords(segment)))];
}

/** The stored form `Icon` resolves: a site-absolute path for the web adapter's
 *  media root (`/icons-freepic/…`); an `adapter/` value is kept as written. */
export function importValue(_basePath: string, path: string): string {
  let value = String(path ?? "").trim();
  if (/^https?:/i.test(value)) {
    try {
      value = new URL(value).pathname;
    } catch {
      return value;
    }
  }
  if (/^(\/|adapter\/)/.test(value)) return value;
  return `/${value}`;
}
