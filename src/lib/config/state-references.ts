/** Which variables, logics and tile slots reference one broker state. */
import {
  extractRefCalls,
  extractStringLiterals,
} from "#logic/expr-code.ts";
import type { LogicDef } from "#logic/types.ts";
import type { GlobalVariable } from "#lib/config/variables.ts";
import { resolveVariable, stateIdFor } from "#lib/config/variables.ts";
import type {
  Page,
  Placement,
  Slot,
  SlotSource,
  TileConfig,
} from "#lib/types/display.ts";

export type LogicReferenceRole = "input" | "output" | "read" | "write" | "state";

export interface VariableStateReference {
  variableId: string;
  name: string;
}

export interface LogicStateReference {
  logicId: string;
  name: string;
  kind: LogicDef["kind"];
  role: LogicReferenceRole;
  detail: string;
}

export interface TileStateReference {
  pageId: string;
  pageTitle: string;
  sectionId: string;
  sectionTitle: string;
  placementId: string;
  tileTitle: string;
  role: "slot" | "active" | "rule";
  slotIndex?: number;
  slotKind?: string;
  slotLabel?: string;
  detail: string;
}

export interface StateReferences {
  variables: VariableStateReference[];
  logics: LogicStateReference[];
  tiles: TileStateReference[];
}

export interface StateReferenceInput {
  logics: readonly LogicDef[];
  variables: readonly GlobalVariable[];
  pages: readonly Page[];
  namespace: string;
}

function resolvedRef(
  ref: unknown,
  variables: readonly GlobalVariable[],
): string | null {
  const value = String(ref ?? "").trim();
  if (!value || value.startsWith("$")) return null;
  if (value.includes(".")) return value;
  const id = resolveVariable(value, [...variables])?.stateId;
  return id && id.includes(".") ? id : null;
}

function codeEntries(
  value: unknown,
  path: string,
  out: Array<{ path: string; code: string }>,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      codeEntries(item, `${path}[${index}]`, out),
    );
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      const next = path ? `${path}.${key}` : key;
      if (key === "code" && typeof item === "string") {
        out.push({ path: next, code: item });
      } else {
        codeEntries(item, next, out);
      }
    }
  }
}

function stateSourceRefs(
  source: string | SlotSource | undefined,
  variables: readonly GlobalVariable[],
): string[] {
  if (!source) return [];
  if (typeof source === "string") {
    const id = resolvedRef(source, variables);
    return id ? [id] : [];
  }
  if (source.kind === "state") {
    const id = stateIdFor(source.stateId, [...variables]);
    return id && id.includes(".") ? [id] : [];
  }
  return [];
}

function tileReferences(
  page: Page,
  placement: Placement,
  tile: TileConfig | undefined,
  target: string,
  variables: readonly GlobalVariable[],
): TileStateReference[] {
  const out: TileStateReference[] = [];
  const base = {
    pageId: page.id,
    pageTitle: page.title || page.id,
    sectionId: "",
    sectionTitle: "",
    placementId: placement.id,
    tileTitle: placement.title || placement.id,
  };
  if (!tile) return out;
  if (stateSourceRefs(tile.active?.source, variables).includes(target)) {
    out.push({
      ...base,
      role: "active",
      detail: "tile active condition",
    });
  }
  for (const [index, slot] of (tile.slots ?? []).entries()) {
    const label = slot.label || "";
    if (stateSourceRefs(slot.source, variables).includes(target)) {
      out.push({
        ...base,
        role: "slot",
        slotIndex: index,
        slotKind: slot.kind,
        slotLabel: label || undefined,
        detail: `slot ${index + 1} (${slot.kind}${label ? ` “${label}”` : ""})`,
      });
    }
    if (stateSourceRefs(slot.from, variables).includes(target)) {
      out.push({
        ...base,
        role: "slot",
        slotIndex: index,
        slotKind: slot.kind,
        slotLabel: label || undefined,
        detail: `slot ${index + 1} source ${slot.from}`,
      });
    }
    for (const rule of slot.rules ?? []) {
      for (const call of extractRefCalls(rule.when ?? "")) {
        if (resolvedRef(call.name, variables) === target) {
          out.push({
            ...base,
            role: "rule",
            slotIndex: index,
            slotKind: slot.kind,
            slotLabel: label || undefined,
            detail: `slot ${index + 1} rule ${call.fn}(${call.name})`,
          });
        }
      }
    }
  }
  return out;
}

function logicReferences(
  logic: LogicDef,
  target: string,
  variables: readonly GlobalVariable[],
  namespace: string,
): LogicStateReference[] {
  const out: LogicStateReference[] = [];
  const seen = new Set<string>();
  const add = (
    role: LogicReferenceRole,
    detail: string,
  ): void => {
    const key = `${role}\u0000${detail}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      logicId: logic.id,
      name: logic.name || logic.id,
      kind: logic.kind,
      role,
      detail,
    });
  };

  const output = logic.output;
  if (output?.scope === "state" && resolvedRef(output.ref, variables) === target) {
    add("output", `output state ${output.ref}`);
  } else if (
    output?.scope === "logic" &&
    `${namespace}.Logic.${logic.id}` === target
  ) {
    add("output", `output Logic.${logic.id}`);
  }

  for (const [inputName, input] of Object.entries(logic.inputs ?? {})) {
    if (input?.from?.type !== "state") continue;
    const refs = [input.from.ref, ...(input.from.refs ?? [])];
    for (const ref of refs) {
      if (resolvedRef(ref, variables) !== target) continue;
      const via =
        typeof ref === "string" && !ref.includes(".") ? ` via variable ${ref}` : "";
      add("input", `input “${inputName}”${via}`);
    }
  }

  if (logic.kind === "machine") {
    for (const [stateName, state] of Object.entries(logic.states ?? {})) {
      for (const row of state.on ?? []) {
        if (!row.on?.startsWith("$var.")) continue;
        const variable = row.on.slice("$var.".length);
        if (resolveVariable(variable, [...variables])?.stateId === target) {
          add("state", `state “${stateName}” via variable ${variable}`);
        }
      }
    }
  }

  const codes: Array<{ path: string; code: string }> = [];
  codeEntries(logic, "", codes);
  for (const entry of codes) {
    const calls = extractRefCalls(entry.code);
    const direct = calls.some(
      (call) => resolvedRef(call.name, variables) === target,
    );
    for (const call of calls) {
      if (resolvedRef(call.name, variables) !== target) continue;
      const role: LogicReferenceRole =
        call.fn === "set" ? "write" : "read";
      add(role, `${call.fn}("${call.name}")`);
    }
    if (direct) continue;
    for (const literal of extractStringLiterals(entry.code)) {
      if (resolvedRef(literal, variables) !== target) continue;
      add("state", `string literal "${literal}"`);
    }
  }
  return out;
}

export function findStateReferences(
  stateId: string,
  input: StateReferenceInput,
): StateReferences {
  const target = String(stateId ?? "").trim();
  if (!target) return { variables: [], logics: [], tiles: [] };
  const variables = (input.variables ?? []).filter(
    (variable) => stateIdFor(variable.stateId ?? "", [...input.variables]) === target,
  );
  const logics: LogicStateReference[] = [];
  for (const logic of input.logics ?? []) {
    logics.push(
      ...logicReferences(logic, target, input.variables ?? [], input.namespace),
    );
  }
  const tiles: TileStateReference[] = [];
  for (const page of input.pages ?? []) {
    for (const group of page.groups ?? []) {
      for (const placement of group.tiles ?? []) {
        for (const ref of tileReferences(
          page,
          placement,
          placement.tile,
          target,
          input.variables ?? [],
        )) {
          ref.sectionId = group.id;
          ref.sectionTitle = group.title || group.id;
          tiles.push(ref);
        }
      }
    }
  }
  return {
    variables: variables.map((variable) => ({
      variableId: variable.id,
      name: variable.name,
    })),
    logics,
    tiles,
  };
}
