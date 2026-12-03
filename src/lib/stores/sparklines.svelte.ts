// Sparkline settings that do not need an override: one document keyed by the
// visible state id, with the chart spec (source, duration, samples). The state
// itself is never touched — some adapters recreate their objects on every run.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { configId } from "#lib/config/config-id.ts";
import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
import type { HistorySpec } from "#lib/types/device.ts";

export interface SparkEntry {
  stateId: string;
  history: HistorySpec;
}

export interface SparkDocument {
  version: 1;
  entries: SparkEntry[];
}

export const sparkListId = () => configId("sparkList", ioBroker.namespace);

let document = $state<SparkDocument>({ version: 1, entries: [] });
let loaded = $state(false);
let initPromise: Promise<void> | null = null;
/** The last raw document applied from the broker, so a watcher can dedupe. */
let appliedText: string | null = null;

export function getSparklines(): SparkDocument {
  return document;
}

export function isSparklinesLoaded(): boolean {
  return loaded;
}

export function sparklineFor(stateId: string): HistorySpec | undefined {
  return document.entries.find((entry) => entry.stateId === stateId)?.history;
}

function parse(value: unknown): SparkDocument | null {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (raw == null || typeof raw !== "object") return null;
  const doc = raw as Record<string, unknown>;
  if (doc.version !== 1 || !Array.isArray(doc.entries)) return null;
  const entries: SparkEntry[] = [];
  for (const entry of doc.entries) {
    if (entry == null || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const stateId = typeof item.stateId === "string" ? item.stateId.trim() : "";
    const history = item.history as HistorySpec | undefined;
    if (!stateId || !history || typeof history.duration !== "number") continue;
    entries.push({ stateId, history });
  }
  return { version: 1, entries };
}

async function ensureSparkObject(): Promise<void> {
  const id = sparkListId();
  const object = await ioBroker.getObject(id);
  if (!object) {
    await ioBroker.emitAsync("setObject", id, {
      type: "state",
      common: {
        name: "iHome sparklines",
        type: "string",
        role: "text.json",
        read: true,
        write: true,
      },
      native: {},
    });
  }
}

export function initSparklines(): Promise<void> {
  registerProgramStateId(sparkListId());
  if (!initPromise) {
    initPromise = (async () => {
      const until = Date.now() + 10_000;
      while (!ioBroker.connected && Date.now() < until) {
        await ioBroker.wait(200);
      }
      if (!ioBroker.connected) {
        initPromise = null;
        return;
      }
      await ensureSparkObject().catch(() => undefined);
      const state = await ioBroker.getState(sparkListId(), true);
      const raw = state?.val;
      if (raw == null || String(raw).trim() === "") {
        document = { version: 1, entries: [] };
        loaded = true;
        return;
      }
      const parsed = parse(raw);
      if (!parsed) {
        loaded = false;
        return;
      }
      document = parsed;
      loaded = true;
    })().catch(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

/** Apply a document another page/tool just wrote (live across pages). */
export function applySparklinesValue(value: unknown): void {
  if (value === undefined || value === null) return;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text || text === appliedText) return;
  const parsed = parse(value);
  if (!parsed) return;
  appliedText = text;
  document = parsed;
  loaded = true;
}

async function write(next: SparkDocument): Promise<boolean> {
  try {
    await ioBroker.setState(sparkListId(), JSON.stringify(next), true);
    document = next;
    return true;
  } catch {
    return false;
  }
}

export async function saveSparkline(
  stateId: string,
  history: HistorySpec,
): Promise<boolean> {
  const entries = document.entries.filter((entry) => entry.stateId !== stateId);
  entries.push({ stateId, history });
  return await write({ version: 1, entries });
}

export async function removeSparkline(stateId: string): Promise<boolean> {
  return await write({
    version: 1,
    entries: document.entries.filter((entry) => entry.stateId !== stateId),
  });
}
