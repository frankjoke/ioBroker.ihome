const DEFAULT_NAMESPACE = "ihome.0";

export interface IPluginQuery {
  namespace: string;
  theme: "light" | "dark" | "auto";
  embedded: boolean;
  base?: string;
}

/** The iHome app base for a plugin served at `/ihome/iplugins/<id>.html`. */
export function resolveAppBase(href: string, override?: string | null): string {
  const url = override ? new URL(override, href) : new URL("../", href);
  return `${url.href.replace(/\/+$/, "")}/`;
}

/** The runtime Material Design Icons library, resolved against the app base. */
export function iconLibraryUrl(appBase: string): string {
  const base = appBase.endsWith("/") ? appBase : `${appBase}/`;
  return new URL("icon-library.js", base).href;
}

export interface MdiIcon {
  id: string;
  p: string;
  c: string;
  n?: Record<string, string>;
}

export interface MdiCategory {
  id: string;
  name?: Record<string, string>;
}

export interface IconLibrary {
  icons: MdiIcon[];
  categories: MdiCategory[];
}

/** Load `icon-library.js` through the app base, not the page's directory. */
export async function loadIconLibrary(appBase: string): Promise<IconLibrary> {
  const module = (await import(/* @vite-ignore */ iconLibraryUrl(appBase))) as {
    ICON_LIBRARY?: unknown;
    ICON_LIBRARY_CATEGORIES?: unknown;
  };
  if (
    !Array.isArray(module.ICON_LIBRARY) ||
    !Array.isArray(module.ICON_LIBRARY_CATEGORIES)
  ) {
    throw new Error("icon-library.js has an unexpected shape");
  }
  return {
    icons: module.ICON_LIBRARY as MdiIcon[],
    categories: module.ICON_LIBRARY_CATEGORIES as MdiCategory[],
  };
}

export function parseIPluginQuery(href: string): IPluginQuery {
  const params = new URL(href).searchParams;
  const theme = params.get("theme");
  const query: IPluginQuery = {
    namespace: params.get("namespace") || DEFAULT_NAMESPACE,
    theme: theme === "light" || theme === "dark" ? theme : "auto",
    embedded:
      params.get("embedded") === "1" || params.get("embedded") === "true",
  };
  const base = params.get("base");
  if (base) query.base = base;
  return query;
}
