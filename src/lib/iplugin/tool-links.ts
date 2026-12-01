import { ipluginUrl, type IPluginManifest } from "./manifest";

/** The only query params a tool may carry through the shell. */
export const TOOL_QUERY_KEYS = [
  "tab",
  "plugin",
  "kind",
  "id",
  "state",
  "logic",
] as const;

/** The allowlisted, non-empty params from a `?…`/`tab=…` search string. */
export function toolQuery(search: string): Record<string, string> {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  const out: Record<string, string> = {};
  for (const key of TOOL_QUERY_KEYS) {
    const value = params.get(key)?.trim();
    if (value) out[key] = value;
  }
  return out;
}

function queryString(query: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const key of TOOL_QUERY_KEYS) {
    const value = query[key]?.trim();
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** The SPA route that hosts a tool, without the leading `#`. */
export function toolHostPath(
  id: string,
  query: Record<string, string> = {},
): string {
  return `/tool/${encodeURIComponent(id)}${queryString(query)}`;
}

/** The absolute directory the app is served from. Unlike `appBase()` (which is
 *  relative in the production build), this is safe to put into a URL. */
export function toolAppBase(href: string): string {
  return new URL("./", href).href;
}

/** The host's start query: the URL wins, then the host's remembered tab. */
export function toolStartQuery(
  query: Record<string, string>,
  remembered?: unknown,
): Record<string, string> {
  const out = { ...query };
  if (!out.tab && typeof remembered === "string" && remembered.trim()) {
    out.tab = remembered.trim();
  }
  return out;
}

/** The same tool opened on its own, keeping the allowlisted deep link. */
export function toolStandaloneUrl(
  base: string,
  entry: IPluginManifest,
  builtAt: number,
  query: Record<string, string> = {},
): string {
  const url = new URL(ipluginUrl(base, entry.id, builtAt));
  for (const key of TOOL_QUERY_KEYS) {
    const value = query[key]?.trim();
    if (value) url.searchParams.set(key, value);
  }
  return url.href;
}

/** Old config links route into Settings; anything else stays untouched. */
export function legacyToolTarget(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathPart, searchPart = ""] = raw.split("?", 2);
  const route = pathPart.replace(/\/+$/, "") || "/";
  const query = toolQuery(searchPart);
  switch (route) {
    case "/setup":
      return `/tool/settings${queryString(query)}`;
    case "/plugins":
      return "/tool/settings?tab=plugins";
    case "/templates":
      return `/tool/settings${queryString({
        tab: "templates",
        plugin: query.plugin ?? "",
      })}`;
    case "/formulas":
      return "/tool/settings?tab=code&kind=formula";
    case "/settings":
    case "/server":
      return "/tool/settings?tab=connection";
    case "/ui":
      return "/tool/settings?tab=interface";
    // States, variables and logic live in the Workbench tool now.
    case "/states":
    case "/variables": {
      const tab =
        route === "/variables" || query.tab === "variables"
          ? "variables"
          : query.tab === "constants"
            ? "constants"
            : "states";
      return `/tool/workbench${queryString({
        tab,
        state: query.state ?? query.id ?? "",
      })}`;
    }
    case "/logic": {
      const tab =
        query.tab === "actions" || query.kind === "actions"
          ? "actions"
          : "logic";
      return `/tool/workbench${queryString({
        tab,
        logic: query.logic ?? query.id ?? "",
      })}`;
    }
    default:
      return null;
  }
}
