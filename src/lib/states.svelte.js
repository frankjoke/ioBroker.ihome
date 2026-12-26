// @ts-nocheck
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { getUsedStateIds } from "#lib/stores/program-states.svelte.ts";
import { SvelteSet } from "svelte/reactivity";

const loaded = new SvelteSet();
/** Ids whose *object* was fetched: a raw slot needs `common.write` to toggle. */
const objectsLoaded = new SvelteSet();
let loading = false;
let rerun = false;
/** Main tile values are in; history/sparklines may start fetching now. */
let statesReady = $state(false);

export function statesAreReady() {
  return statesReady;
}

// One request for a whole batch: `getStates(ids)` returns every value at once,
// so the tiles fill in one pass instead of trickling in per round trip.
const BULK = 200;

function isRecord(value) {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Error)
  );
}

async function readStateBatch(ids) {
  if (!ioBroker.connected) return;
  const bulk = await Promise.resolve(
    ioBroker.emitAsync("getStates", ids),
  ).catch(() => null);
  if (isRecord(bulk)) {
    for (const [id, state] of Object.entries(bulk)) {
      if (state && typeof state === "object") {
        ioBroker.states.update(id, state);
      }
    }
    return;
  }
  // Older/restricted sockets may refuse the list command: keep the per-id path.
  await Promise.all(
    ids.map((id) =>
      Promise.resolve(ioBroker.getState(id, true)).catch(() => {
        /* ignore single state failures */
      }),
    ),
  );
}

async function readObjectBatch(ids) {
  if (!ioBroker.connected) return;
  const bulk = await Promise.resolve(
    ioBroker.emitAsync("getObjects", ids),
  ).catch(() => null);
  if (isRecord(bulk)) {
    for (const [id, obj] of Object.entries(bulk)) {
      if (obj && typeof obj === "object") ioBroker.objects.update(id, obj);
    }
    return;
  }
  await Promise.all(
    ids.map((id) =>
      Promise.resolve(ioBroker.getObject(id)).catch(() => {
        /* ignore single object failures */
      }),
    ),
  );
}

// Load the current value of every *used* state into the shared StateMap.
// "Used" states are the ones referenced by the device registry plus program
// logic ids (the device list). Only these live in the state
// cache and only these are updated on stateChange. Runs once after the
// connection and again whenever the registry adds new state ids; batches yield
// to keep the UI responsive.
/**
 * Re-read every used state from scratch. Call this on every (re)connect: the
 * `loaded` set otherwise keeps ids that may have changed while we were away, and
 * a stale value is not cosmetic here — a toggle writes *relative* to it, so one
 * press would toggle twice (or appear to do nothing) until something else
 * refreshed the value.
 */
export async function reloadUsedStates() {
  loaded.clear();
  objectsLoaded.clear();
  return loadUsedStates();
}

export async function loadUsedStates() {
  if (loading) {
    rerun = true;
    return;
  }
  loading = true;
  // statesReady starts false for the first load and stays true afterwards, so
  // a background resync never swaps the display for a loading screen.
  try {
    // Arm the subscriptions first: whatever changed between the last
    // subscribe and this read would otherwise never reach the cache.
    ioBroker.syncSubscriptions?.();
    const pending = [...getUsedStateIds()].filter((id) => !loaded.has(id));
    for (const id of pending) loaded.add(id);
    for (let i = 0; i < pending.length; i += BULK) {
      if (!ioBroker.connected) break;
      await readStateBatch(pending.slice(i, i + BULK));
      await new Promise((r) => setTimeout(r, 0));
    }
    // Metadata of the same ids: a raw slot's writability, unit and label come
    // from the object, not from the value. Without it a switch is read-only.
    const objectIds = [...getUsedStateIds()].filter(
      (id) => !objectsLoaded.has(id) && !ioBroker.objects?.has?.(id),
    );
    for (const id of objectIds) objectsLoaded.add(id);
    for (let i = 0; i < objectIds.length; i += BULK) {
      if (!ioBroker.connected) break;
      await readObjectBatch(objectIds.slice(i, i + BULK));
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    loading = false;
  }
  if (rerun) {
    rerun = false;
    await loadUsedStates();
  } else {
    statesReady = true;
  }
}
