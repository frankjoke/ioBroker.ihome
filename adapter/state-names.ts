// Browser-safe metadata helpers for per-state iHome names and iot smartName.
// Kept free of Svelte/#lib imports because tsconfig.adapter.json compiles only
// adapter/ with rootDir adapter, while the SPA imports these helpers via #adapter.

export const IOT_CUSTOM_KEY = "iot.0";

export type SmartName = string | false | Record<string, unknown>;

/** Names an iHome variable may not use: expression helpers, JS keywords and
 *  the tile's own `active` field. Kept lowercase for case-insensitive checks. */
const RESERVED_VARIABLE_NAMES = new Set(
  [
    "values",
    "count",
    "sum",
    "avg",
    "min",
    "max",
    "any",
    "all",
    "get",
    "device",
    "isOnline",
    "active",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "export",
    "extends",
    "false",
    "finally",
    "for",
    "function",
    "if",
    "import",
    "in",
    "instanceof",
    "new",
    "null",
    "return",
    "super",
    "switch",
    "this",
    "throw",
    "true",
    "try",
    "typeof",
    "var",
    "void",
    "while",
    "with",
    "yield",
    "let",
    "static",
    "await",
    "implements",
    "interface",
    "package",
    "private",
    "protected",
    "public",
    "eval",
    "arguments",
  ].map((name) => name.toLowerCase()),
);

/** One word of letters, digits and underscores with at least one alphanumeric. */
export function validVariableName(name: unknown): boolean {
  return (
    typeof name === "string" &&
    /^[A-Za-z0-9_]+$/.test(name) &&
    /[A-Za-z0-9]/.test(name)
  );
}

export function reservedVariableName(name: unknown): boolean {
  const key = String(name ?? "")
    .trim()
    .toLowerCase();
  return RESERVED_VARIABLE_NAMES.has(key);
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function cloneRecord(value: unknown): Record<string, unknown> {
  return record(value) ? { ...value } : {};
}

/** The iHome variable name attached to a state object, or empty. */
export function variableNameOf(object: unknown): string {
  if (!record(object) || !record(object.common)) return "";
  const custom = record(object.common.custom) ? object.common.custom : {};
  const ihome = record(custom.ihome) ? custom.ihome : {};
  return typeof ihome.variableName === "string"
    ? ihome.variableName.trim()
    : "";
}

/** Set/clear custom.ihome.variableName while preserving overrides and keys. */
export function withVariableName(
  custom: unknown,
  name: string | undefined,
): Record<string, unknown> {
  const next = cloneRecord(custom);
  const ihome = cloneRecord(next.ihome);
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed) ihome.variableName = trimmed;
  else delete ihome.variableName;
  const hasOverrides =
    Array.isArray(ihome.overrides) && ihome.overrides.length > 0;
  const hasName =
    typeof ihome.variableName === "string" && ihome.variableName.length > 0;
  const hasOther = Object.keys(ihome).some(
    (key) =>
      key !== "version" &&
      key !== "updatedAt" &&
      key !== "overrides" &&
      key !== "variableName",
  );
  if (hasOverrides || hasName || hasOther) {
    if (!("version" in ihome)) ihome.version = 1;
    next.ihome = ihome;
  } else {
    delete next.ihome;
  }
  return next;
}

function iotEntry(
  custom: unknown,
  iotKey: string,
): Record<string, unknown> | undefined {
  if (!record(custom)) return undefined;
  const entry = custom[iotKey];
  return record(entry) ? entry : undefined;
}

/** The raw iot smartName value on a state object, if any. */
export function smartNameOf(
  object: unknown,
  iotKey = IOT_CUSTOM_KEY,
): SmartName | undefined {
  if (!record(object) || !record(object.common)) return undefined;
  const custom = record(object.common.custom) ? object.common.custom : undefined;
  const iot = iotEntry(custom, iotKey);
  if (!iot || !("smartName" in iot)) return undefined;
  const value = iot.smartName;
  if (value === false || typeof value === "string") return value;
  return record(value) ? value : undefined;
}

export function smartNameLanguageName(
  smartName: SmartName | undefined,
  language: string,
): string {
  if (typeof smartName === "string") return smartName;
  if (!record(smartName)) return "";
  const value = smartName[language];
  return typeof value === "string" ? value : "";
}

export function smartNameDisabled(smartName: SmartName | undefined): boolean {
  return smartName === false;
}

/** Whether a parsed smartName holds real names/metadata (not disabled or empty). */
export function hasSmartName(smartName: SmartName | undefined): boolean {
  if (smartName === undefined || smartName === false) return false;
  if (typeof smartName === "string") return smartName.trim() !== "";
  return Object.keys(smartName).length > 0;
}

/** Edit/clear one language key in custom[iotKey].smartName, preserving extras. */
export function withSmartNameLanguage(
  custom: unknown,
  iotKey: string,
  language: string,
  name: string,
): Record<string, unknown> {
  const next = cloneRecord(custom);
  const iot = cloneRecord(next[iotKey]);
  const current = iot.smartName;
  const map = record(current)
    ? { ...current }
    : typeof current === "string" && current.trim()
      ? { [language]: current }
      : {};
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed) map[language] = trimmed;
  else delete map[language];
  if (Object.keys(map).length > 0) iot.smartName = map;
  else delete iot.smartName;
  if (Object.keys(iot).length > 0) next[iotKey] = iot;
  else delete next[iotKey];
  return next;
}

/** Set/clear the iot smartName disabled marker, preserving other iot keys. */
export function withSmartNameDisabled(
  custom: unknown,
  iotKey: string,
  disabled: boolean,
): Record<string, unknown> {
  const next = cloneRecord(custom);
  const iot = cloneRecord(next[iotKey]);
  if (disabled) iot.smartName = false;
  else if (iot.smartName === false) iot.smartName = {};
  if (Object.keys(iot).length > 0) next[iotKey] = iot;
  return next;
}

/** Set the whole raw smartName value, preserving other custom and iot keys. */
export function withSmartNameValue(
  custom: unknown,
  iotKey: string,
  smartName: SmartName,
): Record<string, unknown> {
  const next = cloneRecord(custom);
  const iot = cloneRecord(next[iotKey]);
  iot.smartName = structuredClone(smartName);
  next[iotKey] = iot;
  return next;
}

/** Remove the whole smartName value, preserving other custom and iot keys. */
export function withSmartNameRemoved(
  custom: unknown,
  iotKey: string,
): Record<string, unknown> {
  const next = cloneRecord(custom);
  const iot = cloneRecord(next[iotKey]);
  delete iot.smartName;
  if (Object.keys(iot).length > 0) next[iotKey] = iot;
  else delete next[iotKey];
  return next;
}
