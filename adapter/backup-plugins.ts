// Post-restore plugin runtime rebuild. Kept separate from main.ts so the
// settings/merge ordering and reload hooks are unit-tested.

import {
  mergePluginSettings,
  pluginSettingsDoc,
  type PluginSettingsDocument,
} from "./plugin-config";
import type { AdapterPlugin } from "./plugin-ops";

export interface PluginRestoreEnv {
  seeded: AdapterPlugin[];
  restored: PluginSettingsDocument;
  /** Merge restored plugin folders using the prepared settings document. */
  mergeFiles: (
    plugins: AdapterPlugin[],
    settings: PluginSettingsDocument,
  ) => Promise<AdapterPlugin[]>;
  /** Store the final plugin config and settings document (and persist it). */
  commit: (
    plugins: AdapterPlugin[],
    settings: PluginSettingsDocument,
  ) => Promise<void>;
  syncCollections: () => Promise<boolean>;
  reloadNetworkDevices: () => Promise<void>;
  loadLogics: () => Promise<void>;
  stopHost: () => Promise<void>;
  startHost: () => Promise<void>;
}

export async function restorePluginRuntime(
  env: PluginRestoreEnv,
): Promise<void> {
  const merged = mergePluginSettings(env.seeded, env.restored);
  const prepared: PluginSettingsDocument = {
    ...env.restored,
    settings: pluginSettingsDoc(merged, env.restored.settings).settings,
  };
  const plugins = await env.mergeFiles(merged, prepared);
  const finalDoc = pluginSettingsDoc(plugins, env.restored.settings);
  await env.commit(plugins, finalDoc);
  const collectionsChanged = await env.syncCollections();
  await env.reloadNetworkDevices();
  if (collectionsChanged) await env.loadLogics();
  await env.stopHost();
  await env.startHost();
}
