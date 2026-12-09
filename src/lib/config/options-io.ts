import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { optionStateSnapshot, type OptionStoreIO } from "./options.ts";
import type { OptionReferenceIO } from "./option-references.ts";
import { iHomeInstanceIds } from "./instance-options.ts";
import { configId } from "./config-id.ts";
import { listMetaDir, readMetaText } from "./meta-files.ts";
import { TEMPLATE_KINDS } from "./template-file.ts";
import { templateMetaFolder } from "./template-files.ts";

/** The browser socket as the options store's object/state API. */
export const browserOptionStoreIO: OptionStoreIO = {
  async getObject(id) {
    return (await ioBroker.getObject(id, true)) as Record<string, any> | null;
  },

  async setObject(id, object) {
    await ioBroker.emitAsync("setObject", id, object);
    (ioBroker.objects as any)?.update?.(id, object);
  },

  async getState(id) {
    const live = (await ioBroker.getState(id, true)) as any;
    return optionStateSnapshot(live);
  },

  async setState(id, state) {
    await ioBroker.emitAsync("setState", id, state);
  },

  async delObject(id) {
    await ioBroker.emitAsync("delObject", id);
    (ioBroker.objects as any)?.delete?.(id);
  },

  async delState(id) {
    await ioBroker.emitAsync("delState", id).catch(() => undefined);
    (ioBroker.states as any)?.delete?.(id);
  },
};

/** Config documents and template files across every iHome instance. */
export function browserOptionReferenceIO(): OptionReferenceIO {
  const objects = ioBroker.objects as unknown as Map<string, any>;
  const instances = [
    ...new Set(
      [...iHomeInstanceIds(objects), ioBroker.namespace].filter(Boolean),
    ),
  ];

  return {
    instances,

    async readConfig(instance, document) {
      const state = await ioBroker.getState(
        configId(document, instance),
        true,
      );
      if (!state) return null;
      let value: unknown = state.val;
      if (typeof value === "string") {
        try {
          value = JSON.parse(value);
        } catch {
          // Not JSON: search the raw document text.
        }
      }
      return value;
    },

    async readTemplates() {
      const files: { path: string; text: string }[] = [];
      for (const instance of instances) {
        for (const kind of TEMPLATE_KINDS) {
          const folder = templateMetaFolder(kind, instance);
          let entries: { name: string; isDir: boolean }[];
          try {
            entries = await listMetaDir("ihome.meta", folder);
          } catch (failure) {
            const text =
              failure instanceof Error ? failure.message : String(failure);
            if (text.includes("not a folder")) continue;
            throw failure;
          }
          for (const entry of entries) {
            if (entry.isDir || !entry.name.endsWith(".json")) continue;
            const path = `${folder}/${entry.name}`;
            const text = await readMetaText("ihome.meta", path);
            if (text !== null) files.push({ path, text });
          }
        }
      }
      return files;
    },
  };
}
