import { renameCodeRefs } from "./logic/expr-code";
import type { LogicDocument } from "./logic/types";
import { variableNameOf, withVariableName } from "./state-names";

export interface LegacyVariable {
  id: string;
  name: string;
  stateId?: string;
  type?: string;
  unit?: string;
  role?: string;
}

export interface VariableMigrationRequest {
  names?: string[];
  all?: boolean;
  dryRun?: boolean;
}

export type VariableMigrationStatus =
  | "planned"
  | "applied"
  | "conflict"
  | "missing"
  | "skipped";

export interface VariableMigrationEntry {
  name: string;
  stateId: string;
  status: VariableMigrationStatus;
  reason?: string;
  rewritten: string[];
}

export interface VariableMigrationReport {
  entries: VariableMigrationEntry[];
  documentsChanged: string[];
}

export interface VariableMigrationPlan {
  report: VariableMigrationReport;
  objectNames: Array<{ stateId: string; variableName: string }>;
  documents: Record<string, unknown>;
  abort?: string;
}

export interface VariableMigrationHost {
  listObjects(): Promise<Record<string, Record<string, unknown> | undefined>>;
  readDocument(name: string): Promise<unknown>;
  writeDocument(name: string, document: unknown): Promise<void>;
  snapshot(name: string, text: string): Promise<string>;
  getObject(id: string): Promise<Record<string, unknown> | null | undefined>;
  setObject(id: string, object: Record<string, unknown>): Promise<unknown>;
}

export const MIGRATION_DOCUMENTS = [
  "logicList",
  "pageList",
  "overrideList",
  "historyList",
  "sparkList",
  "functionList",
] as const;

function record(value: unknown): value is Record<string, any> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function validVariableName(name: string): boolean {
  return /^[A-Za-z0-9_]+$/.test(name);
}

function mentions(text: string, name: string): boolean {
  return text.includes(`"${name}"`) || text.includes(`“${name}”`);
}

function rewriteCodeString(
  code: string,
  path: string,
  nameToId: Map<string, string>,
  rewritten: string[],
): string {
  let out = code;
  for (const [name, id] of nameToId) {
    const next = renameCodeRefs(out, name, id);
    if (next !== out) {
      rewritten.push(`${path} "${name}" -> "${id}"`);
      out = next;
    }
  }
  return out;
}

function rewriteLogText(
  text: string,
  path: string,
  nameToId: Map<string, string>,
  rewritten: string[],
): string {
  return text.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (match, name: string) => {
    const id = nameToId.get(name);
    if (!id) return match;
    rewritten.push(`${path} "{{${name}}}" -> "{{${id}}}"`);
    return `{{${id}}}`;
  });
}

export function rewriteLogicRefs(
  doc: LogicDocument,
  nameToId: Map<string, string>,
): { doc: LogicDocument; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];

  const walkCode = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walkCode(item, `${path}[${index}]`));
      return;
    }
    if (!record(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "code" && typeof item === "string") {
        value[key] = rewriteCodeString(
          item,
          `${path}.code`,
          nameToId,
          rewritten,
        );
      } else if (
        key === "log" &&
        record(item) &&
        typeof item.text === "string"
      ) {
        item.text = rewriteLogText(
          item.text,
          `${path}.log`,
          nameToId,
          rewritten,
        );
      } else {
        walkCode(item, `${path}.${key}`);
      }
    }
  };

  for (const logic of out.logics ?? []) {
    const l = logic as any;
    const base = `logic "${l.id}"`;
    for (const [inputName, input] of Object.entries<any>(l.inputs ?? {})) {
      const from = input?.from;
      if (from?.type !== "state") continue;
      if (typeof from.ref === "string" && nameToId.has(from.ref)) {
        const id = nameToId.get(from.ref)!;
        rewritten.push(
          `${base} input "${inputName}" "${from.ref}" -> "${id}"`,
        );
        from.ref = id;
      }
      if (Array.isArray(from.refs)) {
        from.refs = from.refs.map((ref: unknown) => {
          if (typeof ref !== "string" || !nameToId.has(ref)) return ref;
          const id = nameToId.get(ref)!;
          rewritten.push(`${base} input "${inputName}" refs "${ref}" -> "${id}"`);
          return id;
        });
      }
    }
    if (
      l.output?.scope === "state" &&
      typeof l.output.ref === "string" &&
      nameToId.has(l.output.ref)
    ) {
      const from = l.output.ref;
      const id = nameToId.get(from)!;
      rewritten.push(`${base} output "${from}" -> "${id}"`);
      l.output.ref = id;
    }
    if (l.kind === "machine") {
      for (const state of Object.values<any>(l.states ?? {})) {
        for (const row of state?.on ?? []) {
          if (typeof row.on !== "string" || !row.on.startsWith("$var.")) continue;
          const name = row.on.slice("$var.".length);
          const id = nameToId.get(name);
          if (!id) continue;
          rewritten.push(`${base} row "${row.on}" -> "$var.${id}"`);
          row.on = `$var.${id}`;
        }
      }
    }
    walkCode(l, base);
  }
  return { doc: out, rewritten, unsupported };
}

export function rewritePageRefs(
  pageDoc: unknown,
  nameToId: Map<string, string>,
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(pageDoc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  if (!record(out)) return { doc: out, rewritten, unsupported };

  const rewriteRef = (value: any, path: string): boolean => {
    if (typeof value === "string") {
      const id = nameToId.get(value);
      if (!id) return false;
      rewritten.push(`${path} "${value}" -> "${id}"`);
      return true;
    }
    if (!record(value)) return false;
    let changed = false;
    if (typeof value.stateId === "string" && nameToId.has(value.stateId)) {
      const from = value.stateId;
      const id = nameToId.get(from)!;
      rewritten.push(`${path}.stateId "${from}" -> "${id}"`);
      value.stateId = id;
      changed = true;
    }
    return changed;
  };

  for (const page of out.pages ?? []) {
    for (const group of page?.groups ?? []) {
      for (const placement of group?.tiles ?? []) {
        const tile = placement?.tile;
        if (!record(tile)) continue;
        const base = `page "${page.id}" tile "${placement.id}"`;
        if (record(tile.active) && rewriteRef(tile.active.source, `${base}.active.source`)) {
          // rewritten already recorded
        }
        for (const [index, slot] of (tile.slots ?? []).entries()) {
          if (!record(slot)) continue;
          const slotBase = `${base} slot ${index}`;
          rewriteRef(slot.source, `${slotBase}.source`);
          rewriteRef(slot.from, `${slotBase}.from`);
          if (typeof slot.options?.of === "string") {
            const id = nameToId.get(slot.options.of);
            if (id) {
              rewritten.push(
                `${slotBase}.options.of "${slot.options.of}" -> "${id}"`,
              );
              slot.options.of = id;
            }
          }
          for (const [ruleIndex, rule] of (slot.rules ?? []).entries()) {
            if (!record(rule) || typeof rule.when !== "string") continue;
            rule.when = rewriteCodeString(
              rule.when,
              `${slotBase} rule ${ruleIndex}.when`,
              nameToId,
              rewritten,
            );
          }
        }
      }
    }
  }
  return { doc: out, rewritten, unsupported };
}

function rewriteOverrideRefs(
  doc: unknown,
  nameToId: Map<string, string>,
): { doc: unknown; rewritten: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  if (!record(out) || !Array.isArray(out.overrides)) {
    return { doc: out, rewritten };
  }
  for (const override of out.overrides) {
    if (!record(override)) continue;
    if (typeof override.stateId === "string" && nameToId.has(override.stateId)) {
      const from = override.stateId;
      const id = nameToId.get(from)!;
      rewritten.push(`override "${override.id}" stateId "${from}" -> "${id}"`);
      override.stateId = id;
    }
    if (Array.isArray(override.inputs)) {
      override.inputs = override.inputs.map((ref: unknown) => {
        if (typeof ref !== "string" || !nameToId.has(ref)) return ref;
        const id = nameToId.get(ref)!;
        rewritten.push(`override "${override.id}" input "${ref}" -> "${id}"`);
        return id;
      });
    }
    if (record(override.expr) && typeof override.expr.code === "string") {
      override.expr.code = rewriteCodeString(
        override.expr.code,
        `override "${override.id}" expr`,
        nameToId,
        rewritten,
      );
    }
  }
  return { doc: out, rewritten };
}

function rewriteReferenceArrayDoc(
  doc: unknown,
  keys: string[],
  label: string,
  nameToId: Map<string, string>,
): { doc: unknown; rewritten: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  if (!record(out) || !Array.isArray(out.entries)) {
    return { doc: out, rewritten };
  }
  for (const entry of out.entries) {
    if (!record(entry)) continue;
    for (const key of keys) {
      if (typeof entry[key] === "string" && nameToId.has(entry[key])) {
        const from = entry[key];
        const id = nameToId.get(from)!;
        rewritten.push(`${label} "${from}" -> "${id}"`);
        entry[key] = id;
      }
    }
  }
  return { doc: out, rewritten };
}

function rewriteFunctionRefs(
  doc: unknown,
  nameToId: Map<string, string>,
): { doc: unknown; rewritten: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (!record(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "code" && typeof item === "string") {
        value[key] = rewriteCodeString(
          item,
          `${path}.code`,
          nameToId,
          rewritten,
        );
      } else walk(item, `${path}.${key}`);
    }
  };
  walk(out, "functionList");
  return { doc: out, rewritten };
}

function rewriteDocument(
  name: string,
  doc: unknown,
  nameToId: Map<string, string>,
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  switch (name) {
    case "logicList":
      if (record(doc) && Array.isArray(doc.logics)) {
        return rewriteLogicRefs(doc as LogicDocument, nameToId);
      }
      break;
    case "pageList":
      return rewritePageRefs(doc, nameToId);
    case "overrideList": {
      const result = rewriteOverrideRefs(doc, nameToId);
      return { ...result, unsupported: [] };
    }
    case "historyList": {
      const result = rewriteReferenceArrayDoc(doc, ["id"], "history", nameToId);
      return { ...result, unsupported: [] };
    }
    case "sparkList": {
      const result = rewriteReferenceArrayDoc(
        doc,
        ["stateId", "source"],
        "sparkline",
        nameToId,
      );
      return { ...result, unsupported: [] };
    }
    case "functionList": {
      const result = rewriteFunctionRefs(doc, nameToId);
      return { ...result, unsupported: [] };
    }
    default:
      break;
  }
  return { doc, rewritten: [], unsupported: [] };
}

export function planVariableMigration(input: {
  variables: LegacyVariable[];
  objects: Record<string, any>;
  documents: Record<string, unknown>;
  names?: string[];
}): VariableMigrationPlan {
  const allVariables = Array.isArray(input.variables) ? input.variables : [];
  const requestedNames = Array.isArray(input.names) ? input.names : [];
  const selected = requestedNames.length
    ? allVariables.filter((variable) => requestedNames.includes(variable.name))
    : allVariables;
  const entries: VariableMigrationEntry[] = [];
  for (const name of requestedNames) {
    if (!allVariables.some((variable) => variable.name === name)) {
      entries.push({
        name,
        stateId: "",
        status: "skipped",
        reason: "unknown variable name",
        rewritten: [],
      });
    }
  }

  const nameCounts = new Map<string, number>();
  const stateCounts = new Map<string, number>();
  for (const variable of allVariables) {
    const key = String(variable.name ?? "").toLowerCase();
    if (key) nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    if (variable.stateId) {
      stateCounts.set(
        variable.stateId,
        (stateCounts.get(variable.stateId) ?? 0) + 1,
      );
    }
  }
  const existingNames = new Map<string, string>();
  for (const [id, object] of Object.entries(input.objects)) {
    const name = variableNameOf(object);
    if (name) existingNames.set(id, name);
  }

  const objectNames: Array<{ stateId: string; variableName: string }> = [];
  const nameToId = new Map<string, string>();
  for (const variable of selected) {
    const name = String(variable.name ?? "").trim();
    const stateId = String(variable.stateId ?? "").trim();
    const base = { name, stateId, rewritten: [] as string[] };
    if (!name || !stateId) {
      entries.push({
        ...base,
        status: "skipped",
        reason: "variable needs a name and stateId",
      });
      continue;
    }
    if (!validVariableName(name)) {
      entries.push({
        ...base,
        status: "skipped",
        reason: "invalid variable name",
      });
      continue;
    }
    const target = input.objects[stateId];
    if (!record(target) || (target.type !== undefined && target.type !== "state")) {
      entries.push({ ...base, status: "missing", reason: "target state is missing" });
      continue;
    }
    const targetName = variableNameOf(target);
    if (targetName && targetName !== name) {
      entries.push({
        ...base,
        status: "conflict",
        reason: `target already has variableName "${targetName}"`,
      });
      continue;
    }
    if ((nameCounts.get(name.toLowerCase()) ?? 0) > 1) {
      entries.push({
        ...base,
        status: "conflict",
        reason: "duplicate variable name",
      });
      continue;
    }
    if ((stateCounts.get(stateId) ?? 0) > 1) {
      entries.push({
        ...base,
        status: "conflict",
        reason: "duplicate stateId",
      });
      continue;
    }
    const other = [...existingNames.entries()].find(
      ([id, existing]) =>
        id !== stateId && existing.toLowerCase() === name.toLowerCase(),
    );
    if (other) {
      entries.push({
        ...base,
        status: "conflict",
        reason: `name already used by ${other[0]}`,
      });
      continue;
    }
    if (
      [...nameToId.entries()].some(
        ([usedName, usedId]) =>
          usedName.toLowerCase() === name.toLowerCase() && usedId !== stateId,
      )
    ) {
      entries.push({
        ...base,
        status: "conflict",
        reason: "duplicate selected variable name",
      });
      continue;
    }
    nameToId.set(name, stateId);
    objectNames.push({ stateId, variableName: name });
    entries.push({ ...base, status: "planned" });
  }

  const documents = structuredClone(input.documents ?? {});
  const documentsChanged: string[] = [];
  const rewritten: string[] = [];
  if (nameToId.size > 0) {
    for (const name of Object.keys(input.documents ?? {})) {
      const result = rewriteDocument(name, input.documents[name], nameToId);
      if (JSON.stringify(result.doc) !== JSON.stringify(input.documents[name])) {
        documents[name] = result.doc;
        documentsChanged.push(name);
        rewritten.push(...result.rewritten);
      }
    }
  }
  for (const entry of entries) {
    if (entry.status !== "planned") continue;
    entry.rewritten = rewritten.filter((text) => mentions(text, entry.name));
  }
  return {
    report: { entries, documentsChanged },
    objectNames,
    documents,
  };
}

export async function executeVariableMigration(
  host: VariableMigrationHost,
  request: VariableMigrationRequest = {},
): Promise<{
  ok: boolean;
  report?: VariableMigrationReport;
  backups?: string[];
  error?: string;
}> {
  try {
    const variableDoc = await host.readDocument("variableList");
    if (!record(variableDoc) || !Array.isArray(variableDoc.variables)) {
      return { ok: false, error: "variableList is missing or unreadable" };
    }
    const documents: Record<string, unknown> = {};
    for (const name of MIGRATION_DOCUMENTS) {
      const doc = await host.readDocument(name);
      if (doc !== undefined && doc !== null) documents[name] = doc;
    }
    const objects = await host.listObjects();
    const plan = planVariableMigration({
      variables: variableDoc.variables as LegacyVariable[],
      objects,
      documents,
      names: request.all ? undefined : request.names,
    });
    if (plan.abort) return { ok: false, error: plan.abort };
    if (request.dryRun) return { ok: true, report: plan.report };

    for (const entry of plan.objectNames) {
      const object = await host.getObject(entry.stateId);
      if (!record(object)) {
        return {
          ok: false,
          error: `state ${entry.stateId} is missing`,
        };
      }
      const common = record(object.common) ? object.common : {};
      const custom = withVariableName(
        record(common.custom) ? common.custom : {},
        entry.variableName,
      );
      const next = {
        ...(object.type !== undefined ? { type: object.type } : {}),
        ...(record(object.native) ? { native: object.native } : {}),
        common: { ...common, custom },
      };
      await host.setObject(entry.stateId, next);
    }

    const backups: string[] = [];
    for (const name of plan.report.documentsChanged) {
      const current = inputText(documents[name]);
      backups.push(await host.snapshot(name, current));
      await host.writeDocument(name, plan.documents[name]);
    }
    for (const entry of plan.report.entries) {
      if (entry.status === "planned") entry.status = "applied";
    }
    return { ok: true, report: plan.report, backups };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function inputText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
