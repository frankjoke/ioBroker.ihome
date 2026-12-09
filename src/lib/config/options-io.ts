import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import type { OptionStoreIO } from "./options.ts";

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
    return (await ioBroker.getState(id, true)) as Record<string, any> | null;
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
