import {
  availabilityProblems,
  optionsRootId,
  optionSubtree,
  validOptionLeaf,
  type OptionStoreIO,
  type OptionTreeEntry,
} from "./options.ts";
import { validStateId } from "./variables.ts";

/** Managed ID moves of the shared options tree. */

export type OptionRenameScope =
  | { kind: "option"; id: string }
  | { kind: "group"; id: string }
  | { kind: "root"; id: string };

export interface OptionRenameEntry {
  oldId: string;
  newId: string;
  object: Record<string, any>;
}

export interface OptionRenamePlan {
  scope: OptionRenameScope;
  rootId: string;
  newRootId: string;
  entries: OptionRenameEntry[];
}

export type OptionRenameResult =
  | { ok: true }
  | { ok: false; error: string; leftovers: string[] };

function parentOf(id: string): string {
  return id.split(".").slice(0, -1).join(".");
}

function message(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

function fail(error: string, leftovers: string[] = []): OptionRenameResult {
  return { ok: false, error, leftovers };
}

function movedId(scope: OptionRenameScope, oldId: string, newId: string): string {
  return `${newId}${oldId.slice(scope.id.length)}`;
}

export function buildOptionRenamePlan(
  objects: Map<string, any>,
  scope: OptionRenameScope,
  input: string,
): { plan: OptionRenamePlan } | { error: string } {
  const rootId = scope.kind === "root" ? scope.id : optionsRootId(objects);
  if (!rootId) return { error: "No options root found." };

  const scopeObject = objects.get(scope.id);
  if (!scopeObject) return { error: `Not found: ${scope.id}` };

  let newRootId = rootId;
  let newId: string;

  if (scope.kind === "root") {
    if (scopeObject.type !== "device") {
      return { error: "The options root is not a device." };
    }
    if (input === rootId) {
      return { error: "The new id is the same as the current id." };
    }
    if (input.startsWith(`${rootId}.`)) {
      return { error: "The new root is inside the current tree." };
    }
    if (!validStateId(input)) return { error: `${input}: invalid id` };
    const parent = parentOf(input);
    const parentObject = objects.get(parent);
    if (!parentObject) {
      return { error: `The new parent does not exist: ${parent}` };
    }
    if (parentObject.type === "state") {
      return { error: `The new parent is a state: ${parent}` };
    }
    newRootId = input;
    newId = input;
  } else if (scope.kind === "group") {
    if (scopeObject.type !== "channel") {
      return { error: "The group is not a channel." };
    }
    if (parentOf(scope.id) !== rootId) {
      return { error: "The group is not directly under the options root." };
    }
    if (!validOptionLeaf(input)) {
      return { error: `${input}: invalid id leaf` };
    }
    newId = `${rootId}.${input}`;
  } else {
    if (scopeObject.type !== "state") {
      return { error: "The option is not a state." };
    }
    if (!validOptionLeaf(input)) {
      return { error: `${input}: invalid id leaf` };
    }
    newId = `${parentOf(scope.id)}.${input}`;
  }

  const subtree = optionSubtree(objects, scope.id);
  if (!subtree.length) return { error: `Not found: ${scope.id}` };

  const oldIds = subtree.map((entry) => entry.id);
  const newIds = subtree.map((entry) => movedId(scope, entry.id, newId));
  const problems = availabilityProblems(objects, newIds, new Set(oldIds));
  if (problems.length) return { error: problems.join("; ") };

  const entries = subtree.map((entry, index) => ({
    oldId: entry.id,
    newId: newIds[index],
    object:
      scope.kind === "root" && entry.id === scope.id
        ? {
            ...entry.object,
            native: { ...(entry.object.native ?? {}), ihomeOptions: true },
          }
        : entry.object,
  }));

  return { plan: { scope, rootId, newRootId, entries } };
}

async function cleanup(
  created: OptionTreeEntry[],
  io: OptionStoreIO,
): Promise<string[]> {
  const leftovers: string[] = [];
  for (const entry of [...created].reverse()) {
    try {
      await io.delObject(entry.id);
    } catch {
      leftovers.push(entry.id);
    }
    if (entry.object.type === "state") {
      try {
        await io.delState(entry.id);
      } catch {
        // The value is already gone.
      }
    }
  }
  return leftovers;
}

export async function executeOptionRename(
  plan: OptionRenamePlan,
  io: OptionStoreIO,
): Promise<OptionRenameResult> {
  const sources: Record<string, any>[] = [];
  try {
    for (const entry of plan.entries) {
      const object = await io.getObject(entry.oldId);
      if (!object) return fail(`Source object disappeared: ${entry.oldId}`);
      sources.push(object);
    }
    for (const entry of plan.entries) {
      if (await io.getObject(entry.newId)) {
        return fail(`Destination already exists: ${entry.newId}`);
      }
    }
  } catch (failure) {
    return fail(message(failure));
  }

  const created: OptionTreeEntry[] = [];
  try {
    for (let index = 0; index < plan.entries.length; index++) {
      const entry = plan.entries[index];
      const object = { ...sources[index], _id: entry.newId };
      await io.setObject(entry.newId, object);
      created.push({ id: entry.newId, object });
    }

    const values: { entry: OptionRenameEntry; state: Record<string, any> }[] = [];
    for (const entry of plan.entries) {
      if (entry.object.type !== "state") continue;
      const state = await io.getState(entry.oldId, true);
      if (state) values.push({ entry, state });
    }
    for (const { entry, state } of values) {
      await io.setState(entry.newId, {
        val: state.val,
        ack: state.ack,
        ts: state.ts,
        from: state.from,
      });
    }

    for (const entry of plan.entries) {
      if (!(await io.getObject(entry.newId))) {
        throw new Error(`New object missing: ${entry.newId}`);
      }
    }
  } catch (failure) {
    return fail(message(failure), await cleanup(created, io));
  }

  const reversed = [...plan.entries].reverse();
  for (let index = 0; index < reversed.length; index++) {
    const entry = reversed[index];
    try {
      await io.delObject(entry.oldId);
      if (entry.object.type === "state") {
        await io.delState(entry.oldId).catch(() => undefined);
      }
    } catch (failure) {
      return fail(
        `Delete failed: ${message(failure)}`,
        reversed.slice(index).map((item) => item.oldId),
      );
    }
  }

  return { ok: true };
}

export async function deleteOptionSubtree(
  entries: OptionTreeEntry[],
  io: OptionStoreIO,
): Promise<OptionRenameResult> {
  const reversed = [...entries].reverse();
  for (let index = 0; index < reversed.length; index++) {
    const entry = reversed[index];
    try {
      await io.delObject(entry.id);
      if (entry.object.type === "state") {
        await io.delState(entry.id).catch(() => undefined);
      }
    } catch (failure) {
      return fail(
        `Delete failed: ${message(failure)}`,
        reversed.slice(index).map((item) => item.id),
      );
    }
  }
  return { ok: true };
}
