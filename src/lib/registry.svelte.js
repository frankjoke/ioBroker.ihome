// @ts-nocheck
// Persists the canonical device registry to an ioBroker state, mirroring the
// pattern: create the state if missing, load it once
// on connect, keep it in sync via onUpdate (with echo suppression) and debounce
// writes back to ioBroker.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import {
  deviceListId,
  getCanonicalRegistry,
  setCanonicalRegistry,
} from "#lib/stores/devices.svelte.ts";
import { loadUsedStates } from "#lib/states.svelte.js";
import { migrateRegistry } from "#lib/config/transform-ops.ts";
import { backfillEnumFields } from "#lib/config/pages-ops.ts";
import { SIZE_UNIT } from "#lib/config/size-ops.ts";
import { overrideListId } from "#lib/config/source-overrides.ts";
import { getSettings } from "#lib/stores/settings.svelte.ts";

let initPromise = null;
let saveTimer = null;
let lastSent = null;
/** How the stored device document last loaded. `pending`/`unreadable` block writes. */
let loadKind = $state("pending");

export function registryLoadKind() {
  return loadKind;
}

/** False until the device document was read successfully, and on a broken one. */
export function isRegistryWritable() {
  return loadKind === "loaded" || loadKind === "absent";
}

function parseRegistry(raw) {
  if (raw && typeof raw === "object" && "val" in raw) raw = raw.val;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object" && Array.isArray(raw.devices)) {
    return {
      version: raw.version ?? 0,
      updatedAt: raw.updatedAt ?? Date.now(),
      ...(raw.sizeUnit === 2 ? { sizeUnit: 2 } : {}),
      devices: raw.devices,
    };
  }
  return null;
}

async function ensureRegistryObject() {
  const obj = await ioBroker.getObject(deviceListId());
  if (!obj) {
    await ioBroker.emitAsync("setObject", deviceListId(), {
      type: "state",
      common: {
        name: "iHome device list",
        type: "json",
        role: "json",
        read: true,
        write: true,
      },
      native: {},
    });
  }
}

/**
 * One-time bridge from the broker's enum membership to the device fields the
 * display filters on: ioBroker admin/rega already knows which states belong to
 * `enum.functions.*` / `enum.favorites.*`, so a device gets those filled in when
 * it has none of its own. Explicit values are never overwritten.
 *
 * Runs after the registry and the enum cache are loaded; writes only when
 * something actually changed.
 */
export function backfillDeviceEnums() {
  if (!ioBroker.connected) return;
  const reg = getCanonicalRegistry();
  const { devices, changed } = backfillEnumFields(
    reg.devices ?? [],
    ioBroker.enums,
  );
  if (!changed) return;
  console.log("[registry] filled enum fields on", changed, "device(s)");
  setCanonicalRegistry({
    ...reg,
    version: (reg.version ?? 0) + 1,
    updatedAt: Date.now(),
    devices,
  });
  saveRegistry();
}

export function saveRegistry() {
  if (!isRegistryWritable()) return;
  // New state ids may have entered the used set — load their current values.
  void loadUsedStates();
  clearTimeout(saveTimer);
  const snapshot = JSON.stringify(getCanonicalRegistry());
  saveTimer = setTimeout(() => {
    lastSent = snapshot;
    ioBroker
      .setState(deviceListId(), snapshot)
      .then(() => console.log("[registry] setState OK"))
      .catch((e) => console.error("save registry:", e));
  }, 250);
}

async function devicesMigrated() {
  const st = await ioBroker
    .getState(overrideListId(ioBroker.namespace), true)
    .catch(() => null);
  let doc = st?.val ?? st?.value;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      return false;
    }
  }
  return !!doc && typeof doc === "object" && doc.migratedDevices === true;
}

export function initRegistry() {
  if (!initPromise) {
    initPromise = (async () => {
      const until = Date.now() + 10_000;
      while (!ioBroker.connected && Date.now() < until) {
        await ioBroker.wait(200);
      }
      if (await devicesMigrated()) {
        loadKind = "loaded";
        console.log("[registry] devices migrated to overrides — skipping legacy deviceList");
        return;
      }
      try {
        await ensureRegistryObject();
      } catch (e) {
        console.error("initRegistry ensureRegistryObject:", e);
      }
      const st = await ioBroker.getState(deviceListId(), true);
      if (st) {
        st.onUpdate = (_cl, state) => {
          const parsed = parseRegistry(state?.val);
          if (!parsed) return true;
          const asString = JSON.stringify(parsed);
          if (lastSent !== null && lastSent === asString) {
            console.log("[registry] onUpdate -> ignore echo (skip)");
            return true;
          }
          console.log("[registry] onUpdate -> apply");
          setCanonicalRegistry(
            migrateRegistry(parsed, getSettings().sizeUnit === SIZE_UNIT),
          );
          if (parsed.sizeUnit !== SIZE_UNIT) saveRegistry();
          void loadUsedStates();
          return true;
        };
        const raw = st.value;
        const empty = raw === null || raw === undefined || raw === "";
        const parsed = empty ? null : parseRegistry(raw);
        if (empty) {
          loadKind = "absent";
        } else if (parsed) {
          loadKind = "loaded";
          setCanonicalRegistry(
            migrateRegistry(parsed, getSettings().sizeUnit === SIZE_UNIT),
          );
          if (parsed.sizeUnit !== SIZE_UNIT) saveRegistry();
          console.log(
            "[registry] init loaded:",
            parsed.devices?.length ?? 0,
            "devices",
          );
        } else {
          loadKind = "unreadable";
          console.error(
            "[registry] deviceList is unreadable — refusing to overwrite it",
          );
        }
        void loadUsedStates();
      } else {
        initPromise = null;
      }
    })().catch((e) => {
      console.error("initRegistry:", e);
      initPromise = null;
    });
  }
  return initPromise;
}
