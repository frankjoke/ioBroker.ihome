import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import {
  defaultHistoryAdapter,
  historyCandidates,
  historyKeys,
  isHistoryCustom,
  withHistoryStorageType,
} from "./state-settings.ts";
import { writeStateCustom } from "./state-write.ts";

export interface AddStateHistoryResult {
  ok: boolean;
  key?: string;
  message: string;
}

/**
 * Enable the default history adapter for one state, reusing the first
 * configured history template. The caller refreshes the object store; the
 * state's `common.custom` then carries the new adapter.
 */
export async function addStateHistory(
  id: string,
  object: any,
  objects: Map<string, any>,
): Promise<AddStateHistoryResult> {
  if (!defaultHistoryAdapter(objects)) {
    return { ok: false, message: "No default history adapter is configured." };
  }
  const existing = historyKeys(object?.common?.custom);
  const key = historyCandidates(objects).find(
    (candidate) => !existing.includes(candidate),
  );
  if (!key) return { ok: false, message: "No history adapter found." };

  let template: Record<string, unknown> | undefined;
  for (const entry of objects.values()) {
    const value = entry?.common?.custom?.[key];
    if (isHistoryCustom(value)) {
      template = { ...(value as Record<string, unknown>) };
      break;
    }
  }
  const base = template
    ? { ...template, enabled: true, aliasId: "" }
    : {
        enabled: true,
        debounceTime: 0,
        blockTime: 0,
        changesOnly: false,
        aliasId: "",
      };
  const config = withHistoryStorageType(
    base,
    key,
    object?.common?.type,
  );
  try {
    await writeStateCustom(id, {
      ...(object?.common?.custom ?? {}),
      [key]: config,
    });
    await ioBroker.getObject(id, true).catch(() => undefined);
    return { ok: true, key, message: `History adapter ${key} added.` };
  } catch (failure) {
    return {
      ok: false,
      message: failure instanceof Error ? failure.message : String(failure),
    };
  }
}
