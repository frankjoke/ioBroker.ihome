import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  extractRefCalls,
  extractStringLiterals,
} from "../../logic/expr-code";
import type { Input, LogicDef } from "../../logic/types";
import { isOptionTreeMember } from "../../options-tree";
import type { PluginApi } from "../../plugin-api";
import {
  commitJsonDocument,
  configStateId,
  functionTemplateProblem,
  parseStoredJson,
  readJsonDocument,
  readStoredValue,
  snapshotDocument,
  validateFunctionDocument,
  validateJsonObject,
  validateLogicDocumentInput,
  validatePageDocument,
  validateVariableDocument,
  validVariableName,
  type McpDocumentDeps,
  type ValidationResult,
} from "./documents";

export interface McpServerInfo {
  bind: string;
  port: number;
  path: string;
}

export interface McpToolDeps {
  api: PluginApi;
  version: string;
  allowWrites: boolean;
  server: McpServerInfo;
  documents: McpDocumentDeps;
}

const anyRecord = z.record(z.string(), z.unknown());
const objectArg = z.record(z.string(), z.unknown());

function textResult(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof value === "string" ? value : JSON.stringify(value),
      },
    ],
  };
}

function readDeps(deps: McpToolDeps): McpDocumentDeps {
  return deps.documents;
}

function requireWrites(deps: McpToolDeps): void {
  if (!deps.allowWrites) {
    throw new Error(
      "Writes are disabled. Enable 'Allow writes' in the MCP server plugin settings.",
    );
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function stringField(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asString(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function asArray<T = Record<string, unknown>>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asDocRecord(value: unknown): Record<string, unknown> {
  return record(value) ? value : {};
}

async function readDocRecord(
  deps: McpToolDeps,
  name: string,
): Promise<Record<string, unknown>> {
  const value = await readStoredValue(readDeps(deps), name);
  if (value === undefined) {
    throw new Error(`Document ${name} is missing or empty.`);
  }
  if (!record(value)) {
    throw new Error(`Document ${name} is not a JSON object.`);
  }
  return value;
}

// ------------------------------------------------------------------ reads

async function listPages(deps: McpToolDeps) {
  const doc = await readDocRecord(deps, "pageList");
  const pages = asArray<Record<string, unknown>>(doc.pages);
  return pages.map((page) => {
    const groups = asArray<Record<string, unknown>>(page.groups);
    return {
      id: stringField(page.id),
      title: stringField(page.title),
      icon: page.icon,
      sections: groups.length,
      tiles: groups.reduce(
        (sum, group) => sum + asArray(group.tiles).length,
        0,
      ),
    };
  });
}

async function compactPage(page: Record<string, unknown>) {
  const groups = asArray<Record<string, unknown>>(page.groups);
  return {
    ...page,
    groups: groups.map((group) => ({
      ...group,
      tiles: asArray<Record<string, unknown>>(group.tiles).map((placement) => {
        const tile = asDocRecord(placement.tile);
        return {
          id: placement.id,
          title: placement.title,
          tile: {
            template: tile.template,
            size: tile.size,
            active: tile.active,
            slots: asArray<Record<string, unknown>>(tile.slots).map(
              (slot, index) => ({
                index,
                kind: slot.kind,
                label: slot.label,
                source: slot.source,
                from: slot.from,
                options: slot.options,
                rules: slot.rules,
              }),
            ),
          },
        };
      }),
    })),
  };
}

async function getPage(deps: McpToolDeps, id: string, compact: boolean) {
  const doc = await readDocRecord(deps, "pageList");
  const page = asArray<Record<string, unknown>>(doc.pages).find(
    (entry) => entry.id === id,
  );
  if (!page) throw new Error(`Unknown page id: ${id}`);
  return compact ? await compactPage(page) : page;
}

function logicSummary(logic: LogicDef) {
  const output = logic.output;
  return {
    id: logic.id,
    kind: logic.kind,
    description: logic.description,
    enabled: logic.enabled !== false,
    inputs: Object.keys(logic.inputs ?? {}),
    output: output
      ? output.scope === "memory"
        ? { scope: "memory", name: output.name }
        : {
            scope: output.scope,
            type: output.type,
            ...(output.scope === "state" ? { ref: output.ref } : {}),
          }
      : undefined,
    mode: logic.kind === "function" ? logic.mode ?? "expression" : undefined,
    managed: logic.managed,
  };
}

async function listLogics(deps: McpToolDeps) {
  const doc = validateLogicDocumentInput(
    await readStoredValue(readDeps(deps), "logicList"),
  );
  if (!doc.ok || !doc.value) {
    throw new Error(doc.error ?? "logicList is unreadable");
  }
  return doc.value.logics.map(logicSummary);
}

async function getLogic(deps: McpToolDeps, id: string) {
  const doc = validateLogicDocumentInput(
    await readStoredValue(readDeps(deps), "logicList"),
  );
  if (!doc.ok || !doc.value) {
    throw new Error(doc.error ?? "logicList is unreadable");
  }
  const logic = doc.value.logics.find((entry) => entry.id === id);
  if (!logic) throw new Error(`Unknown logic id: ${id}`);
  return logic;
}

async function listVariables(deps: McpToolDeps) {
  const doc = await readDocRecord(deps, "variableList");
  return asArray<Record<string, unknown>>(doc.variables).map((variable) => ({
    id: variable.id,
    name: variable.name,
    type: variable.type,
    stateId: variable.stateId,
    kind: variable.kind,
    unit: variable.unit,
    notes: variable.notes,
  }));
}

async function getVariable(deps: McpToolDeps, id: string, name?: string) {
  const list = await listVariables(deps);
  const found = list.find(
    (variable) =>
      (id && variable.id === id) ||
      (name &&
        String(variable.name ?? "").toLowerCase() === name.toLowerCase()),
  );
  if (!found) throw new Error(`Unknown variable: ${id || name || "?"}`);
  return found;
}

async function listFunctions(deps: McpToolDeps) {
  const doc = await readDocRecord(deps, "functionList");
  return asArray<Record<string, unknown>>(doc.functions).map((entry) => ({
    id: entry.id,
    name: entry.name,
    mode: entry.mode ?? "expression",
    description: entry.description,
    callable: entry.callable === true,
    params: entry.params,
    optional: entry.optional,
    defaults: entry.defaults,
  }));
}

async function listTemplates(deps: McpToolDeps) {
  const logicDoc = await readDocRecord(deps, "logicList");
  const summary = (entry: Record<string, unknown>) => ({
    id: entry.id,
    name: entry.name,
    description: entry.description,
    type: entry.type,
    basedOn: entry.basedOn,
    roles: entry.roles,
  });
  const tileTemplates: Array<Record<string, unknown>> = [];
  const files = deps.api.files;
  if (!files) throw new Error("Template files are not available to plugins.");
  const dir =
    deps.api.namespace === "ihome.0"
      ? "templates/device"
      : `templates/${deps.api.namespace}/device`;
  const entries = await files.list("ihome.meta", dir);
  for (const entry of entries) {
    if (entry.isDir || !entry.file.endsWith(".json")) continue;
    const text = await files.readText("ihome.meta", `${dir}/${entry.file}`);
    if (!text) continue;
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const definition =
        record(parsed.definition) ? parsed.definition : parsed;
      tileTemplates.push(summary(definition));
    } catch {
      // An unreadable template file is omitted from the list.
    }
  }
  tileTemplates.sort((a, b) =>
    String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)) ||
    String(a.id).localeCompare(String(b.id)),
  );
  return {
    tileTemplates,
    logicTemplates: asArray<Record<string, unknown>>(logicDoc.templates).map(
      summary,
    ),
    apiTemplates: asArray<Record<string, unknown>>(
      logicDoc.deviceTemplates,
    ).map(summary),
  };
}

async function listOverrides(deps: McpToolDeps) {
  const doc = await readDocRecord(deps, "overrideList");
  return {
    version: doc.version,
    updatedAt: doc.updatedAt,
    migratedDevices: doc.migratedDevices,
    overrides: asArray<Record<string, unknown>>(doc.overrides).map((entry) => ({
      id: entry.id,
      stateId: entry.stateId,
      kind: entry.kind,
      name: entry.name,
      label: entry.label,
      unit: entry.unit,
      type: entry.type,
      expr: entry.expr,
      inputs: entry.inputs,
      transform: entry.transform,
      history: entry.history,
    })),
  };
}

const OPTIONS_ROOT = "ihome.meta.Options";

async function listOptions(deps: McpToolDeps) {
  const root = await deps.api.objects.getForeign(OPTIONS_ROOT);
  if (!root || root.type !== "device") {
    return { root: OPTIONS_ROOT, groups: [] };
  }
  if (!deps.api.objects.list) {
    throw new Error("This adapter does not expose object listing to plugins.");
  }
  const objects = await deps.api.objects.list(`${OPTIONS_ROOT}.*`);
  const groups: Array<Record<string, unknown>> = [];
  for (const [id, object] of Object.entries(objects)) {
    if (!object || object.type !== "channel") continue;
    const prefix = `${id}.`;
    const options: Array<Record<string, unknown>> = [];
    for (const [optionId, option] of Object.entries(objects)) {
      if (!option || option.type !== "state" || !optionId.startsWith(prefix))
        continue;
      if (optionId.slice(prefix.length).includes(".")) continue;
      const value = await deps.api.state.getForeign(optionId);
      const common = asDocRecord(option.common);
      options.push({
        id: optionId,
        leaf: optionId.slice(prefix.length),
        name: common.name ?? optionId.slice(prefix.length),
        type: common.type,
        unit: common.unit,
        role: common.role,
        value,
      });
    }
    options.sort((a, b) =>
      String(a.name).localeCompare(String(b.name), undefined, {
        sensitivity: "base",
      }),
    );
    const common = asDocRecord(object.common);
    groups.push({
      id,
      leaf: id.slice(OPTIONS_ROOT.length + 1),
      name: common.name ?? id,
      options,
    });
  }
  groups.sort((a, b) =>
    String(a.name).localeCompare(String(b.name), undefined, {
      sensitivity: "base",
    }),
  );
  return { root: OPTIONS_ROOT, groups };
}

// ------------------------------------------------------- state references

interface RefVariable {
  id?: unknown;
  name?: unknown;
  stateId?: unknown;
}

function resolveRef(
  ref: unknown,
  variables: readonly RefVariable[],
): string | null {
  const value = String(ref ?? "").trim();
  if (!value || value.startsWith("$")) return null;
  if (value.includes(".")) return value;
  const variable = variables.find((entry) => entry.name === value);
  return typeof variable?.stateId === "string" && variable.stateId.includes(".")
    ? variable.stateId
    : null;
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

function sourceStateIds(
  source: unknown,
  variables: readonly RefVariable[],
): string[] {
  if (!source) return [];
  if (typeof source === "string") {
    const id = resolveRef(source, variables);
    return id ? [id] : [];
  }
  if (!record(source)) return [];
  if (source.kind === "state") {
    const id = resolveRef(source.stateId, variables);
    return id ? [id] : [];
  }
  return [];
}

async function stateReferences(deps: McpToolDeps, stateId: string) {
  const target = stateId.trim();
  if (!target) throw new Error("stateId is required");
  const variableDoc = asDocRecord(
    await readStoredValue(readDeps(deps), "variableList"),
  );
  const variables = asArray<RefVariable>(variableDoc.variables);
  const logicResult = validateLogicDocumentInput(
    await readStoredValue(readDeps(deps), "logicList"),
  );
  const logics = logicResult.ok && logicResult.value ? logicResult.value.logics : [];
  const pageDoc = asDocRecord(await readStoredValue(readDeps(deps), "pageList"));
  const pages = asArray<Record<string, unknown>>(pageDoc.pages);

  const variableHits = variables
    .filter((variable) => variable.stateId === target)
    .map((variable) => ({ variableId: variable.id, name: variable.name }));

  const logicHits: Array<Record<string, unknown>> = [];
  for (const logic of logics) {
    const add = (role: string, detail: string) => {
      const key = `${role}\u0000${detail}`;
      if (
        logicHits.some(
          (hit) =>
            hit.logicId === logic.id &&
            `${hit.role}\u0000${hit.detail}` === key,
        )
      ) {
        return;
      }
      logicHits.push({ logicId: logic.id, kind: logic.kind, role, detail });
    };
    const output = logic.output;
    if (
      output?.scope === "state" &&
      resolveRef(output.ref, variables) === target
    ) {
      add("output", `output state ${output.ref}`);
    } else if (
      output?.scope === "logic" &&
      `${deps.api.namespace}.Logic.${logic.id}` === target
    ) {
      add("output", `output Logic.${logic.id}`);
    }
    for (const [inputName, input] of Object.entries(
      (logic.inputs ?? {}) as Record<string, Input>,
    )) {
      if (input?.from?.type !== "state") continue;
      const refs = [input.from.ref, ...(input.from.refs ?? [])];
      for (const ref of refs) {
        if (resolveRef(ref, variables) !== target) continue;
        const via =
          typeof ref === "string" && !ref.includes(".")
            ? ` via variable ${ref}`
            : "";
        add("input", `input "${inputName}"${via}`);
      }
    }
    if (logic.kind === "machine") {
      for (const [stateName, state] of Object.entries(logic.states ?? {})) {
        for (const row of state.on ?? []) {
          if (!row.on?.startsWith("$var.")) continue;
          const variable = row.on.slice("$var.".length);
          if (resolveRef(variable, variables) === target) {
            add("state", `state "${stateName}" via variable ${variable}`);
          }
        }
      }
    }
    const codes: Array<{ path: string; code: string }> = [];
    codeEntries(logic, "", codes);
    for (const entry of codes) {
      const calls = extractRefCalls(entry.code);
      const direct = calls.some(
        (call) => resolveRef(call.name, variables) === target,
      );
      for (const call of calls) {
        if (resolveRef(call.name, variables) !== target) continue;
        add(call.fn === "set" ? "write" : "read", `${call.fn}("${call.name}")`);
      }
      if (direct) continue;
      for (const literal of extractStringLiterals(entry.code)) {
        if (resolveRef(literal, variables) !== target) continue;
        add("state", `string literal "${literal}"`);
      }
    }
  }

  const tileHits: Array<Record<string, unknown>> = [];
  for (const page of pages) {
    for (const group of asArray<Record<string, unknown>>(page.groups)) {
      for (const placement of asArray<Record<string, unknown>>(group.tiles)) {
        const tile = asDocRecord(placement.tile);
        const base = {
          pageId: page.id,
          pageTitle: page.title || page.id,
          sectionId: group.id,
          sectionTitle: group.title || group.id,
          placementId: placement.id,
          tileTitle: placement.title || placement.id,
        };
        if (sourceStateIds(tile.active, variables).includes(target)) {
          tileHits.push({ ...base, ...{ active: true } });
        }
        asArray<Record<string, unknown>>(tile.slots).forEach((slot, index) => {
          if (sourceStateIds(slot.source, variables).includes(target)) {
            tileHits.push({
              ...base,
              role: "slot",
              slotIndex: index,
              slotKind: slot.kind,
              slotLabel: slot.label,
            });
          }
          if (sourceStateIds(slot.from, variables).includes(target)) {
            tileHits.push({
              ...base,
              role: "slot-from",
              slotIndex: index,
              slotKind: slot.kind,
            });
          }
          for (const rule of asArray<Record<string, unknown>>(slot.rules)) {
            for (const call of extractRefCalls(stringField(rule.when))) {
              if (resolveRef(call.name, variables) === target) {
                tileHits.push({
                  ...base,
                  role: "rule",
                  slotIndex: index,
                  detail: `${call.fn}(${call.name})`,
                });
              }
            }
          }
        });
      }
    }
  }
  return { stateId: target, variables: variableHits, logics: logicHits, tiles: tileHits };
}

async function search(deps: McpToolDeps, query: string, kinds?: string[]) {
  const needle = query.trim().toLowerCase();
  if (!needle) throw new Error("query is required");
  const allowed = kinds?.length ? new Set(kinds) : null;
  const wants = (kind: string) => !allowed || allowed.has(kind);
  const hits: Array<Record<string, unknown>> = [];
  const match = (...values: unknown[]) =>
    values.some((value) =>
      String(value ?? "")
        .toLowerCase()
        .includes(needle),
    );
  const push = (hit: Record<string, unknown>) => {
    if (hits.length < 100) hits.push(hit);
  };
  const pageDoc = asDocRecord(await readStoredValue(readDeps(deps), "pageList"));
  if (wants("page") || wants("section") || wants("tile")) {
    for (const page of asArray<Record<string, unknown>>(pageDoc.pages)) {
      if (wants("page") && match(page.id, page.title)) {
        push({ kind: "page", id: page.id, title: page.title });
      }
      for (const group of asArray<Record<string, unknown>>(page.groups)) {
        if (wants("section") && match(group.id, group.title)) {
          push({
            kind: "section",
            id: `${page.id}/${group.id}`,
            title: group.title,
            detail: page.title,
          });
        }
        if (!wants("tile")) continue;
        for (const placement of asArray<Record<string, unknown>>(group.tiles)) {
          if (match(placement.id, placement.title)) {
            push({
              kind: "tile",
              id: `${page.id}/${group.id}/${placement.id}`,
              title: placement.title || placement.id,
              detail: `${page.title || page.id} › ${group.title || group.id}`,
            });
          }
        }
      }
    }
  }
  const logicResult = validateLogicDocumentInput(
    await readStoredValue(readDeps(deps), "logicList"),
  );
  if (wants("logic") && logicResult.ok && logicResult.value) {
    for (const logic of logicResult.value.logics) {
      if (match(logic.id, logic.description)) {
        push({
          kind: "logic",
          id: logic.id,
          title: logic.id,
          detail: logic.kind,
        });
      }
    }
  }
  if (wants("variable")) {
    for (const variable of await listVariables(deps)) {
      if (match(variable.id, variable.name, variable.stateId, variable.notes)) {
        push({
          kind: "variable",
          id: variable.id,
          title: variable.name,
          detail: variable.stateId,
        });
      }
    }
  }
  if (wants("function")) {
    for (const fn of await listFunctions(deps)) {
      if (match(fn.id, fn.name, fn.description)) {
        push({ kind: "function", id: fn.id, title: fn.name, detail: fn.mode });
      }
    }
  }
  if (wants("option")) {
    try {
      const options = await listOptions(deps);
      for (const group of options.groups) {
        for (const option of asArray<Record<string, unknown>>(
          group.options,
        )) {
          if (match(option.id, option.leaf, option.name)) {
            push({
              kind: "option",
              id: option.id,
              title: option.name,
              detail: group.name,
            });
          }
        }
      }
    } catch {
      // Options are optional when the object listing is unavailable.
    }
  }
  return { query, hits };
}

// ------------------------------------------------------------ writes

function logicIdProblem(value: unknown): string | null {
  if (!record(value)) return "logic must be an object";
  const id = value.id;
  if (typeof id !== "string" || !id) return "logic needs an id";
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    return "logic id may only use letters, digits, _ or -";
  }
  return null;
}

async function writeSummary<T>(
  deps: McpToolDeps,
  name: string,
  action: string,
  id: string,
  run: (current: T) => T | Promise<T>,
  validate: (value: unknown) => ValidationResult<T>,
  options: { bumpVersion?: boolean } = {},
) {
  const result = await commitJsonDocument<T>(deps.documents, {
    name,
    validate,
    mutate: run,
    bumpVersion: options.bumpVersion,
  });
  deps.api.log.info(`mcp: ${action} ${name} ${id} (backup ${result.backup})`);
  return { ok: true, document: name, action, id, backup: result.backup };
}

async function upsertLogic(deps: McpToolDeps, logic: unknown) {
  const problem = logicIdProblem(logic);
  if (problem) throw new Error(problem);
  const input = structuredClone(logic) as LogicDef;
  return writeSummary(
    deps,
    "logicList",
    "upsert",
    input.id,
    (current) => {
      const list = current.logics ?? [];
      const found = list.some((entry) => entry.id === input.id);
      return {
        ...current,
        logics: found
          ? list.map((entry) => (entry.id === input.id ? input : entry))
          : [...list, input],
      };
    },
    validateLogicDocumentInput,
  );
}

async function deleteLogic(deps: McpToolDeps, id: string) {
  return writeSummary(
    deps,
    "logicList",
    "delete",
    id,
    (current) => {
      if (!(current.logics ?? []).some((entry) => entry.id === id)) {
        throw new Error(`Unknown logic id: ${id}`);
      }
      return {
        ...current,
        logics: (current.logics ?? []).filter((entry) => entry.id !== id),
      };
    },
    validateLogicDocumentInput,
  );
}

async function upsertVariable(deps: McpToolDeps, variable: unknown) {
  if (!record(variable)) throw new Error("variable must be an object");
  const id = stringField(variable.id).trim();
  if (!id) throw new Error("variable needs an id");
  if (!validVariableName(variable.name)) {
    throw new Error("variable name may only use letters, digits and _");
  }
  const input = structuredClone(variable);
  return writeSummary(
    deps,
    "variableList",
    "upsert",
    id,
    (current) => {
      const list = asArray<Record<string, unknown>>(current.variables);
      const found = list.some((entry) => entry.id === id);
      return {
        ...current,
        version:
          typeof current.version === "number" ? current.version : 0,
        updatedAt:
          typeof current.updatedAt === "number"
            ? current.updatedAt
            : deps.documents.now(),
        variables: found
          ? list.map((entry) => (entry.id === id ? input : entry))
          : [...list, input],
      };
    },
    validateVariableDocument,
    { bumpVersion: true },
  );
}

async function deleteVariable(deps: McpToolDeps, id: string) {
  return writeSummary(
    deps,
    "variableList",
    "delete",
    id,
    (current) => {
      const list = asArray<Record<string, unknown>>(current.variables);
      if (!list.some((entry) => entry.id === id)) {
        throw new Error(`Unknown variable id: ${id}`);
      }
      return {
        ...current,
        variables: list.filter((entry) => entry.id !== id),
      };
    },
    validateVariableDocument,
    { bumpVersion: true },
  );
}

async function upsertFunction(deps: McpToolDeps, fn: unknown) {
  const problem = functionTemplateProblem(fn);
  if (problem) throw new Error(problem);
  const input = structuredClone(fn) as Record<string, unknown>;
  const id = String(input.id);
  return writeSummary(
    deps,
    "functionList",
    "upsert",
    id,
    (current) => {
      const list = asArray<Record<string, unknown>>(current.functions);
      const found = list.some((entry) => entry.id === id);
      return {
        ...current,
        version:
          typeof current.version === "number" ? current.version : 0,
        updatedAt:
          typeof current.updatedAt === "number"
            ? current.updatedAt
            : deps.documents.now(),
        functions: found
          ? list.map((entry) => (entry.id === id ? input : entry))
          : [...list, input],
      };
    },
    validateFunctionDocument,
    { bumpVersion: true },
  );
}

async function deleteFunction(deps: McpToolDeps, id: string) {
  return writeSummary(
    deps,
    "functionList",
    "delete",
    id,
    (current) => {
      const list = asArray<Record<string, unknown>>(current.functions);
      if (!list.some((entry) => entry.id === id)) {
        throw new Error(`Unknown function id: ${id}`);
      }
      return {
        ...current,
        functions: list.filter((entry) => entry.id !== id),
      };
    },
    validateFunctionDocument,
    { bumpVersion: true },
  );
}

function ensurePageBasics(page: unknown): Record<string, unknown> {
  if (!record(page)) throw new Error("page must be an object");
  if (typeof page.id !== "string" || !page.id) {
    throw new Error("page needs an id");
  }
  return structuredClone(page);
}

async function upsertPage(deps: McpToolDeps, page: unknown) {
  const input = ensurePageBasics(page);
  if (!Array.isArray(input.groups)) {
    throw new Error("page needs a groups array");
  }
  return writeSummary(
    deps,
    "pageList",
    "upsert",
    String(input.id),
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      const found = pages.some((entry) => entry.id === input.id);
      return {
        ...current,
        updatedAt:
          typeof current.updatedAt === "number"
            ? current.updatedAt
            : deps.documents.now(),
        pages: found
          ? pages.map((entry) => (entry.id === input.id ? input : entry))
          : [...pages, input],
      };
    },
    validatePageDocument,
  );
}

async function deletePage(deps: McpToolDeps, id: string) {
  return writeSummary(
    deps,
    "pageList",
    "delete",
    id,
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      if (!pages.some((entry) => entry.id === id)) {
        throw new Error(`Unknown page id: ${id}`);
      }
      return { ...current, pages: pages.filter((entry) => entry.id !== id) };
    },
    validatePageDocument,
  );
}

async function upsertSection(
  deps: McpToolDeps,
  pageId: string,
  section: unknown,
) {
  if (!record(section)) throw new Error("section must be an object");
  if (typeof section.id !== "string" || !section.id) {
    throw new Error("section needs an id");
  }
  const input = structuredClone(section);
  return writeSummary(
    deps,
    "pageList",
    "upsert-section",
    `${pageId}/${input.id}`,
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      if (!pages.some((page) => page.id === pageId)) {
        throw new Error(`Unknown page id: ${pageId}`);
      }
      return {
        ...current,
        pages: pages.map((page) => {
          if (page.id !== pageId) return page;
          const groups = asArray<Record<string, unknown>>(page.groups);
          const found = groups.some((group) => group.id === input.id);
          return {
            ...page,
            groups: found
              ? groups.map((group) =>
                  group.id === input.id ? input : group,
                )
              : [...groups, input],
          };
        }),
      };
    },
    validatePageDocument,
  );
}

async function deleteSection(
  deps: McpToolDeps,
  pageId: string,
  sectionId: string,
) {
  return writeSummary(
    deps,
    "pageList",
    "delete-section",
    `${pageId}/${sectionId}`,
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      if (!pages.some((page) => page.id === pageId)) {
        throw new Error(`Unknown page id: ${pageId}`);
      }
      return {
        ...current,
        pages: pages.map((page) => {
          if (page.id !== pageId) return page;
          const groups = asArray<Record<string, unknown>>(page.groups);
          if (!groups.some((group) => group.id === sectionId)) {
            throw new Error(`Unknown section id: ${sectionId}`);
          }
          return {
            ...page,
            groups: groups.filter((group) => group.id !== sectionId),
          };
        }),
      };
    },
    validatePageDocument,
  );
}

async function upsertTile(
  deps: McpToolDeps,
  pageId: string,
  sectionId: string,
  tile: unknown,
) {
  if (!record(tile)) throw new Error("tile must be an object");
  if (typeof tile.id !== "string" || !tile.id) {
    throw new Error("tile needs an id");
  }
  if (!record(tile.tile)) {
    throw new Error("tile must carry a tile config object");
  }
  const input = structuredClone(tile);
  return writeSummary(
    deps,
    "pageList",
    "upsert-tile",
    `${pageId}/${sectionId}/${input.id}`,
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      if (!pages.some((page) => page.id === pageId)) {
        throw new Error(`Unknown page id: ${pageId}`);
      }
      return {
        ...current,
        pages: pages.map((page) => {
          if (page.id !== pageId) return page;
          const groups = asArray<Record<string, unknown>>(page.groups);
          if (!groups.some((group) => group.id === sectionId)) {
            throw new Error(`Unknown section id: ${sectionId}`);
          }
          return {
            ...page,
            groups: groups.map((group) => {
              if (group.id !== sectionId) return group;
              const tiles = asArray<Record<string, unknown>>(group.tiles);
              const found = tiles.some((entry) => entry.id === input.id);
              return {
                ...group,
                tiles: found
                  ? tiles.map((entry) =>
                      entry.id === input.id ? input : entry,
                    )
                  : [...tiles, input],
              };
            }),
          };
        }),
      };
    },
    validatePageDocument,
  );
}

async function deleteTile(
  deps: McpToolDeps,
  pageId: string,
  sectionId: string,
  tileId: string,
) {
  return writeSummary(
    deps,
    "pageList",
    "delete-tile",
    `${pageId}/${sectionId}/${tileId}`,
    (current) => {
      const pages = asArray<Record<string, unknown>>(current.pages);
      if (!pages.some((page) => page.id === pageId)) {
        throw new Error(`Unknown page id: ${pageId}`);
      }
      return {
        ...current,
        pages: pages.map((page) => {
          if (page.id !== pageId) return page;
          const groups = asArray<Record<string, unknown>>(page.groups);
          if (!groups.some((group) => group.id === sectionId)) {
            throw new Error(`Unknown section id: ${sectionId}`);
          }
          return {
            ...page,
            groups: groups.map((group) => {
              if (group.id !== sectionId) return group;
              const tiles = asArray<Record<string, unknown>>(group.tiles);
              if (!tiles.some((entry) => entry.id === tileId)) {
                throw new Error(`Unknown tile id: ${tileId}`);
              }
              return {
                ...group,
                tiles: tiles.filter((entry) => entry.id !== tileId),
              };
            }),
          };
        }),
      };
    },
    validatePageDocument,
  );
}

function validOptionLeaf(value: string): boolean {
  return /^[^.\s]+$/.test(value);
}

async function upsertOption(deps: McpToolDeps, args: Record<string, unknown>) {
  const group = stringField(args.group).trim();
  const leaf = stringField(args.id).trim();
  const name = stringField(args.name).trim();
  if (!group || !validOptionLeaf(group)) {
    throw new Error("group must be a non-empty option group name");
  }
  if (!leaf || !validOptionLeaf(leaf)) {
    throw new Error("id must be a non-empty option name without dots");
  }
  if (!name) throw new Error("name is required");
  const root = await deps.api.objects.getForeign(OPTIONS_ROOT);
  if (!root || root.type !== "device") {
    throw new Error(`Options root ${OPTIONS_ROOT} is missing.`);
  }
  const groupId = `${OPTIONS_ROOT}.${group}`;
  const optionId = `${groupId}.${leaf}`;
  let groupObject = await deps.api.objects.getForeign(groupId);
  if (groupObject && groupObject.type !== "channel") {
    throw new Error(`${groupId} exists but is not a channel.`);
  }
  const existing = await deps.api.objects.getForeign(optionId);
  if (existing && existing.type !== "state") {
    throw new Error(`${optionId} exists but is not a state.`);
  }
  const existingState = existing
    ? await deps.api.state.getForeign(optionId)
    : undefined;
  const backup = await snapshotDocument(
    deps.documents,
    `option-${group}-${leaf}`,
    JSON.stringify(
      {
        group: groupObject ?? null,
        option: existing ?? null,
        value: existingState ?? null,
      },
      null,
      2,
    ),
  );
  const type = stringField(args.type, "string") || "string";
  const commonPatch: Record<string, unknown> = { name, type };
  for (const key of ["unit", "role", "min", "max", "step"]) {
    if (args[key] !== undefined) commonPatch[key] = args[key];
  }
  if (record(args.states)) commonPatch.states = args.states;
  if (!groupObject) {
    groupObject = {
      type: "channel",
      common: { name: group },
      native: {},
    };
    await deps.api.objects.setForeign(groupId, groupObject);
  }
  const object = existing
    ? {
        ...existing,
        common: {
          ...(record(existing.common) ? existing.common : {}),
          ...commonPatch,
          read: true,
          write: true,
        },
      }
    : {
        type: "state",
        common: {
          ...commonPatch,
          read: true,
          write: true,
        },
        native: {},
      };
  await deps.api.objects.setForeign(optionId, object);
  const value =
    args.value !== undefined
      ? args.value
      : existingState !== undefined
        ? existingState
        : type === "number" || type === "multistate"
          ? 0
          : type === "boolean"
            ? false
            : "";
  await deps.api.state.setForeign(optionId, value, { ack: true });
  deps.api.log.info(`mcp: upsert option ${optionId} (backup ${backup})`);
  return { ok: true, document: "options", action: "upsert", id: optionId, backup };
}

async function deleteOption(deps: McpToolDeps, id: string) {
  const optionId = id.trim();
  if (!optionId) throw new Error("id is required");
  const existing = await deps.api.objects.getForeign(optionId);
  if (!existing) throw new Error(`Unknown option id: ${optionId}`);
  const isMember = await isOptionTreeMember(optionId, (candidate) =>
    deps.api.objects.getForeign(candidate),
  );
  if (!isMember) throw new Error(`${optionId} is not part of the options tree.`);
  const backup = await snapshotDocument(
    deps.documents,
    `option-${optionId.replace(/[^A-Za-z0-9_.-]/g, "_")}`,
    JSON.stringify(
      {
        object: existing,
        value: await deps.api.state.getForeign(optionId),
      },
      null,
      2,
    ),
  );
  const reply = (await deps.api.sendTo(deps.api.namespace, "options", {
    action: "delete",
    id: optionId,
  })) as { ok?: boolean; error?: string } | undefined;
  if (!reply?.ok) {
    throw new Error(reply?.error ?? "Option delete failed");
  }
  return { ok: true, document: "options", action: "delete", id: optionId, backup };
}

// ----------------------------------------------------------- registration

const readAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
const writeAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function registerMcpTools(
  server: McpServer,
  deps: McpToolDeps,
): void {
  const register = (
    name: string,
    title: string,
    description: string,
    inputSchema: z.ZodType | undefined,
    annotations: typeof readAnnotations | typeof writeAnnotations,
    handler: (args: Record<string, unknown>) => Promise<unknown>,
  ) => {
    server.registerTool(
      name,
      {
        title,
        description,
        ...(inputSchema ? { inputSchema } : {}),
        annotations,
      },
      async (args: unknown) => textResult(await handler(record(args) ? args : {})),
    );
  };

  register(
    "ihome_info",
    "iHome info",
    "Returns the connected iHome instance, counts of configuration documents, plugin server settings and whether writes are enabled.",
    undefined,
    readAnnotations,
    async () => {
      const readCount = async (name: string, key: string) => {
        try {
          const doc = asDocRecord(
            await readStoredValue(readDeps(deps), name),
          );
          return asArray(doc[key]).length;
        } catch {
          return null;
        }
      };
      let options: number | null = null;
      try {
        const listed = await listOptions(deps);
        options = listed.groups.reduce(
          (sum, group) => sum + asArray(group.options).length,
          0,
        );
      } catch {
        options = null;
      }
      return {
        namespace: deps.api.namespace,
        adapterVersion: deps.version,
        writesEnabled: deps.allowWrites,
        server: deps.server,
        counts: {
          pages: await readCount("pageList", "pages"),
          logics: await readCount("logicList", "logics"),
          variables: await readCount("variableList", "variables"),
          functions: await readCount("functionList", "functions"),
          options,
        },
      };
    },
  );

  register(
    "ihome_search",
    "Search iHome configuration",
    "Searches pages, sections, tiles, logics, variables, functions and options by text.",
    z.object({
      query: z.string(),
      kinds: z.array(z.string()).optional(),
    }),
    readAnnotations,
    async (args) => search(deps, String(args.query ?? ""), args.kinds as string[] | undefined),
  );

  register(
    "ihome_list_pages",
    "List pages",
    "Lists display pages with section and tile counts.",
    undefined,
    readAnnotations,
    async () => listPages(deps),
  );

  register(
    "ihome_get_page",
    "Get page",
    "Returns one display page with its sections, tiles and slots. Set compact=true for a slot summary without full options/rules.",
    z.object({ id: z.string(), compact: z.boolean().optional() }),
    readAnnotations,
    async (args) => getPage(deps, String(args.id ?? ""), args.compact === true),
  );

  register(
    "ihome_list_logics",
    "List logics",
    "Lists logics and actions with their inputs and outputs (code omitted; use ihome_get_logic for the full definition).",
    undefined,
    readAnnotations,
    async () => listLogics(deps),
  );

  register(
    "ihome_get_logic",
    "Get logic",
    "Returns one full logic or action definition including code.",
    z.object({ id: z.string() }),
    readAnnotations,
    async (args) => getLogic(deps, String(args.id ?? "")),
  );

  register(
    "ihome_list_variables",
    "List variables",
    "Lists global variables and their broker state ids.",
    undefined,
    readAnnotations,
    async () => listVariables(deps),
  );

  register(
    "ihome_get_variable",
    "Get variable",
    "Returns one variable by id or name.",
    z.object({ id: z.string().optional(), name: z.string().optional() }),
    readAnnotations,
    async (args) =>
      getVariable(deps, String(args.id ?? ""), args.name as string | undefined),
  );

  register(
    "ihome_list_functions",
    "List functions",
    "Lists the function library (callable helpers and snippets, code omitted).",
    undefined,
    readAnnotations,
    async () => listFunctions(deps),
  );

  register(
    "ihome_list_options",
    "List options",
    "Lists the shared options tree groups and state options with current values.",
    undefined,
    readAnnotations,
    async () => listOptions(deps),
  );

  register(
    "ihome_list_overrides",
    "List source overrides",
    "Lists the source override registry (repairs and derived values attached to states).",
    undefined,
    readAnnotations,
    async () => listOverrides(deps),
  );

  register(
    "ihome_list_templates",
    "List templates",
    "Lists tile templates, logic templates and API templates (read-only).",
    undefined,
    readAnnotations,
    async () => listTemplates(deps),
  );

  register(
    "ihome_state_references",
    "Find state references",
    "Finds variables, logics and tile slots/active conditions/rules that reference a broker state id.",
    z.object({ stateId: z.string() }),
    readAnnotations,
    async (args) =>
      stateReferences(deps, String(args.stateId ?? "")),
  );

  register(
    "ihome_upsert_logic",
    "Upsert logic",
    "Creates or replaces a logic/action in logicList. Requires a full validated LogicDef. Writes must be enabled.",
    z.object({ logic: objectArg }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertLogic(deps, args.logic);
    },
  );

  register(
    "ihome_delete_logic",
    "Delete logic",
    "Deletes a logic/action by id. Writes must be enabled.",
    z.object({ id: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteLogic(deps, String(args.id ?? ""));
    },
  );

  register(
    "ihome_upsert_variable",
    "Upsert variable",
    "Creates or replaces a global variable. Writes must be enabled.",
    z.object({ variable: objectArg }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertVariable(deps, args.variable);
    },
  );

  register(
    "ihome_delete_variable",
    "Delete variable",
    "Deletes a global variable by id. Writes must be enabled.",
    z.object({ id: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteVariable(deps, String(args.id ?? ""));
    },
  );

  register(
    "ihome_upsert_function",
    "Upsert function",
    "Creates or replaces a function/snippet in functionList. Writes must be enabled.",
    z.object({ function: objectArg }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertFunction(deps, args.function);
    },
  );

  register(
    "ihome_delete_function",
    "Delete function",
    "Deletes a function/snippet by id. Writes must be enabled.",
    z.object({ id: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteFunction(deps, String(args.id ?? ""));
    },
  );

  register(
    "ihome_upsert_page",
    "Upsert page",
    "Creates or replaces a display page (with its sections and tiles). Writes must be enabled.",
    z.object({ page: objectArg }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertPage(deps, args.page);
    },
  );

  register(
    "ihome_delete_page",
    "Delete page",
    "Deletes a display page by id. Writes must be enabled.",
    z.object({ id: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deletePage(deps, String(args.id ?? ""));
    },
  );

  register(
    "ihome_upsert_section",
    "Upsert section",
    "Creates or replaces a section inside a page. Writes must be enabled.",
    z.object({ pageId: z.string(), section: objectArg }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertSection(
        deps,
        String(args.pageId ?? ""),
        args.section,
      );
    },
  );

  register(
    "ihome_delete_section",
    "Delete section",
    "Deletes a section from a page. Writes must be enabled.",
    z.object({ pageId: z.string(), sectionId: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteSection(
        deps,
        String(args.pageId ?? ""),
        String(args.sectionId ?? ""),
      );
    },
  );

  register(
    "ihome_upsert_tile",
    "Upsert tile",
    "Creates or replaces a tile placement (id, title, tile config with slots) in a section. Writes must be enabled.",
    z.object({
      pageId: z.string(),
      sectionId: z.string(),
      tile: objectArg,
    }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertTile(
        deps,
        String(args.pageId ?? ""),
        String(args.sectionId ?? ""),
        args.tile,
      );
    },
  );

  register(
    "ihome_delete_tile",
    "Delete tile",
    "Deletes a tile placement from a section. Writes must be enabled.",
    z.object({
      pageId: z.string(),
      sectionId: z.string(),
      tileId: z.string(),
    }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteTile(
        deps,
        String(args.pageId ?? ""),
        String(args.sectionId ?? ""),
        String(args.tileId ?? ""),
      );
    },
  );

  register(
    "ihome_upsert_option",
    "Upsert option",
    "Creates or updates an option state in the shared options tree under a group (leaf names). Writes must be enabled.",
    z.object({
      group: z.string(),
      id: z.string(),
      name: z.string(),
      type: z.string().optional(),
      value: z.unknown().optional(),
      unit: z.string().optional(),
      role: z.string().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().optional(),
      states: anyRecord.optional(),
    }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return upsertOption(deps, args);
    },
  );

  register(
    "ihome_delete_option",
    "Delete option",
    "Deletes an option state or group inside the shared options tree by full id. Writes must be enabled.",
    z.object({ id: z.string() }),
    writeAnnotations,
    async (args) => {
      requireWrites(deps);
      return deleteOption(deps, String(args.id ?? ""));
    },
  );
}

function promptResult(text: string) {
  return {
    messages: [
      {
        role: "user" as const,
        content: { type: "text" as const, text },
      },
    ],
  };
}

export function registerMcpPrompts(server: McpServer): void {
  server.registerPrompt(
    "overview",
    {
      title: "iHome overview",
      description:
        "Show a compact read-only overview of the connected iHome configuration.",
    },
    () =>
      promptResult(
        "Give me a compact overview of the connected iHome configuration. " +
          "Call ihome_info first, then ihome_list_pages and ihome_list_logics. " +
          "Use ihome_list_variables, ihome_list_functions, ihome_list_options and " +
          "ihome_list_overrides only when they add useful detail. Report the instance, " +
          "whether writes are enabled, page/tile counts, logic count and key IDs, and " +
          "note any unreadable documents. This is read-only: do not call write tools.",
      ),
  );

  server.registerPrompt(
    "find",
    {
      title: "Find in iHome",
      description: "Search iHome pages, tiles, logics, variables, functions and options.",
      argsSchema: z.object({
        query: z.string().describe("Text to search for"),
      }),
    },
    ({ query }) =>
      promptResult(
        `Find iHome configuration matching "${query}". Call ihome_search with ` +
          `{"query": ${JSON.stringify(query)}}. Return a compact table of kind, id/title ` +
          "and detail, and use ihome_get_page or ihome_get_logic only when a hit needs " +
          "more detail. This is read-only: do not call write tools.",
      ),
  );

  server.registerPrompt(
    "trace-state",
    {
      title: "Trace state references",
      description: "Find where a broker state id is referenced in iHome.",
      argsSchema: z.object({
        stateId: z.string().describe("Full ioBroker state id to trace"),
      }),
    },
    ({ stateId }) =>
      promptResult(
        `Trace where the ioBroker state "${stateId}" is used in iHome. Call ` +
          `ihome_state_references with {"stateId": ${JSON.stringify(stateId)}}. ` +
          "Explain variables, logic inputs/outputs/code/$var references and tile " +
          "slots/active conditions/rules; say clearly when it is not referenced. " +
          "This is read-only: do not call write tools.",
      ),
  );

  server.registerPrompt(
    "inspect-tile",
    {
      title: "Inspect tile",
      description:
        "Inspect a page and optionally one tile: slots, sources, sparklines, rules and active condition.",
      argsSchema: z.object({
        page: z.string().describe("Page id or title"),
        tile: z
          .string()
          .optional()
          .describe("Optional tile placement id or title; omit for the whole page"),
      }),
    },
    ({ page, tile }) =>
      promptResult(
        `Inspect iHome page "${page}"` +
          (tile ? ` and tile "${tile}"` : "") +
          ". Resolve a page title to its id with ihome_list_pages if needed, then call " +
          `ihome_get_page for the page. ` +
          (tile
            ? `Find the matching tile named "${tile}" (or id) and show its placement id, title, ` +
              "chart, active condition and every slot with kind, label, source/state id, " +
              "options, spark setting and rules. "
            : "Show the sections and each tile's title, placement id, chart, active " +
              "condition and compact slot summary. ") +
          "This is read-only: do not call write tools.",
      ),
  );
}

export { configStateId, readJsonDocument, validateJsonObject, readStoredValue };
export type { ValidationResult };
