import {
  ipluginUrl,
  sortIPlugins,
  type IPluginIndex,
  type IPluginManifest,
} from "#lib/iplugin/manifest.ts";
import {
  isIPluginMessage,
  type IPluginMessage,
} from "#lib/iplugin/messages.ts";

export function hubEntries(index: IPluginIndex | null): IPluginManifest[] {
  return sortIPlugins(index?.plugins ?? []);
}

export function frameUrl(
  base: string,
  plugin: IPluginManifest,
  builtAt: number,
  namespace: string,
  theme: "light" | "dark",
  embedded = true,
  socket = "",
): string {
  const url = new URL(ipluginUrl(base, plugin.id, builtAt));
  url.searchParams.set("namespace", namespace);
  url.searchParams.set("theme", theme);
  // The built iPlugin otherwise derives the socket from its own host (the
  // Vite dev server) and waits ~10 s before giving up. In dev, point it at
  // the broker socket the SPA already uses.
  if (socket) url.searchParams.set("socket", socket);
  if (embedded) url.searchParams.set("embedded", "1");
  return url.href;
}

export function hostMessageAllowed(
  value: unknown,
  origin: string,
  expectedOrigin: string,
  source: unknown,
  expectedSource: unknown,
): value is IPluginMessage {
  return (
    origin === expectedOrigin &&
    source === expectedSource &&
    isIPluginMessage(value)
  );
}
