export interface IPluginManifest {
  id: string;
  title: string;
  description?: string;
  icon?: string;
  order?: number;
  optional?: boolean;
  version?: string;
  /** Internal tool apps are listed in the cog menu's Tools group. */
  tools?: boolean;
  /** Plain-click behavior; the shell default is embedded. */
  defaultMode?: "embedded" | "tab";
}

export interface IPluginIndex {
  version: 1;
  builtAt: number;
  plugins: IPluginManifest[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function parseIPluginManifest(value: unknown): IPluginManifest | null {
  if (!record(value)) return null;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!ID.test(id) || !title) return null;
  const manifest: IPluginManifest = { id, title };
  if (typeof value.description === "string" && value.description.trim()) {
    manifest.description = value.description.trim();
  }
  if (typeof value.icon === "string" && value.icon.trim()) {
    manifest.icon = value.icon.trim();
  }
  if (typeof value.order === "number" && Number.isFinite(value.order)) {
    manifest.order = value.order;
  }
  if (typeof value.optional === "boolean") {
    manifest.optional = value.optional;
  }
  if (typeof value.version === "string" && value.version.trim()) {
    manifest.version = value.version.trim();
  }
  if (value.tools === true) manifest.tools = true;
  if (value.defaultMode === "embedded" || value.defaultMode === "tab") {
    manifest.defaultMode = value.defaultMode;
  }
  return manifest;
}

export function parseIPluginIndex(value: unknown): IPluginIndex | null {
  if (!record(value)) return null;
  if (
    value.version !== 1 ||
    typeof value.builtAt !== "number" ||
    !Number.isFinite(value.builtAt) ||
    !Array.isArray(value.plugins)
  ) {
    return null;
  }
  const plugins: IPluginManifest[] = [];
  for (const entry of value.plugins) {
    const manifest = parseIPluginManifest(entry);
    if (!manifest) return null;
    plugins.push(manifest);
  }
  return { version: 1, builtAt: value.builtAt, plugins };
}

export function sortIPlugins(plugins: IPluginManifest[]): IPluginManifest[] {
  return [...plugins].sort(
    (left, right) =>
      (left.order ?? 100) - (right.order ?? 100) ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id),
  );
}

/** The entries the cog menu lists as tools, in menu order. */
export function toolEntries(index: IPluginIndex | null): IPluginManifest[] {
  return sortIPlugins(
    (index?.plugins ?? []).filter((plugin) => plugin.tools === true),
  );
}

export function buildIPluginIndex(
  manifests: IPluginManifest[],
  builtAt = Date.now(),
): IPluginIndex {
  return { version: 1, builtAt, plugins: sortIPlugins(manifests) };
}

function baseUrl(base: string): URL {
  return new URL(`${base.replace(/\/+$/, "")}/`);
}

export function ipluginIndexUrl(base: string): string {
  return new URL("iplugins/index.json", baseUrl(base)).href;
}

export function ipluginUrl(base: string, id: string, builtAt?: number): string {
  const url = new URL(`iplugins/${id}.html`, baseUrl(base));
  if (builtAt !== undefined) url.searchParams.set("v", String(builtAt));
  return url.href;
}

export async function loadIPluginIndex(
  base: string,
  fetchFn: typeof fetch = fetch,
): Promise<IPluginIndex | null> {
  try {
    const response = await fetchFn(ipluginIndexUrl(base), {
      cache: "no-store",
    });
    if (!response.ok) return null;
    return parseIPluginIndex(await response.json());
  } catch {
    return null;
  }
}
