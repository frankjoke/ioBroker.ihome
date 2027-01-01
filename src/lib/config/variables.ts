import { newLocalTaken } from "#lib/config/virtual-ops.ts";
import { nameText } from "#lib/config/format.ts";
import { variableNameOf } from "#adapter/state-names.ts";
import type { StateSpec } from "#logic/state-common.ts";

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

/**
 * A variable's name is its reference: dots are state paths and spaces are
 * noise, so both become `_` — the name can never be mistaken for a state id.
 * A leading digit gets a `v_` prefix, so the name is always a valid identifier.
 */
export function restrictName(raw: string): string {
  const cleaned = String(raw ?? "").replace(/[^A-Za-z0-9_]+/g, "_");
  if (!cleaned) return "";
  return /^[0-9]/.test(cleaned) ? `v_${cleaned}` : cleaned;
}

/** A name that can be saved: one word of letters, digits and underscores. */
export function validName(name: string): boolean {
  const text = String(name ?? "");
  return /^[A-Za-z0-9_]+$/.test(text) && /[A-Za-z0-9]/.test(text);
}

/**
 * Names an expression already uses: the scope helpers (`sum`, `get`, …), the
 * JS keywords, and the tile's own `active`. A variable of that name would
 * shadow or crash the expression, so the form refuses it.
 */
export function reservedName(name: string): boolean {
  const key = String(name ?? "")
    .trim()
    .toLowerCase();
  return key === "active" || newLocalTaken().has(key);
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

/** Object-backed names first; legacy variableList entries remain only until
 *  their state is migrated, and duplicate names/state ids are skipped. */
export function mergeVariableView(
  objects: Map<string, any>,
  legacy: GlobalVariable[],
): GlobalVariable[] {
  const fromObjects = variablesFromObjects(objects);
  const stateIds = new Set(fromObjects.map((entry) => entry.stateId));
  const names = new Set(fromObjects.map((entry) => entry.name.toLowerCase()));
  const out = [...fromObjects];
  for (const entry of legacy ?? []) {
    if (!entry?.stateId || !entry.name || !validName(entry.name)) continue;
    if (stateIds.has(entry.stateId)) continue;
    const key = entry.name.toLowerCase();
    if (names.has(key)) continue;
    stateIds.add(entry.stateId);
    names.add(key);
    out.push(entry);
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

/**
 * The relative id a new state gets. iHome instances are pinned to their
 * `Variables` folder: everything else under `ihome.*` (the config documents,
 * …) belongs to the adapter and must never be overwritten from this form.
 */
export function relativeIdFor(namespace: string, typed: string): string {
  const rel = String(typed ?? "")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  if (!isIhomeNamespace(namespace)) return rel;
  if (rel.startsWith("Variables.")) return rel;
  return rel ? `Variables.${rel}` : "";
}

/** The adapter instances that can host a new state, with the two obvious ones. */
export function namespaceOptions(
  objects: Map<string, unknown>,
  current: string,
): string[] {
  const set = new Set<string>();
  if (current) set.add(current);
  set.add("0_userdata.0");
  for (const id of objects.keys()) {
    const m = /^system\.adapter\.([^.]+)\.(\d+)$/.exec(id);
    if (m) set.add(`${m[1]}.${m[2]}`);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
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

/** The value a newly created state starts with. */
export function initialValue(type: string): unknown {
  if (type === "number" || type === "multistate") return 0;
  if (type === "boolean") return false;
  if (type === "json") return "{}";
  if (type === "object") return {};
  if (type === "array") return [];
  if (type === "mixed") return null;
  return "";
}

/** The state object a global state variable wants. */
export function variableStateSpec(
  v: GlobalVariable,
  creating = true,
): StateSpec | undefined {
  if (!v.stateId) return undefined;
  const known = [
    "string",
    "number",
    "boolean",
    "multistate",
    "json",
    "mixed",
    "object",
    "array",
  ];
  const type = known.includes(v.type) ? v.type : "string";
  // `json` is the editor's shorthand for a JSON string state with role `json`;
  // `multistate` is a number with labels in `common.states`, not a state type.
  const commonType =
    type === "json" ? "string" : type === "multistate" ? "number" : type;
  const initial = initialValue(type);
  const common: Record<string, unknown> = { type: commonType };
  if (creating) {
    common.name = v.name || v.stateId;
    common.role =
      String(v.role ?? "").trim() ||
      (type === "json" ? "json" : type === "multistate" ? "state" : "value");
    common.read = true;
    common.write = true;
    common.unit = String(v.unit ?? "");
    common.def = initial;
  } else {
    if (String(v.role ?? "").trim()) common.role = String(v.role).trim();
    common.unit = String(v.unit ?? "");
  }
  if (type === "multistate" && v.states) {
    const states = Object.fromEntries(
      Object.entries(v.states)
        .map(([value, label]) => [String(value).trim(), String(label)])
        .filter(([value, label]) => value !== "" && label !== ""),
    );
    if (Object.keys(states).length) common.states = states;
  }
  if (type === "number") {
    if (typeof v.min === "number" && Number.isFinite(v.min)) common.min = v.min;
    if (typeof v.max === "number" && Number.isFinite(v.max)) common.max = v.max;
    if (typeof v.step === "number" && Number.isFinite(v.step)) {
      common.step = v.step;
    }
  }
  return creating
    ? { id: v.stateId, common, initial }
    : { id: v.stateId, common };
}

/** Normalise arbitrary persisted data into a VariableLibrary; never throws.
 *  Legacy constant entries are dropped — Options stepped in for those. */
export function migrateVariables(raw: unknown): VariableLibrary {
  let val: any = raw;
  if (val && typeof val === "object" && "val" in val) val = (val as any).val;
  if (typeof val === "string") {
    try {
      val = JSON.parse(val);
    } catch {
      val = null;
    }
  }
  const variables: GlobalVariable[] = Array.isArray(val?.variables)
    ? val.variables
        .filter(
          (v: any) =>
            v &&
            typeof v.id === "string" &&
            v.kind !== "constant" &&
            typeof v.stateId === "string",
        )
        .map((v: any): GlobalVariable => {
          const enums = Array.isArray(v.enums)
            ? v.enums.filter((e: any) => typeof e === "string" && e)
            : undefined;
          return {
            id: v.id,
            // Names are the reference: an older list gets its dots/spaces
            // cleaned up here, once, on load — and trimmed, which the live
            // form must not do (a trailing space would eat the next word).
            name: restrictName(String(v.name ?? v.id)).replace(/^_+|_+$/g, ""),
            type: String(v.type ?? "mixed"),
            stateId: v.stateId,
            unit: v.unit ? String(v.unit) : undefined,
            notes: v.notes ? String(v.notes) : undefined,
            role: v.role ? String(v.role) : undefined,
            states:
              v.states &&
              typeof v.states === "object" &&
              !Array.isArray(v.states)
                ? Object.fromEntries(
                    Object.entries(v.states)
                      .filter(
                        ([key, label]) =>
                          key.trim() !== "" && typeof label === "string",
                      )
                      .map(([key, label]) => [key, label as string]),
                  )
                : undefined,
            enums: enums?.length ? enums : undefined,
            min: Number.isFinite(v.min) ? Number(v.min) : undefined,
            max: Number.isFinite(v.max) ? Number(v.max) : undefined,
            step: Number.isFinite(v.step) ? Number(v.step) : undefined,
          };
        })
    : [];
  return {
    version: val?.version ?? 0,
    updatedAt: val?.updatedAt ?? Date.now(),
    variables,
  };
}
