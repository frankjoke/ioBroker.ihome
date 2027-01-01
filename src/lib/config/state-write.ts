import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { currentStateFrom } from "#lib/config/user-from.ts";
import {
  IOT_CUSTOM_KEY,
  hasSmartName,
  smartNameOf,
  variableNameOf,
  withSmartNameDisabled,
  withSmartNameLanguage,
  withSmartNameRemoved,
  withSmartNameValue,
  withVariableName,
  type SmartName,
} from "#adapter/state-names.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

async function readObject(id: string): Promise<Record<string, any>> {
  if (!ioBroker.connected) throw new Error("Not connected to ioBroker");
  const object = (await ioBroker.emitAsync("getObject", id)) as Record<
    string,
    any
  > | null;
  if (!object || object.type !== "state") {
    throw new Error(`Not a state: ${id}`);
  }
  return object;
}

async function writeObject(
  id: string,
  object: Record<string, unknown>,
): Promise<void> {
  await ioBroker.emitAsync("setObject", id, object);
  ioBroker.objects?.update(id, object);
}

/** Remove a state object and its value through the adapter command: the web
 *  adapter's socket refuses delObject outside flot/fullcalendar. */
export async function deleteStateObject(id: string): Promise<void> {
  if (!ioBroker.connected) throw new Error("Not connected to ioBroker");
  const reply = (await ioBroker.sendTo(ioBroker.namespace, "states", {
    action: "delete",
    id,
  })) as { ok?: boolean; error?: string } | undefined;
  if (!reply?.ok) throw new Error(reply?.error ?? `Delete failed: ${id}`);
  (ioBroker.objects as any)?.delete?.(id);
  (ioBroker.states as any)?.delete?.(id);
}

/** Write the editable common fields as the logged-in admin. This is the same
 *  path Admin uses for a foreign adapter's state objects. */
export async function writeStateCommon(
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const object = await readObject(id);
  const common: Record<string, any> = record(object.common)
    ? { ...object.common }
    : {};
  if (typeof patch.name === "string") common.name = patch.name.trim();
  for (const key of ["role", "unit", "desc", "type"] as const) {
    if (typeof patch[key] === "string") common[key] = patch[key];
  }
  for (const key of ["min", "max", "step"] as const) {
    if (!(key in patch)) continue;
    if (patch[key] === null) delete common[key];
    else common[key] = patch[key];
  }
  for (const key of ["read", "write"] as const) {
    if (typeof patch[key] === "boolean") common[key] = patch[key];
  }
  if ("states" in patch) {
    if (
      patch.states === null ||
      (record(patch.states) && Object.keys(patch.states).length === 0)
    ) {
      delete common.states;
    } else common.states = patch.states;
  }
  await writeObject(id, {
    ...(object.type !== undefined ? { type: object.type } : {}),
    ...(record(object.native) ? { native: object.native } : {}),
    common,
  });
}

async function writeCustomOnObject(
  id: string,
  object: Record<string, any>,
  custom: Record<string, unknown>,
): Promise<void> {
  const common: Record<string, any> = record(object.common)
    ? { ...object.common }
    : {};
  const previous = record(common.custom) ? common.custom : {};
  const next: Record<string, unknown> = { ...custom };
  for (const key of Object.keys(previous)) {
    if (!(key in next)) next[key] = null;
  }
  await writeObject(id, {
    ...(object.type !== undefined ? { type: object.type } : {}),
    ...(record(object.native) ? { native: object.native } : {}),
    common: { ...common, custom: next },
  });
}

/** Write a full custom record as the logged-in admin; keys dropped from the
 *  record are marked null so the object db removes them. */
export async function writeStateCustom(
  id: string,
  custom: Record<string, unknown>,
): Promise<void> {
  const object = await readObject(id);
  await writeCustomOnObject(id, object, custom);
}

export interface StateNameUpdate {
  variableName?: string;
  smartName?: { language: string; name: string; disabled: boolean };
}

/** Write iHome/Alexa name metadata on one state, preserving all other custom keys. */
export async function writeStateNames(
  id: string,
  update: StateNameUpdate,
): Promise<void> {
  const object = await readObject(id);
  const common: Record<string, any> = record(object.common)
    ? object.common
    : {};
  let custom: Record<string, unknown> = record(common.custom)
    ? { ...common.custom }
    : {};
  if ("variableName" in update) {
    custom = withVariableName(custom, update.variableName);
  }
  if (update.smartName) {
    const { language, name, disabled } = update.smartName;
    if (disabled) {
      custom = withSmartNameDisabled(custom, IOT_CUSTOM_KEY, true);
    } else {
      custom = withSmartNameDisabled(custom, IOT_CUSTOM_KEY, false);
      custom = withSmartNameLanguage(
        custom,
        IOT_CUSTOM_KEY,
        language,
        name,
      );
    }
  }
  await writeCustomOnObject(id, object, custom);
}

/** Move the iHome variable name from one state to another, clearing the source. */
export async function moveStateVariableName(
  fromId: string,
  toId: string,
): Promise<void> {
  if (fromId === toId) return;
  const source = await readObject(fromId);
  const name = variableNameOf(source);
  if (!name) throw new Error(`No iHome variable name on ${fromId}.`);
  const target = await readObject(toId);
  if (variableNameOf(target)) {
    throw new Error(`${toId} already has a variable name.`);
  }
  await writeStateNames(toId, { variableName: name });
  try {
    await writeStateNames(fromId, { variableName: "" });
  } catch (failure) {
    await writeStateNames(toId, { variableName: "" }).catch(() => {});
    throw failure;
  }
}

function targetHasSmartName(object: unknown): boolean {
  if (!record(object)) return false;
  const common = record(object.common) ? object.common : {};
  const custom = record(common.custom) ? common.custom : {};
  const iot = record(custom[IOT_CUSTOM_KEY]) ? custom[IOT_CUSTOM_KEY] : {};
  if (!("smartName" in iot)) return false;
  const value = iot.smartName;
  // iot clears a deleted name to false; an empty map/string is equally nameless.
  if (value === false) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (record(value)) return Object.keys(value).length > 0;
  return true;
}

async function writeSmartName(
  id: string,
  smartName: SmartName | undefined,
): Promise<void> {
  const object = await readObject(id);
  const common = record(object.common) ? object.common : {};
  const custom = record(common.custom) ? common.custom : {};
  await writeCustomOnObject(
    id,
    object,
    smartName === undefined
      ? withSmartNameRemoved(custom, IOT_CUSTOM_KEY)
      : withSmartNameValue(custom, IOT_CUSTOM_KEY, smartName),
  );
}

/** Move the whole iot smartName entry from one state to another, clearing source. */
export async function moveStateSmartName(
  fromId: string,
  toId: string,
): Promise<void> {
  if (fromId === toId) return;
  const source = await readObject(fromId);
  const smartName = smartNameOf(source);
  if (!hasSmartName(smartName)) {
    throw new Error(`No Alexa name on ${fromId}.`);
  }
  const target = await readObject(toId);
  if (targetHasSmartName(target)) {
    throw new Error(`${toId} already has an Alexa name.`);
  }
  await writeSmartName(toId, smartName);
  try {
    await writeSmartName(fromId, undefined);
  } catch (failure) {
    await writeSmartName(toId, undefined).catch(() => {});
    throw failure;
  }
}

/** Write a live value from the state editor. `ack` distinguishes a command
 *  from a confirmed reading, so read-only data states can be simulated too. */
export async function writeStateValue(
  id: string,
  value: unknown,
  ack: boolean,
): Promise<void> {
  await ioBroker.emitAsync("setState", id, {
    val: value,
    ack,
    ts: Date.now(),
    from: currentStateFrom(ioBroker.namespace),
  });
}
