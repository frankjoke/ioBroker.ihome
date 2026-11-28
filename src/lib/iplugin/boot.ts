import { isHostMessage } from "./messages";

const DEFAULT_NAMESPACE = "ihome.0";

export interface IPluginQuery {
  namespace: string;
  theme: "light" | "dark" | "auto";
  embedded: boolean;
  base?: string;
}

export interface IPluginContext {
  id: string;
  namespace: string;
  appBase: string;
  embedded: boolean;
  theme: "light" | "dark";
  connected: boolean;
  ready: boolean;
  ioBroker: typeof import("$lib/ioBrokerConnect.svelte.js").ioBroker;
}

/** The iHome app base for a plugin served at `/ihome/iplugins/<id>.html`. */
export function resolveAppBase(href: string, override?: string | null): string {
  const url = override ? new URL(override, href) : new URL("../", href);
  return `${url.href.replace(/\/+$/, "")}/`;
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

/**
 * Resolve the app base/theme, start the direct ioBroker socket, load the shared
 * settings and return the context an iPlugin page uses.
 */
export async function startIPlugin(options: {
  id: string;
  embedded?: boolean;
}): Promise<IPluginContext> {
  const params = new URLSearchParams(globalThis.location.search);
  const query = parseIPluginQuery(globalThis.location.href);
  const appBase = resolveAppBase(globalThis.location.href, query.base);
  const embedded = options.embedded ?? query.embedded;

  const themeModule = await import("$lib/theme.svelte.js");
  const dark =
    query.theme === "dark" ||
    (query.theme !== "light" && themeModule.effectiveTheme() === "dark");
  globalThis.document.documentElement.classList.toggle("dark", dark);

  const connection = await import("$lib/ioBrokerConnect.svelte.js");
  connection.startUp({
    namespace: query.namespace,
    explicit: params.get("socket") || "",
    hostPort: params.get("hostPort") || "",
    fetchInfo: () =>
      globalThis
        .fetch(new URL("_socket/info.js", appBase), {
          signal: globalThis.AbortSignal.timeout(2000),
        })
        .then((response) => (response.ok ? response.text() : null))
        .catch(() => null),
  });
  for (let i = 0; i < 50 && !connection.ioBroker.connected; i++) {
    await connection.ioBroker.wait(200);
  }
  const connected = !!connection.ioBroker.connected;
  if (connected) {
    const settingsModule = await import("$lib/stores/settings.svelte");
    await settingsModule.initSettings().catch(() => undefined);
  }

  if (globalThis.window.parent !== globalThis.window) {
    globalThis.window.addEventListener("message", (event) => {
      if (event.origin !== globalThis.location.origin) return;
      if (isHostMessage(event.data) && event.data.type === "theme") {
        globalThis.document.documentElement.classList.toggle(
          "dark",
          event.data.dark,
        );
      }
    });
  }

  return {
    id: options.id,
    namespace: query.namespace,
    appBase,
    embedded,
    theme: dark ? "dark" : "light",
    connected,
    ready: connected,
    ioBroker: connection.ioBroker,
  };
}
