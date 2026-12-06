import { ioBroker, startUp } from "#lib/ioBrokerConnect.svelte.js";
import { initSettings } from "#lib/stores/settings.svelte.ts";
import { effectiveTheme } from "#lib/theme.svelte.js";
import { setAppBase } from "#lib/config/app-base.ts";
import { setIconWebBase } from "#lib/utils/icon-url.ts";
import { isHostMessage } from "./messages";
import { parseIPluginQuery, resolveAppBase } from "./boot";

export interface IPluginContext {
  id: string;
  namespace: string;
  appBase: string;
  embedded: boolean;
  theme: "light" | "dark";
  connected: boolean;
  ready: boolean;
  ioBroker: typeof ioBroker;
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
  setAppBase(appBase);
  const webBase = params.get("webBase") ?? "";
  if (webBase) setIconWebBase(webBase);
  const embedded = options.embedded ?? query.embedded;

  const dark =
    query.theme === "dark" ||
    (query.theme !== "light" && effectiveTheme() === "dark");
  globalThis.document.documentElement.classList.toggle("dark", dark);

  startUp({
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
  for (let i = 0; i < 50 && !ioBroker.connected; i++) {
    await ioBroker.wait(200);
  }
  const connected = !!ioBroker.connected;
  if (connected) {
    // A workbench picker builds its tree from the object cache; mount only
    // after the initial object/enum load, or it can open against a partial
    // list. The connect promise resolves when that load is done.
    await (
      ioBroker as { connectedPromise?: Promise<unknown> }
    ).connectedPromise?.catch(() => undefined);
    await initSettings().catch(() => undefined);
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
    ioBroker,
  };
}
