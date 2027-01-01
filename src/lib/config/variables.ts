import { nameText } from "#lib/config/format.ts";
import {
  reservedVariableName,
  validVariableName,
  variableNameOf,
} from "#adapter/state-names.ts";

/** A global variable: a friendly named reference to an ioBroker state (inside
 *  ihome.0 or anywhere else). */
export interface GlobalVariable {
  id: string;
  name: string;
  /** ioBroker common.type plus the editor's `json` shorthand (a JSON string
   *  state with role `json`) and `multistate` (values with labels). */
  type: string;
  /** The full ioBroker state id. */
  stateId?: string;
  unit?: string;
  notes?: string;
  /** The created state's object settings — read only when the state is created
   *  (an existing state keeps its own; nothing is ever overwritten). */
  role?: string;
  /** Multistate value → label map, written to `common.states`. */
  states?: Record<string, string>;
  /** Enum ids (`enum.rooms.*`, `enum.functions.*`) the created state joins. */
  enums?: string[];
  min?: number;
  max?: number;
  step?: number;
}

export interface VariableLibrary {
  version: number;
  updatedAt: number;
  variables: GlobalVariable[];
}

/** The adapter's variables folder, created only when a state is placed there. */
export const VARIABLES_FOLDER_ID = "ihome.0.Variables";

/** Split a state id into its adapter instance and the path below it. */
export function splitStateId(id: string): {
  namespace: string;
  relative: string;
} {
  const parts = String(id ?? "").split(".");
  if (parts.length < 3) return { namespace: "", relative: "" };
  return {
    namespace: parts.slice(0, 2).join("."),
    relative: parts.slice(2).join("."),
  };
}

/** Full state id from a namespace and a relative path; "" when incomplete. */
export function buildStateId(namespace: string, relative: string): string {
  const ns = String(namespace ?? "").trim();
  const rel = String(relative ?? "")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  return ns && rel ? `${ns}.${rel}` : "";
}

/** ioBroker ids have at least adapter.instance.path and no blank/spacey parts. */
export function validStateId(id: string): boolean {
  const parts = String(id ?? "").split(".");
  return (
    parts.length >= 3 && parts.every((p) => p.trim() !== "" && !/\s/.test(p))
  );
}

/** An iHome instance namespace (`ihome.0`, `ihome.1`, …). */
export function isIhomeNamespace(namespace: string): boolean {
  return /^ihome\.\d+$/.test(String(namespace ?? "").trim());
}

/** A name that can be saved: one word of letters, digits and underscores. */
export function validName(name: string): boolean {
  return validVariableName(name);
}

/**
 * Names an expression already uses: the scope helpers (`sum`, `get`, …), the
 * JS keywords, and the tile's own `active`. A variable of that name would
 * shadow or crash the expression, so the form refuses it.
 */
export function reservedName(name: string): boolean {
  return reservedVariableName(name);
}

/** Reference names are unique (case-insensitive) — the name *is* the handle. */
export function nameTaken(
  variables: GlobalVariable[],
  name: string,
  exceptId?: string,
): boolean {
  const key = String(name ?? "")
    .trim()
    .toLowerCase();
  if (!key) return false;
  return variables.some(
    (v) =>
      v.id !== exceptId &&
      String(v.name ?? "")
        .trim()
        .toLowerCase() === key,
  );
}

/** What a reference points at, once resolved. */
export interface VariableTarget {
  /** The real ioBroker state id. */
  stateId: string;
}

/**
 * What a stored reference means. A dotted string is a state id (never a
 * variable); a bare name is looked up in the list. Unknown names and a
 * variable without a state resolve to `null`.
 */
export function resolveVariable(
  ref: string,
  variables: GlobalVariable[],
): VariableTarget | null {
  const name = String(ref ?? "").trim();
  if (!name || name.includes(".")) return null;
  const v = variables.find((x) => x.name === name);
  if (!v?.stateId) return null;
  return { stateId: v.stateId };
}

/**
 * The locals a variable list contributes to an expression: the live value of
 * the state behind each variable.
 */
export function variableLocals(
  variables: GlobalVariable[],
  stateValue: (stateId: string) => unknown,
): { key: string; value: unknown }[] {
  const out: { key: string; value: unknown }[] = [];
  for (const v of variables ?? []) {
    if (!v.name || !v.stateId) continue;
    out.push({ key: v.name, value: stateValue(v.stateId) });
  }
  return out;
}

/** Extras an expression scope needs to know about the variables. */
export interface VariableScope {
  /** The names, with their current values. */
  locals: { key: string; value: unknown }[];
  /** A variable name as the state id behind it (for `get("name")`). */
  resolveId: (ref: string) => string | undefined;
}

/** Build the scope extras once, for both the rule engine and the formulas. */
export function variableScope(
  variables: GlobalVariable[],
  stateValue: (stateId: string) => unknown,
): VariableScope {
  return {
    locals: variableLocals(variables, stateValue),
    resolveId: (ref: string) =>
      resolveVariable(ref, variables)?.stateId ?? undefined,
  };
}

/**
 * Does a variable match a list's search box? Its id, name and state id, and
 * the broker state's own name and unit (spec: common.name joins search
 * everywhere).
 */
export function variableMatches(
  variable: GlobalVariable,
  object: any,
  query: string,
): boolean {
  const q = String(query ?? "")
    .trim()
    .toLowerCase();
  if (!q) return true;
  const common = object?.common ?? {};
  return [
    variable.id,
    variable.name,
    variable.stateId,
    variable.unit,
    nameText(common.name),
    common.unit,
  ].some(
    (text) =>
      text !== undefined &&
      text !== null &&
      String(text).toLowerCase().includes(q),
  );
}

/** State objects carrying custom.ihome.variableName as a GlobalVariable view. */
export function variablesFromObjects(
  objects: Map<string, any>,
): GlobalVariable[] {
  const out: GlobalVariable[] = [];
  for (const [stateId, object] of objects) {
    if (!object || object.type !== "state") continue;
    const name = variableNameOf(object);
    if (!name || !validName(name)) continue;
    const common =
      object.common && typeof object.common === "object" ? object.common : {};
    out.push({
      id: stateId,
      name,
      stateId,
      type: String(common.type ?? "mixed"),
      ...(typeof common.unit === "string" && common.unit
        ? { unit: common.unit }
        : {}),
      ...(typeof common.role === "string" && common.role
        ? { role: common.role }
        : {}),
    });
  }
  return out;
}

/**
 * The id the broker side works with for a stored reference: a variable name
 * gives the state behind it, everything else (an id, a feature name) passes
 * through unchanged.
 */
export function stateIdFor(ref: string, variables: GlobalVariable[]): string {
  return resolveVariable(ref, variables)?.stateId ?? ref;
}

/**
 * The name to show for a stored reference: a state variable's own name for
 * either its name or its state id, everything else unchanged. The inverse of
 * `stateIdFor` for display, so the user sees what they bound.
 */
export function variableNameFor(
  ref: string,
  variables: GlobalVariable[],
): string {
  const value = String(ref ?? "").trim();
  const variable = variables.find(
    (v) => v.name === value || v.stateId === value,
  );
  return variable ? variable.name : ref;
}

/** Scalar text as the type it claims to be; never throws. */
export function convertValue(
  raw: string,
  type: string,
): { value?: unknown; error?: string } {
  const text = String(raw ?? "").trim();
  if (type === "number") {
    if (!text) return { error: "Enter a number." };
    const value = Number(text);
    return Number.isFinite(value) ? { value } : { error: "Enter a number." };
  }
  if (type === "boolean") {
    const s = text.toLowerCase();
    if (["true", "1", "on", "yes"].includes(s)) return { value: true };
    if (["false", "0", "off", "no"].includes(s)) return { value: false };
    return { error: "Enter true or false." };
  }
  return { value: String(raw ?? "") };
}
