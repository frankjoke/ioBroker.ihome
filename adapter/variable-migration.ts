import { renameCodeRefs, scanCodeRefs } from "./logic/expr-code";
import type { LogicDocument } from "./logic/types";
import {
  reservedVariableName,
  validVariableName,
  variableNameOf,
  withVariableName,
} from "./state-names";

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

export interface RefRewriteContext {
  /** Every legacy variable name, selected or not. */
  knownNames?: Set<string>;
}

function unresolvedBare(
  value: string,
  nameToId: Map<string, string>,
  knownNames: Set<string>,
): boolean {
  if (!value || value.includes(".") || value.startsWith("$")) return false;
  return !nameToId.has(value) && !knownNames.has(value);
}

function checkCodeRefs(
  code: string,
  path: string,
  nameToId: Map<string, string>,
  knownNames: Set<string>,
  localNames: Set<string>,
  unsupported: string[],
): void {
  const scan = scanCodeRefs(code);
  if (scan.dynamic) {
    unsupported.push(`${path} has a dynamic get/state/set call`);
  }
  for (const name of scan.names) {
    if (localNames.has(name)) continue;
    if (unresolvedBare(name, nameToId, knownNames)) {
      unsupported.push(`${path} has unresolved ref "${name}"`);
    }
  }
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
  context: RefRewriteContext = {},
): { doc: LogicDocument; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  const knownNames = context.knownNames ?? new Set(nameToId.keys());

  const checkBare = (ref: unknown, label: string): void => {
    if (typeof ref !== "string") return;
    if (unresolvedBare(ref, nameToId, knownNames)) {
      unsupported.push(`${label} has unresolved ref "${ref}"`);
    }
  };

  const walkCode = (
    value: unknown,
    path: string,
    localNames: Set<string>,
  ): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) =>
        walkCode(item, `${path}[${index}]`, localNames),
      );
      return;
    }
    if (!record(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "code" && typeof item === "string") {
        checkCodeRefs(
          item,
          `${path}.code`,
          nameToId,
          knownNames,
          localNames,
          unsupported,
        );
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
        walkCode(item, `${path}.${key}`, localNames);
      }
    }
  };

  const memoryNames = new Set<string>();
  for (const entry of (doc as any).memory ?? []) {
    if (typeof entry?.name === "string") memoryNames.add(entry.name);
  }
  for (const other of doc.logics ?? []) {
    if (other.output?.scope === "memory") {
      memoryNames.add(other.output.name ?? other.id);
    }
  }

  for (const logic of out.logics ?? []) {
    const l = logic as any;
    const base = `logic "${l.id}"`;
    const localNames = new Set<string>([
      ...Object.keys(l.inputs ?? {}),
      ...memoryNames,
    ]);
    for (const [inputName, input] of Object.entries<any>(l.inputs ?? {})) {
      const from = input?.from;
      if (from?.type !== "state") continue;
      if (typeof from.ref === "string" && nameToId.has(from.ref)) {
        const id = nameToId.get(from.ref)!;
        rewritten.push(
          `${base} input "${inputName}" "${from.ref}" -> "${id}"`,
        );
        from.ref = id;
      } else {
        checkBare(from.ref, `${base} input "${inputName}"`);
      }
      if (Array.isArray(from.refs)) {
        from.refs = from.refs.map((ref: unknown) => {
          if (typeof ref !== "string" || !nameToId.has(ref)) {
            checkBare(ref, `${base} input "${inputName}" refs`);
            return ref;
          }
          const id = nameToId.get(ref)!;
          rewritten.push(`${base} input "${inputName}" refs "${ref}" -> "${id}"`);
          return id;
        });
      }
    }
    if (l.output?.scope === "state") {
      if (
        typeof l.output.ref === "string" &&
        nameToId.has(l.output.ref)
      ) {
        const from = l.output.ref;
        const id = nameToId.get(from)!;
        rewritten.push(`${base} output "${from}" -> "${id}"`);
        l.output.ref = id;
      } else {
        checkBare(l.output.ref, `${base} output`);
      }
    }
    if (l.kind === "machine") {
      for (const state of Object.values<any>(l.states ?? {})) {
        for (const row of state?.on ?? []) {
          if (typeof row.on !== "string" || !row.on.startsWith("$var.")) continue;
          const name = row.on.slice("$var.".length);
          const id = nameToId.get(name);
          if (!id) {
            checkBare(name, `${base} row "${row.on}"`);
            continue;
          }
          rewritten.push(`${base} row "${row.on}" -> "$var.${id}"`);
          row.on = `$var.${id}`;
        }
      }
    }
    walkCode(l, base, localNames);
  }
  return { doc: out, rewritten, unsupported };
}

export function rewritePageRefs(
  pageDoc: unknown,
  nameToId: Map<string, string>,
  context: RefRewriteContext = {},
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(pageDoc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  const knownNames = context.knownNames ?? new Set(nameToId.keys());
  if (!record(out)) return { doc: out, rewritten, unsupported };

  const rewriteRef = (
    value: any,
    path: string,
    checkObjectRef = true,
  ): boolean => {
    if (typeof value === "string") {
      const id = nameToId.get(value);
      if (!id) return false;
      rewritten.push(`${path} "${value}" -> "${id}"`);
      return true;
    }
    if (!record(value)) return false;
    let changed = false;
    if (typeof value.stateId === "string") {
      if (nameToId.has(value.stateId)) {
        const from = value.stateId;
        const id = nameToId.get(from)!;
        rewritten.push(`${path}.stateId "${from}" -> "${id}"`);
        value.stateId = id;
        changed = true;
      } else if (
        checkObjectRef &&
        unresolvedBare(value.stateId, nameToId, knownNames)
      ) {
        unsupported.push(
          `${path}.stateId has unresolved ref "${value.stateId}"`,
        );
      }
    }
    return changed;
  };

  for (const page of out.pages ?? []) {
    for (const group of page?.groups ?? []) {
      for (const placement of group?.tiles ?? []) {
        const tile = placement?.tile;
        if (!record(tile)) continue;
        const base = `page "${page.id}" tile "${placement.id}"`;
        if (record(tile.active)) {
          rewriteRef(tile.active.source, `${base}.active.source`);
        }
        for (const [index, slot] of (tile.slots ?? []).entries()) {
          if (!record(slot)) continue;
          const slotBase = `${base} slot ${index}`;
          rewriteRef(slot.source, `${slotBase}.source`);
          rewriteRef(slot.from, `${slotBase}.from`, false);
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
            const rulePath = `${slotBase} rule ${ruleIndex}.when`;
            checkCodeRefs(
              rule.when,
              rulePath,
              nameToId,
              knownNames,
              new Set(),
              unsupported,
            );
            rule.when = rewriteCodeString(
              rule.when,
              rulePath,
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
  context: RefRewriteContext = {},
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  const knownNames = context.knownNames ?? new Set(nameToId.keys());
  if (!record(out) || !Array.isArray(out.overrides)) {
    return { doc: out, rewritten, unsupported };
  }
  for (const override of out.overrides) {
    if (!record(override)) continue;
    if (typeof override.stateId === "string") {
      if (nameToId.has(override.stateId)) {
        const from = override.stateId;
        const id = nameToId.get(from)!;
        rewritten.push(`override "${override.id}" stateId "${from}" -> "${id}"`);
        override.stateId = id;
      } else if (unresolvedBare(override.stateId, nameToId, knownNames)) {
        unsupported.push(
          `override "${override.id}" stateId has unresolved ref "${override.stateId}"`,
        );
      }
    }
    if (Array.isArray(override.inputs)) {
      override.inputs = override.inputs.map((ref: unknown) => {
        if (typeof ref !== "string") return ref;
        if (!nameToId.has(ref)) {
          if (unresolvedBare(ref, nameToId, knownNames)) {
            unsupported.push(
              `override "${override.id}" input has unresolved ref "${ref}"`,
            );
          }
          return ref;
        }
        const id = nameToId.get(ref)!;
        rewritten.push(`override "${override.id}" input "${ref}" -> "${id}"`);
        return id;
      });
    }
    const exprCode =
      typeof override.expr === "string"
        ? override.expr
        : record(override.expr) && typeof override.expr.code === "string"
          ? override.expr.code
          : null;
    if (exprCode !== null) {
      checkCodeRefs(
        exprCode,
        `override "${override.id}" expr`,
        nameToId,
        knownNames,
        new Set(),
        unsupported,
      );
      const next = rewriteCodeString(
        exprCode,
        `override "${override.id}" expr`,
        nameToId,
        rewritten,
      );
      if (typeof override.expr === "string") override.expr = next;
      else if (record(override.expr)) override.expr.code = next;
    }
  }
  return { doc: out, rewritten, unsupported };
}

function rewriteReferenceArrayDoc(
  doc: unknown,
  keys: string[],
  label: string,
  nameToId: Map<string, string>,
  context: RefRewriteContext = {},
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  const knownNames = context.knownNames ?? new Set(nameToId.keys());
  if (!record(out) || !Array.isArray(out.entries)) {
    return { doc: out, rewritten, unsupported };
  }
  for (const entry of out.entries) {
    if (!record(entry)) continue;
    for (const key of keys) {
      if (typeof entry[key] !== "string") continue;
      if (nameToId.has(entry[key])) {
        const from = entry[key];
        const id = nameToId.get(from)!;
        rewritten.push(`${label} "${from}" -> "${id}"`);
        entry[key] = id;
      } else if (unresolvedBare(entry[key], nameToId, knownNames)) {
        unsupported.push(`${label} has unresolved ref "${entry[key]}"`);
      }
    }
  }
  return { doc: out, rewritten, unsupported };
}

function rewriteFunctionRefs(
  doc: unknown,
  nameToId: Map<string, string>,
  context: RefRewriteContext = {},
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  const out = structuredClone(doc);
  const rewritten: string[] = [];
  const unsupported: string[] = [];
  const knownNames = context.knownNames ?? new Set(nameToId.keys());
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (!record(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "code" && typeof item === "string") {
        checkCodeRefs(
          item,
          `${path}.code`,
          nameToId,
          knownNames,
          new Set(),
          unsupported,
        );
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
  return { doc: out, rewritten, unsupported };
}

function rewriteDocument(
  name: string,
  doc: unknown,
  nameToId: Map<string, string>,
  context: RefRewriteContext = {},
): { doc: unknown; rewritten: string[]; unsupported: string[] } {
  switch (name) {
    case "logicList":
      if (record(doc) && Array.isArray(doc.logics)) {
        return rewriteLogicRefs(doc as LogicDocument, nameToId, context);
      }
      break;
    case "pageList":
      return rewritePageRefs(doc, nameToId, context);
    case "overrideList":
      return rewriteOverrideRefs(doc, nameToId, context);
    case "historyList":
      return rewriteReferenceArrayDoc(doc, ["id"], "history", nameToId, context);
    case "sparkList":
      return rewriteReferenceArrayDoc(
        doc,
        ["stateId", "source"],
        "sparkline",
        nameToId,
        context,
      );
    case "functionList":
      return rewriteFunctionRefs(doc, nameToId, context);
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
  all?: boolean;
}): VariableMigrationPlan {
  const allVariables = Array.isArray(input.variables) ? input.variables : [];
  const requestedNames = Array.isArray(input.names) ? input.names : [];
  const selected =
    input.all === true
      ? allVariables
      : allVariables.filter((variable) => requestedNames.includes(variable.name));
  const entries: VariableMigrationEntry[] = [];
  if (input.all !== true) {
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
    if (!validVariableName(name) || reservedVariableName(name)) {
      entries.push({
        ...base,
        status: "skipped",
        reason: "invalid or reserved variable name",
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

  const knownNames = new Set(
    allVariables
      .map((variable) => String(variable.name ?? "").trim())
      .filter(Boolean),
  );
  const documents = structuredClone(input.documents ?? {});
  const documentsChanged: string[] = [];
  const rewritten: string[] = [];
  const unsupportedReports: string[] = [];
  if (nameToId.size > 0) {
    for (const name of Object.keys(input.documents ?? {})) {
      const result = rewriteDocument(name, input.documents[name], nameToId, {
        knownNames,
      });
      if (result.unsupported.length > 0) {
        unsupportedReports.push(
          `${name}: ${result.unsupported.slice(0, 3).join("; ")}`,
        );
        continue;
      }
      if (JSON.stringify(result.doc) !== JSON.stringify(input.documents[name])) {
        documents[name] = result.doc;
        documentsChanged.push(name);
        rewritten.push(...result.rewritten);
      }
    }
  }
  if (unsupportedReports.length > 0) {
    for (const entry of entries) {
      if (entry.status !== "planned") continue;
      entry.status = "conflict";
      entry.reason = `unsupported ref in ${unsupportedReports.join(" | ")}`;
      entry.rewritten = [];
    }
    return {
      report: { entries, documentsChanged: [] },
      objectNames: [],
      documents: structuredClone(input.documents ?? {}),
    };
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
    if (!request.all && !(Array.isArray(request.names) && request.names.length)) {
      return {
        ok: false,
        error: "no variables selected (pass names or all: true)",
      };
    }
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
      all: request.all === true,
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
