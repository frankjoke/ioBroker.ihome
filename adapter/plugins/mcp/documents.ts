import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkExpression, checkStatement } from "../../logic/expr-code";
import {
  parseLogicDocument,
  validateLogicDocument,
} from "../../logic/validate";
import type { LogicDocument } from "../../logic/types";

export const SNAPSHOT_KEEP = 20;

export interface McpDocumentDeps {
  namespace: string;
  backupDir: string;
  readState(id: string): Promise<unknown>;
  writeState(id: string, value: string): Promise<void>;
  now(): number;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

export function configStateId(namespace: string, name: string): string {
  return `${namespace}.config.${name}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function parseStoredJson(raw: unknown): unknown {
  if (
    record(raw) &&
    "val" in raw &&
    Object.keys(raw).length <= 3 &&
    ("val" in raw || "ts" in raw || "ack" in raw || "lc" in raw)
  ) {
    raw = (raw as { val?: unknown }).val;
  }
  if (typeof raw === "string") return JSON.parse(raw);
  return raw == null ? undefined : raw;
}

export async function readStoredValue(
  deps: McpDocumentDeps,
  name: string,
): Promise<unknown> {
  const raw = await deps.readState(configStateId(deps.namespace, name));
  if (raw === null || raw === undefined || raw === "") return undefined;
  return parseStoredJson(raw);
}

function storedText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  return JSON.stringify(raw ?? null, null, 2) + "\n";
}

export async function readJsonDocument<T>(
  deps: McpDocumentDeps,
  name: string,
  validate: (value: unknown) => ValidationResult<T>,
): Promise<{ value: T; text: string }> {
  const raw = await deps.readState(configStateId(deps.namespace, name));
  if (raw === null || raw === undefined || raw === "") {
    throw new Error(`Document ${name} is missing or empty.`);
  }
  let parsed: unknown;
  try {
    parsed = parseStoredJson(raw);
  } catch (error) {
    throw new Error(
      `Document ${name} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const checked = validate(parsed);
  if (!checked.ok || checked.value === undefined) {
    throw new Error(`Document ${name} is invalid: ${checked.error ?? "unknown error"}`);
  }
  return { value: checked.value, text: storedText(raw) };
}

function safeName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_.-]/g, "_");
  return cleaned || "document";
}

export async function snapshotDocument(
  deps: Pick<McpDocumentDeps, "backupDir" | "now">,
  name: string,
  text: string,
): Promise<string> {
  const dir = deps.backupDir;
  if (!dir) throw new Error("backupDir is empty");
  await mkdir(dir, { recursive: true });
  const base = safeName(name);
  const stamp = new Date(deps.now())
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "-")
    .replace("Z", "");
  let file = "";
  for (let counter = 0; counter < 1000; counter++) {
    const suffix = String(counter).padStart(3, "0");
    const candidate = join(dir, `${base}-${stamp}-${suffix}.json`);
    try {
      await writeFile(candidate, text, { encoding: "utf8", flag: "wx" });
      file = candidate;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  if (!file) throw new Error("could not allocate a unique snapshot file");
  await pruneSnapshots(dir, base);
  return file;
}

async function pruneSnapshots(dir: string, base: string): Promise<void> {
  const entries = await readdir(dir);
  const prefix = `${base}-`;
  const mine = entries
    .filter((entry) => entry.startsWith(prefix) && entry.endsWith(".json"))
    .sort()
    .reverse();
  for (const stale of mine.slice(SNAPSHOT_KEEP)) {
    await unlink(join(dir, stale)).catch(() => {});
  }
}

export interface CommitOptions<T> {
  name: string;
  validate: (value: unknown) => ValidationResult<T>;
  mutate: (current: T) => T | Promise<T>;
  /** Increment the document's numeric revision `version`. */
  bumpVersion?: boolean;
  /** Called after a successful write for audit logging. */
  log?: (message: string) => void;
}

export async function commitJsonDocument<T>(
  deps: McpDocumentDeps,
  options: CommitOptions<T>,
): Promise<{ backup: string; value: T }> {
  const current = await readJsonDocument(deps, options.name, options.validate);
  const candidate = await options.mutate(structuredClone(current.value));
  const checked = options.validate(candidate);
  if (!checked.ok || checked.value === undefined) {
    throw new Error(
      `Rejected update for ${options.name}: ${checked.error ?? "invalid document"}`,
    );
  }
  const value = structuredClone(checked.value) as unknown as Record<
    string,
    unknown
  >;
  if (record(value)) {
    if (typeof value.updatedAt === "number") value.updatedAt = deps.now();
    if (options.bumpVersion && typeof value.version === "number") {
      value.version += 1;
    }
  }
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const backup = await snapshotDocument(deps, options.name, current.text);
  try {
    await deps.writeState(configStateId(deps.namespace, options.name), text);
  } catch (error) {
    throw new Error(
      `Write failed for ${options.name} (snapshot kept at ${backup}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { backup, value: value as unknown as T };
}

// ---------------------------------------------------------------- validators

export function validateLogicDocumentInput(
  value: unknown,
): ValidationResult<LogicDocument> {
  const doc = parseLogicDocument(value);
  if (!doc) return { ok: false, error: "not a readable logic document" };
  const errors = validateLogicDocument(doc).filter(
    (issue) => issue.severity === "error",
  );
  if (errors.length) {
    return {
      ok: false,
      error: errors
        .slice(0, 5)
        .map((issue) =>
          `${issue.logicId ? `${issue.logicId}: ` : ""}${issue.path}: ${issue.message}`,
        )
        .join("; "),
    };
  }
  return { ok: true, value: doc };
}

export function validVariableName(name: unknown): boolean {
  return (
    typeof name === "string" &&
    /^[A-Za-z0-9_]+$/.test(name) &&
    /[A-Za-z0-9]/.test(name)
  );
}

export function validVariableStateId(id: unknown): boolean {
  if (typeof id !== "string") return false;
  const parts = id.split(".");
  return (
    parts.length >= 3 && parts.every((part) => part.trim() !== "" && !/\s/.test(part))
  );
}

export function validateVariableDocument(
  value: unknown,
): ValidationResult<Record<string, unknown>> {
  if (!record(value)) return { ok: false, error: "document is not an object" };
  if (!Array.isArray(value.variables)) {
    return { ok: false, error: "variables must be an array" };
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const [index, entry] of value.variables.entries()) {
    if (!record(entry)) {
      return { ok: false, error: `variable ${index + 1} is not an object` };
    }
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id) return { ok: false, error: `variable ${index + 1} needs an id` };
    if (ids.has(id)) return { ok: false, error: `duplicate variable id ${id}` };
    ids.add(id);
    const name = typeof entry.name === "string" ? entry.name : "";
    if (!validVariableName(name)) {
      return {
        ok: false,
        error: `variable ${id}: name may only use letters, digits and _`,
      };
    }
    const key = name.toLowerCase();
    if (names.has(key)) {
      return { ok: false, error: `duplicate variable name ${name}` };
    }
    names.add(key);
    if (
      entry.stateId !== undefined &&
      entry.stateId !== null &&
      entry.stateId !== ""
    ) {
      if (!validVariableStateId(entry.stateId)) {
        return {
          ok: false,
          error: `variable ${id}: invalid stateId ${String(entry.stateId)}`,
        };
      }
    } else if (entry.kind !== "constant") {
      return {
        ok: false,
        error: `variable ${id}: needs a stateId unless kind is constant`,
      };
    }
  }
  return { ok: true, value };
}

export function functionTemplateProblem(value: unknown): string | null {
  if (!record(value)) return "A function template must be an object.";
  if (typeof value.id !== "string" || !value.id.trim()) {
    return "A snippet needs a non-empty id.";
  }
  if (typeof value.name !== "string" || !value.name.trim()) {
    return "A name is required.";
  }
  if (value.mode !== "expression" && value.mode !== "statements") {
    return "mode must be expression or statements.";
  }
  if (typeof value.code !== "string" || !value.code.trim()) {
    return "The code is empty.";
  }
  if (value.callable === true) {
    if (value.params !== undefined && !Array.isArray(value.params)) {
      return "The parameters must be a list.";
    }
    const params = Array.isArray(value.params) ? value.params : [];
    const seen = new Set<string>();
    for (const param of params) {
      if (typeof param !== "string" || !/^[A-Za-z_$][\w$]*$/.test(param)) {
        return `Each parameter must be a valid name (got "${String(param)}").`;
      }
      if (seen.has(param)) return `Duplicate parameter "${param}".`;
      seen.add(param);
    }
    const optional = Array.isArray(value.optional) ? value.optional : [];
    if (
      value.optional !== undefined &&
      (!Array.isArray(value.optional) ||
        value.optional.some((name) => typeof name !== "string"))
    ) {
      return "The optional parameters must be a list.";
    }
    const optionalSet = new Set(optional);
    for (const name of optionalSet) {
      if (!params.includes(name)) {
        return `Optional parameter "${name}" is not in the parameter list.`;
      }
    }
    if (value.defaults !== undefined) {
      if (!record(value.defaults)) return "The defaults must be an object.";
      for (const [name, def] of Object.entries(value.defaults)) {
        if (!optionalSet.has(name)) {
          return `Default "${name}" needs an optional parameter.`;
        }
        if (typeof def !== "string" || !def.trim()) {
          return `The default for "${name}" is empty.`;
        }
        const problem = checkExpression(def);
        if (problem) return `Default for "${name}": ${problem}`;
      }
    }
  }
  return value.mode === "statements"
    ? checkStatement(value.code)
    : checkExpression(value.code);
}

export function validateFunctionDocument(
  value: unknown,
): ValidationResult<Record<string, unknown>> {
  if (!record(value)) return { ok: false, error: "document is not an object" };
  if (!Array.isArray(value.functions)) {
    return { ok: false, error: "functions must be an array" };
  }
  const ids = new Set<string>();
  for (const [index, entry] of value.functions.entries()) {
    const problem = functionTemplateProblem(entry);
    if (problem) return { ok: false, error: `function ${index + 1}: ${problem}` };
    const id = (entry as Record<string, unknown>).id as string;
    if (ids.has(id)) return { ok: false, error: `duplicate function id ${id}` };
    ids.add(id);
  }
  return { ok: true, value };
}

export function validatePageDocument(
  value: unknown,
): ValidationResult<Record<string, unknown>> {
  if (!record(value)) return { ok: false, error: "document is not an object" };
  if (!Array.isArray(value.pages)) {
    return { ok: false, error: "pages must be an array" };
  }
  const pageIds = new Set<string>();
  for (const page of value.pages) {
    if (!record(page)) return { ok: false, error: "page is not an object" };
    if (typeof page.id !== "string" || !page.id) {
      return { ok: false, error: "page without an id" };
    }
    if (pageIds.has(page.id)) {
      return { ok: false, error: `duplicate page id ${page.id}` };
    }
    pageIds.add(page.id);
    if (page.title !== undefined && typeof page.title !== "string") {
      return { ok: false, error: `page ${page.id}: title must be text` };
    }
    if (!Array.isArray(page.groups)) {
      return { ok: false, error: `page ${page.id}: groups must be an array` };
    }
    const sectionIds = new Set<string>();
    for (const group of page.groups) {
      if (!record(group)) {
        return { ok: false, error: `page ${page.id}: section is not an object` };
      }
      if (typeof group.id !== "string" || !group.id) {
        return { ok: false, error: `page ${page.id}: section without an id` };
      }
      if (sectionIds.has(group.id)) {
        return {
          ok: false,
          error: `page ${page.id}: duplicate section id ${group.id}`,
        };
      }
      sectionIds.add(group.id);
      if (
        group.member !== undefined &&
        (!record(group.member))
      ) {
        return {
          ok: false,
          error: `section ${group.id}: member must be an object`,
        };
      }
      if (group.tiles === undefined) continue;
      if (!Array.isArray(group.tiles)) {
        return {
          ok: false,
          error: `section ${group.id}: tiles must be an array`,
        };
      }
      const tileIds = new Set<string>();
      for (const placement of group.tiles) {
        if (!record(placement)) {
          return {
            ok: false,
            error: `section ${group.id}: tile is not an object`,
          };
        }
        if (typeof placement.id !== "string" || !placement.id) {
          return {
            ok: false,
            error: `section ${group.id}: tile without an id`,
          };
        }
        if (tileIds.has(placement.id)) {
          return {
            ok: false,
            error: `section ${group.id}: duplicate tile id ${placement.id}`,
          };
        }
        tileIds.add(placement.id);
        if (placement.device === undefined) {
          if (!record(placement.tile)) {
            return {
              ok: false,
              error: `tile ${placement.id}: needs a tile object (legacy device placements are not accepted)`,
            };
          }
        }
        if (placement.tile !== undefined) {
          if (!record(placement.tile)) {
            return {
              ok: false,
              error: `tile ${placement.id}: tile must be an object`,
            };
          }
          if (
            placement.tile.slots !== undefined &&
            !Array.isArray(placement.tile.slots)
          ) {
            return {
              ok: false,
              error: `tile ${placement.id}: slots must be an array`,
            };
          }
          for (const slot of (placement.tile.slots as unknown[]) ?? []) {
            if (!record(slot) || typeof slot.kind !== "string" || !slot.kind) {
              return {
                ok: false,
                error: `tile ${placement.id}: every slot needs a kind`,
              };
            }
          }
        }
      }
    }
  }
  return { ok: true, value };
}

export function validateJsonObject(
  value: unknown,
): ValidationResult<Record<string, unknown>> {
  return record(value)
    ? { ok: true, value }
    : { ok: false, error: "document is not an object" };
}
