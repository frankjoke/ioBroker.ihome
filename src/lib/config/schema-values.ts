// Value-side helpers for the schema settings editor: legacy JSON parsing,
// per-field validation, row defaults and conditional visibility. The adapter
// remains authoritative; these keep the editor honest before a save.

import type {
  SettingsArrayItem,
  SettingsField,
  SettingsObjectSchema,
} from "#adapter/settings-schema.ts";

export interface ArrayRowAction {
  icon: string;
  label: string;
  title?: string;
  disabled?: boolean;
  onclick: () => void;
}

export interface ArrayHooks {
  /** Host owns persistence; rows save/delete through these hooks. */
  managed?: boolean;
  createRow?: () => Record<string, unknown> | null;
  /** Adjust a row after one field changed (e.g. keep a default linked to another field). */
  changedRow?: (
    row: Record<string, unknown>,
    name: string,
    previous: Record<string, unknown>,
  ) => Record<string, unknown>;
  saveRow?: (row: Record<string, unknown>) => Promise<void>;
  removeRow?: (row: Record<string, unknown>) => Promise<void> | void;
  rowActions?: (row: Record<string, unknown>) => ArrayRowAction[];
  /** Replaces the generic field-value row summary (e.g. resolve labels). */
  rowSummary?: (row: Record<string, unknown>) => string;
  rowNote?: (row: Record<string, unknown>) => string;
  validateItem?: (row: Record<string, unknown>) => string | null;
}

function parseLegacy(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isSet(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export function structuredValue(
  field: SettingsField,
  value: unknown,
): { value: unknown } | { problem: string } {
  if (field.type !== "array" && field.type !== "object") {
    return { value };
  }
  if (value === undefined || value === null) {
    return { value: field.type === "array" ? [] : {} };
  }
  const parsed = parseLegacy(value);
  if (field.type === "array") {
    return Array.isArray(parsed)
      ? { value: parsed }
      : { problem: `${field.label} must be an array or valid JSON.` };
  }
  return isRecord(parsed)
    ? { value: parsed }
    : { problem: `${field.label} must be an object or valid JSON.` };
}

function itemProblem(
  item: SettingsArrayItem,
  value: unknown,
  label: string,
): string | null {
  if (item === "string") {
    return typeof value === "string" ? null : `${label} must be a string.`;
  }
  if (item === "number") {
    return typeof value === "number" && Number.isFinite(value)
      ? null
      : `${label} must be a number.`;
  }
  if (item === "boolean") {
    return typeof value === "boolean"
      ? null
      : `${label} must be true or false.`;
  }
  if (!isRecord(value)) return `${label} must be an object.`;
  return objectProblem(item, value);
}

export function valueProblem(
  field: SettingsField,
  value: unknown,
): string | null {
  if (!isSet(value)) {
    return field.required ? `${field.label} is required.` : null;
  }
  switch (field.type) {
    case "string":
    case "state":
    case "icon":
    case "color":
      return typeof value === "string" ? null : `${field.label} must be text.`;
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : `${field.label} must be a number.`;
    case "boolean":
      return typeof value === "boolean"
        ? null
        : `${field.label} must be true or false.`;
    case "select":
      if (field.optionsFrom) {
        return typeof value === "string"
          ? null
          : `${field.label} must be text.`;
      }
      return typeof value === "string" && field.options?.includes(value)
        ? null
        : `${field.label} must be one of ${field.options?.join(", ")}.`;
    case "json":
      if (typeof value !== "string") return `${field.label} must be JSON text.`;
      try {
        JSON.parse(value);
        return null;
      } catch {
        return `${field.label} must be valid JSON.`;
      }
    case "object": {
      const parsed = structuredValue(field, value);
      if ("problem" in parsed) return parsed.problem;
      if (!isRecord(parsed.value)) return `${field.label} must be an object.`;
      return objectProblem(
        { fields: field.fields ?? [], exactlyOne: field.exactlyOne },
        parsed.value,
      );
    }
    case "array": {
      const parsed = structuredValue(field, value);
      if ("problem" in parsed) return parsed.problem;
      const rows = parsed.value as unknown[];
      for (const row of rows) {
        const problem = itemProblem(field.item!, row, `${field.label} entry`);
        if (problem) return problem;
      }
      return null;
    }
  }
}

export function objectProblem(
  schema: SettingsObjectSchema,
  value: Record<string, unknown>,
): string | null {
  for (const field of visibleFields(schema.fields, value)) {
    const problem = valueProblem(field, value[field.name]);
    if (problem) return problem;
  }
  if (schema.exactlyOne) {
    const set = schema.exactlyOne.filter((name) => isSet(value[name]));
    if (set.length !== 1) {
      return `Set exactly one of ${schema.exactlyOne.join(", ")}.`;
    }
  }
  return null;
}

/**
 * The next unused combination of select options for an array row's slot
 * fields (in field order, last field varying fastest), or null when every
 * combination is already used.
 */
export function nextFreeSlot(
  item: SettingsArrayItem,
  rows: unknown,
  fields: string[],
): Record<string, string> | null {
  if (typeof item !== "object" || fields.length === 0) return null;
  const options: string[][] = [];
  for (const name of fields) {
    const field = item.fields.find((entry) => entry.name === name);
    if (field?.type !== "select" || !field.options?.length) return null;
    options.push(field.options);
  }
  const used = new Set<string>();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (isRecord(row)) {
        used.add(fields.map((name) => String(row[name] ?? "")).join("\u0000"));
      }
    }
  }
  const picked: string[] = [];
  const search = (index: number): string[] | null => {
    if (index === fields.length) {
      return used.has(picked.join("\u0000")) ? null : [...picked];
    }
    for (const option of options[index]) {
      picked.push(option);
      const found = search(index + 1);
      if (found) return found;
      picked.pop();
    }
    return null;
  };
  const found = search(0);
  if (!found) return null;
  return Object.fromEntries(fields.map((name, index) => [name, found[index]]));
}

export function itemDefaults(item: SettingsArrayItem): unknown {
  if (item === "string") return "";
  if (item === "number") return 0;
  if (item === "boolean") return false;
  const row: Record<string, unknown> = {};
  for (const field of item.fields) {
    if (field.default !== undefined) row[field.name] = field.default;
  }
  return row;
}

export function visibleFields(
  fields: SettingsField[],
  values: Record<string, unknown>,
): SettingsField[] {
  return fields.filter(
    (field) =>
      !field.visibleWhen ||
      values[field.visibleWhen.field] === field.visibleWhen.equals,
  );
}

export interface SelectChoice {
  value: string;
  label: string;
}

/**
 * Select choices for a field: static options or values built from sibling
 * array rows (e.g. energyflow cells → "row-col" with the cell label). A
 * stored value that is not among the choices stays selectable.
 */
export function selectChoices(
  field: SettingsField,
  context: Record<string, unknown>,
  current: unknown,
): SelectChoice[] {
  const currentText = typeof current === "string" ? current : "";
  const source = field.optionsFrom;
  if (source) {
    const choices: SelectChoice[] = [];
    const rows = context[source.array];
    if (Array.isArray(rows)) {
      for (const entry of rows) {
        if (!isRecord(entry)) continue;
        const parts = source.fields.map((name) =>
          String(entry[name] ?? "").trim(),
        );
        if (parts.some((part) => part === "")) continue;
        const fallback = parts.join(source.separator ?? "-");
        const fieldValue = source.valueField
          ? String(entry[source.valueField] ?? "").trim()
          : "";
        const value = fieldValue || fallback;
        if (choices.some((choice) => choice.value === value)) continue;
        const labelText = source.labelField
          ? String(entry[source.labelField] ?? "").trim()
          : "";
        const base = parts.join(" · ");
        choices.push({
          value,
          label: labelText ? `${labelText} (${base})` : base,
        });
      }
    }
    if (
      currentText &&
      !choices.some((choice) => choice.value === currentText)
    ) {
      choices.unshift({ value: currentText, label: currentText });
    }
    return choices;
  }
  const options = [...(field.options ?? [])];
  if (currentText && !options.includes(currentText)) options.unshift(currentText);
  return options.map((value) => ({ value, label: value }));
}

export function rowSummary(
  fields: SettingsField[],
  row: Record<string, unknown>,
): string {
  const parts: string[] = [];
  for (const field of fields) {
    if (field.type === "object" || field.type === "array") continue;
    if (field.name === "token") continue;
    const value = row[field.name];
    if (!isSet(value) || typeof value === "object") {
      if (field.name === "label") parts.push("-");
    } else {
      parts.push(String(value));
    }
    if (parts.length === 3) break;
  }
  return parts.join(" · ");
}
