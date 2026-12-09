import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { optionStateSnapshot, type OptionStoreIO } from "./options.ts";
import type {
  OptionReference,
  OptionReferenceIO,
} from "./option-references.ts";
import { iHomeInstanceIds } from "./instance-options.ts";
import { configId } from "./config-id.ts";
import { listMetaDir, readMetaText } from "./meta-files.ts";
import { TEMPLATE_KINDS } from "./template-file.ts";
import { templateMetaFolder } from "./template-files.ts";

function assertConnected(): void {
  // The connect wrappers turn a socket failure into null/undefined; a managed
  // rename must see the error instead of treating it as "missing".
  if (!ioBroker.connected) throw new Error("Not connected to ioBroker");
}

/** The browser socket as the options store's object/state API. */
export const browserOptionStoreIO: OptionStoreIO = {
  async getObject(id) {
    assertConnected();
    const object = (await ioBroker.emitAsync("getObject", id)) as
      | Record<string, any>
      | undefined;
    if (object) (ioBroker.objects as any)?.update?.(id, object);
    return object ?? null;
  },

  async setObject(id, object) {
    assertConnected();
    await ioBroker.emitAsync("setObject", id, object);
    (ioBroker.objects as any)?.update?.(id, object);
  },

  async getState(id) {
    assertConnected();
    const live = (await ioBroker.emitAsync("getState", id)) as
      | Record<string, any>
      | undefined;
    if (live) (ioBroker.states as any)?.update?.(id, live);
    return optionStateSnapshot(live ?? null);
  },

  async setState(id, state) {
    assertConnected();
    await ioBroker.emitAsync("setState", id, state);
  },

  async delObject(id) {
    assertConnected();
    // delObject is fire-and-forget on some brokers: waiting for an ack can
    // time out although the object is already gone. Send it, then verify.
    ioBroker.emitOnly("delObject", id);
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((resolve) =>
        setTimeout(resolve, attempt === 0 ? 100 : 300),
      );
      if (!(await ioBroker.emitAsync("getObject", id))) {
        (ioBroker.objects as any)?.delete?.(id);
        return;
      }
    }
    throw new Error(`Object still exists after delete: ${id}`);
  },

  async delState(id) {
    assertConnected();
    // The value is best-effort after its object is gone; do not wait for an ack.
    ioBroker.emitOnly("delState", id);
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
      assertConnected();
      const state = (await ioBroker.emitAsync(
        "getState",
        configId(document, instance),
      )) as Record<string, any> | undefined;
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

    async readEnums(ids) {
      assertConnected();
      const references: OptionReference[] = [];
      const enums = ioBroker.enums as any;
      for (const kind of ["rooms", "functions"] as const) {
        for (const entry of enums?.getList?.(kind) ?? []) {
          const members = Array.isArray(entry?.common?.members)
            ? entry.common.members
            : [];
          for (const id of ids) {
            if (!members.includes(id)) continue;
            references.push({
              instance: "",
              document: `enum.${kind}`,
              path: entry._id,
              snippet: `${entry._id} contains ${id}`,
            });
          }
        }
      }
      return references;
    },

    async readTemplates() {
      assertConnected();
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
