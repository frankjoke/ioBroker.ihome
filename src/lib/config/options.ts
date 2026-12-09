import { localizeName } from "./format.ts";
import { validStateId } from "./variables.ts";

/** The shared options tree: one device, channel groups, state options. */

export const OPTIONS_ROOT_ID = "ihome.meta.Options";
export const OPTIONS_ROOT_NAME = "iHome.Options";
export const OPTIONS_MARKER = "ihomeOptions";

export interface OptionStoreIO {
  getObject(id: string): Promise<Record<string, any> | null>;
  setObject(id: string, object: Record<string, any>): Promise<void>;
  getState(id: string, ack?: boolean): Promise<Record<string, any> | null>;
  setState(id: string, state: Record<string, any>): Promise<void>;
  delObject(id: string): Promise<void>;
  delState(id: string): Promise<void>;
}

export interface OptionItem {
  id: string;
  leaf: string;
  name: string;
  object: Record<string, any>;
}

export interface OptionGroup extends OptionItem {
  options: OptionItem[];
}

export interface OptionTreeEntry {
  id: string;
  object: Record<string, any>;
}

function parentOf(id: string): string {
  return id.split(".").slice(0, -1).join(".");
}

function leafOf(id: string): string {
  return id.split(".").pop() ?? id;
}

function itemOf(id: string, object: Record<string, any>): OptionItem {
  const leaf = leafOf(id);
  return {
    id,
    leaf,
    name: localizeName(object.common?.name) || leaf,
    object,
  };
}

/** A root the page has marked; no unmarked fallback. */
export function markedOptionsRootId(objects: Map<string, any>): string | null {
  const marked: string[] = [];
  for (const [id, object] of objects) {
    if (object?.type === "device" && object?.native?.[OPTIONS_MARKER] === true) {
      marked.push(id);
    }
  }
  if (!marked.length) return null;
  return marked.includes(OPTIONS_ROOT_ID)
    ? OPTIONS_ROOT_ID
    : marked.sort((a, b) => a.localeCompare(b))[0];
}

/** The marked root, else the conventional default when it is a device. */
export function optionsRootId(objects: Map<string, any>): string | null {
  const marked = markedOptionsRootId(objects);
  if (marked) return marked;
  return objects.get(OPTIONS_ROOT_ID)?.type === "device"
    ? OPTIONS_ROOT_ID
    : null;
}

/** One group level: channels directly under the root, states directly under each. */
export function optionGroups(
  objects: Map<string, any>,
  rootId: string,
): OptionGroup[] {
  const groups: OptionGroup[] = [];
  for (const [id, object] of objects) {
    if (object?.type !== "channel" || parentOf(id) !== rootId) continue;
    const options: OptionItem[] = [];
    for (const [optionId, option] of objects) {
      if (option?.type !== "state" || parentOf(optionId) !== id) continue;
      options.push(itemOf(optionId, option));
    }
    options.sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        a.id.localeCompare(b.id),
    );
    const group = itemOf(id, object) as OptionGroup;
    group.options = options;
    groups.push(group);
  }
  return groups.sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
      a.id.localeCompare(b.id),
  );
}

/** The object itself plus every descendant, parents before children. */
export function optionSubtree(
  objects: Map<string, any>,
  id: string,
): OptionTreeEntry[] {
  const entries: OptionTreeEntry[] = [];
  const prefix = `${id}.`;
  for (const [entryId, object] of objects) {
    if (entryId !== id && !entryId.startsWith(prefix)) continue;
    entries.push({ id: entryId, object });
  }
  return entries.sort(
    (a, b) =>
      a.id.split(".").length - b.id.split(".").length ||
      a.id.localeCompare(b.id),
  );
}

export function optionSubtreeIds(
  objects: Map<string, any>,
  id: string,
): string[] {
  return optionSubtree(objects, id).map((entry) => entry.id);
}

/** One ioBroker id segment: no dots and no whitespace. */
export function validOptionLeaf(value: string): boolean {
  return /^[^.\s]+$/.test(String(value ?? ""));
}

export function optionDefaultValue(type: string): unknown {
  switch (String(type ?? "").toLowerCase()) {
    case "number":
    case "multistate":
      return 0;
    case "boolean":
      return false;
    case "object":
      return {};
    case "array":
      return [];
    case "json":
      return "{}";
    default:
      return "";
  }
}

export function optionObject(
  _id: string,
  type: "device" | "channel",
  name: string,
  marker = false,
): Record<string, any> {
  return {
    type,
    common: { name },
    native: marker ? { [OPTIONS_MARKER]: true } : {},
  };
}

export function optionStateObject(
  name: string,
  common: Record<string, any>,
): Record<string, any> {
  return {
    type: "state",
    common: { name, ...common },
    native: {},
  };
}

export function mergedCommon(
  object: Record<string, any>,
  patch: Record<string, any>,
): Record<string, any> {
  return {
    ...object,
    common: { ...(object.common ?? {}), ...patch },
  };
}

/** A plain state snapshot from a live StateClass or a raw state record. */
export function optionStateSnapshot(
  live: Record<string, any> | null | undefined,
): Record<string, any> | null {
  if (!live) return null;
  return {
    val: live.val,
    ack: live.state?.ack ?? live.ack ?? false,
    ts: live.ts,
    from: live.from ?? "",
  };
}

/**
 * Find or create the shared root. Adopting writes the marker so a renamed root
 * stays discoverable; an unmarked default is never assumed adopted.
 */
export async function ensureOptionsRoot(
  objects: Map<string, any>,
  io: Pick<OptionStoreIO, "getObject" | "setObject">,
): Promise<{ id: string; object: Record<string, any> }> {
  const marked = markedOptionsRootId(objects);
  if (marked) {
    return { id: marked, object: objects.get(marked) };
  }

  const existing = await io.getObject(OPTIONS_ROOT_ID);
  if (existing) {
    if (existing.type !== "device") {
      throw new Error("ihome.meta.Options exists but is not a device.");
    }
    const object = {
      ...existing,
      native: { ...(existing.native ?? {}), [OPTIONS_MARKER]: true },
    };
    await io.setObject(OPTIONS_ROOT_ID, object);
    return { id: OPTIONS_ROOT_ID, object };
  }

  const object = optionObject(
    OPTIONS_ROOT_ID,
    "device",
    OPTIONS_ROOT_NAME,
    true,
  );
  await io.setObject(OPTIONS_ROOT_ID, object);
  return { id: OPTIONS_ROOT_ID, object };
}

/** Every new id must be free and a valid ioBroker state id. */
export function availabilityProblems(
  objects: Map<string, any>,
  ids: readonly string[],
  ownIds: ReadonlySet<string> = new Set(),
): string[] {
  const problems: string[] = [];
  for (const id of ids) {
    if (!validStateId(id)) {
      problems.push(`${id}: invalid id`);
    } else if (objects.has(id) && !ownIds.has(id)) {
      problems.push(`${id}: already exists`);
    }
  }
  return problems;
}
