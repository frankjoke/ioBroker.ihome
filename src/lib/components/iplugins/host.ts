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
): string {
  const url = new URL(ipluginUrl(base, plugin.id, builtAt));
  url.searchParams.set("namespace", namespace);
  url.searchParams.set("theme", theme);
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
