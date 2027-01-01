// Backup orchestration: reads/writes objects, states, native config and
// ihome.meta files through the small BackupHost surface implemented by main.ts.

import { BUILTIN_PLUGINS } from "./plugin-ops";
import {
  BACKUP_FORMAT,
  BACKUP_PARTS,
  BACKUP_VERSION,
  UI_DOCUMENTS,
  decodeBackupFile,
  encodeBackupFile,
  isBackupPart,
  isOptionsScopeId,
  isPhoneScopeId,
  isPushSubscriptionId,
  isStateScopeId,
  parseBackupEnvelope,
  remapBackupPart,
  remapTemplatePath,
  templateScopeRoots,
  validateBackupPart,
  type BackupBundle,
  type BackupFile,
  type BackupNameEntry,
  type BackupObjectEntry,
  type BackupPart,
  type BackupPartPreview,
  type BackupPreview,
  type PortableObject,
  type RemapSummary,
} from "./backup-model";
import {
  IOT_CUSTOM_KEY,
  reservedVariableName,
  smartNameOf,
  validVariableName,
  variableNameOf,
  withVariableName,
} from "./state-names";

export interface BackupHost {
  readonly namespace: string;
  readonly adapterVersion: string;
  listObjects(pattern: string): Promise<Record<string, Record<string, unknown>>>;
  getObject(id: string): Promise<Record<string, unknown> | null>;
  objectExists(id: string): Promise<boolean>;
  getState(id: string): Promise<{ val: unknown; ack?: boolean } | null>;
  setObject(id: string, object: PortableObject): Promise<void>;
  deleteObject(id: string): Promise<void>;
  setState(id: string, state: { val: unknown; ack: boolean }): Promise<void>;
  deleteState(id: string): Promise<void>;
  ensureStateObject(id: string, name: string): Promise<void>;
  getNative(): Record<string, unknown>;
  setNative(native: Record<string, unknown>): Promise<void>;
  listFiles(root: string): Promise<string[]>;
  readFile(path: string): Promise<string | Uint8Array>;
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
}

export type BackupMessage =
  | { action: "export" }
  | { action: "preview"; backup: unknown; parts?: BackupPart[] }
  | { action: "apply"; backup: unknown; parts: BackupPart[] };

export type BackupReply =
  | { ok: true; applied: BackupPart[]; warnings: string[]; restartRequired: boolean }
  | { ok: false; error: string; applied: BackupPart[] };

const PART_DOCUMENTS: Partial<Record<BackupPart, readonly string[]>> = {
  ui: UI_DOCUMENTS,
  logic: ["logicList"],
  functions: ["functionList"],
  states: ["historyList"],
  plugins: ["pluginSettings"],
};

const FILE_ROOTS: Partial<Record<BackupPart, readonly string[]>> = {
  ui: ["icons"],
  plugins: ["plugins", "external-access"],
};

const BUILTIN_IDS = new Set<string>(
  BUILTIN_PLUGINS.map((plugin) => plugin.id),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function portableObject(raw: Record<string, unknown>): PortableObject {
  return {
    type: typeof raw.type === "string" && raw.type ? raw.type : "state",
    common: isRecord(raw.common) ? structuredClone(raw.common) : {},
    native: isRecord(raw.native) ? structuredClone(raw.native) : {},
  };
}

function captureState(
  state: { val: unknown; ack?: boolean } | null,
): { val: unknown; ack: boolean } | undefined {
  if (!state || !("val" in state)) return undefined;
  return { val: state.val, ack: state.ack === true };
}

async function captureNameEntries(host: BackupHost): Promise<BackupNameEntry[]> {
  const objects = await host.listObjects("*");
  const out: BackupNameEntry[] = [];
  for (const [stateId, object] of Object.entries(objects ?? {})) {
    if (!isRecord(object) || object.type !== "state") continue;
    const variableName = variableNameOf(object);
    const smartName = smartNameOf(object);
    const validName =
      validVariableName(variableName) && !reservedVariableName(variableName);
    if ((!variableName || !validName) && smartName === undefined) continue;
    out.push({
      stateId,
      ...(validName ? { variableName } : {}),
      ...(smartName !== undefined
        ? { smartName: structuredClone(smartName) }
        : {}),
    });
  }
  return out.sort((left, right) => left.stateId.localeCompare(right.stateId));
}

async function captureEntries(
  host: BackupHost,
  objects: Record<string, Record<string, unknown>>,
): Promise<BackupObjectEntry[]> {
  const out: BackupObjectEntry[] = [];
  for (const id of Object.keys(objects).sort()) {
    const raw = objects[id];
    if (!isRecord(raw)) continue;
    const object = portableObject(raw);
    const state = captureState(await host.getState(id));
    out.push({
      id,
      object,
      ...(state ? { state } : {}),
    });
  }
  return out;
}

async function exactObject(
  host: BackupHost,
  id: string,
): Promise<Record<string, Record<string, unknown>>> {
  const object = await host.getObject(id);
  return object ? { [id]: object } : {};
}

async function scopeObjects(
  host: BackupHost,
  part: "options" | "states" | "server",
  namespace: string,
): Promise<Record<string, Record<string, unknown>>> {
  if (part === "options") {
    const root = await exactObject(host, "ihome.meta.Options");
    const children = await host.listObjects("ihome.meta.Options.*");
    const out: Record<string, Record<string, unknown>> = {};
    for (const [id, object] of Object.entries({ ...root, ...children })) {
      if (isOptionsScopeId(id)) out[id] = object;
    }
    return out;
  }
  if (part === "states") {
    const all = await host.listObjects(`${namespace}.*`);
    const out: Record<string, Record<string, unknown>> = {};
    for (const [id, object] of Object.entries(all)) {
      if (isStateScopeId(id, namespace)) out[id] = object;
    }
    return out;
  }
  const phoneRoot = await exactObject(host, `${namespace}.phone`);
  const phoneChildren = await host.listObjects(`${namespace}.phone.*`);
  const push = await exactObject(host, `${namespace}.info.pushSubscriptions`);
  const out: Record<string, Record<string, unknown>> = {};
  for (const [id, object] of Object.entries({
    ...phoneRoot,
    ...phoneChildren,
    ...push,
  })) {
    if (
      isPhoneScopeId(id, namespace) ||
      isPushSubscriptionId(id, namespace)
    ) {
      out[id] = object;
    }
  }
  return out;
}

function parseDocumentState(state: { val: unknown } | null): unknown {
  if (!state || state.val == null) return null;
  const raw = state.val;
  if (isRecord(raw)) return structuredClone(raw);
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function readDocument(
  host: BackupHost,
  namespace: string,
  name: string,
): Promise<unknown> {
  return parseDocumentState(
    await host.getState(`${namespace}.config.${name}`),
  );
}

async function readDocuments(
  host: BackupHost,
  namespace: string,
  names: readonly string[],
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const name of names) {
    out[name] = await readDocument(host, namespace, name);
  }
  return out;
}

function fileScopesFor(
  part: BackupPart,
  namespace: string,
): string[] {
  if (part === "templates") return templateScopeRoots(namespace);
  return [...(FILE_ROOTS[part] ?? [])];
}

async function collectFiles(
  host: BackupHost,
  part: BackupPart,
  namespace: string,
): Promise<BackupFile[]> {
  const roots = fileScopesFor(part, namespace);
  const paths = new Set<string>();
  for (const root of roots) {
    for (const path of await host.listFiles(root)) paths.add(path);
  }
  const files: BackupFile[] = [];
  for (const path of [...paths].sort()) {
    const content = await host.readFile(path);
    files.push(encodeBackupFile(path, content));
  }
  return files;
}

async function currentScopedFiles(
  host: BackupHost,
  part: BackupPart,
  namespace: string,
): Promise<string[]> {
  const roots = fileScopesFor(part, namespace);
  const paths = new Set<string>();
  for (const root of roots) {
    for (const path of await host.listFiles(root)) paths.add(path);
  }
  return [...paths].sort();
}

function nativePluginsOf(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (entry): entry is Record<string, unknown> =>
        isRecord(entry) && entry.builtin !== true,
    )
    .map((entry) => structuredClone(entry));
}

export async function exportBackup(host: BackupHost): Promise<BackupBundle> {
  const namespace = host.namespace;
  const native = host.getNative();
  const { plugins: rawPlugins, ...serverNative } = native;
  void rawPlugins;

  const uiDocs = await readDocuments(host, namespace, UI_DOCUMENTS);
  const logicDocs = await readDocuments(host, namespace, ["logicList"]);
  const functionDocs = await readDocuments(host, namespace, ["functionList"]);
  const stateDocs = await readDocuments(host, namespace, ["historyList"]);
  const pluginDocs = await readDocuments(host, namespace, ["pluginSettings"]);

  const optionsObjects = await scopeObjects(host, "options", namespace);
  const stateObjects = await scopeObjects(host, "states", namespace);
  const serverObjects = await scopeObjects(host, "server", namespace);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    generatedBy: { adapter: host.adapterVersion },
    source: { namespace },
    sensitive: true,
    parts: {
      ui: {
        documents: uiDocs,
        files: await collectFiles(host, "ui", namespace),
      },
      logic: { documents: logicDocs },
      functions: { documents: functionDocs },
      variables: { names: await captureNameEntries(host) },
      options: { objects: await captureEntries(host, optionsObjects) },
      states: {
        documents: stateDocs,
        objects: await captureEntries(host, stateObjects),
      },
      templates: {
        files: await collectFiles(host, "templates", namespace),
      },
      plugins: {
        documents: pluginDocs,
        nativePlugins: nativePluginsOf(native.plugins),
        files: await collectFiles(host, "plugins", namespace),
      },
      server: {
        native: structuredClone(serverNative),
        objects: await captureEntries(host, serverObjects),
      },
    },
  };
}

function normaliseParts(
  value: unknown,
  allowEmpty: boolean,
): { parts: BackupPart[] } | { problem: string } {
  if (value === undefined) return { parts: [...BACKUP_PARTS] };
  if (!Array.isArray(value)) return { problem: "parts must be an array." };
  if (!allowEmpty && value.length === 0) {
    return { problem: "Select at least one part to restore." };
  }
  const seen = new Set<BackupPart>();
  const parts: BackupPart[] = [];
  for (const raw of value) {
    if (!isBackupPart(raw)) return { problem: `Unknown backup part: ${String(raw)}.` };
    if (seen.has(raw)) return { problem: `Duplicate backup part: ${raw}.` };
    seen.add(raw);
    parts.push(raw);
  }
  return { parts };
}

/** Parse the adapter `backup` message payload. */
export function parseBackupMessage(
  value: unknown,
): { message: BackupMessage } | { problem: string } {
  if (!isRecord(value)) return { problem: "invalid backup command" };
  const action = value.action;
  if (action === "export") return { message: { action: "export" } };
  if (action === "preview" || action === "apply") {
    if (!("backup" in value)) return { problem: `${action} needs a backup.` };
    if (action === "preview") {
      if (value.parts === undefined) {
        return { message: { action: "preview", backup: value.backup } };
      }
      const parsed = normaliseParts(value.parts, true);
      if ("problem" in parsed) return { problem: parsed.problem };
      return {
        message: {
          action: "preview",
          backup: value.backup,
          parts: parsed.parts,
        },
      };
    }
    if (!Array.isArray(value.parts)) {
      return { problem: "apply needs a parts array." };
    }
    const parsed = normaliseParts(value.parts, true);
    if ("problem" in parsed) return { problem: parsed.problem };
    return {
      message: { action: "apply", backup: value.backup, parts: parsed.parts },
    };
  }
  return { problem: `unknown backup action: ${String(action)}` };
}

function mergeRemap(
  target: RemapSummary,
  source: RemapSummary,
): void {
  target.references += source.references;
  target.objects += source.objects;
  target.files += source.files;
  for (const example of source.examples) {
    if (target.examples.length >= 5) break;
    target.examples.push(example);
  }
  target.changed =
    target.references + target.objects + target.files > 0;
}

function walkStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkStrings(item, out);
    return;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      walkStrings(item, out);
    }
  }
}

const STATE_ID_TOKEN =
  /\b(?:[A-Za-z0-9_]+\.\d+|system|ihome\.meta)\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/g;

/** Filter IP addresses, version strings and other dotted noise out of tokens. */
function looksLikeStateId(value: string): boolean {
  const parts = value.split(".");
  if (parts.length < 3) return false;
  const first = parts[0];
  const adapter =
    /^(?:[A-Za-z_][A-Za-z0-9_-]*|\d+_[A-Za-z0-9_-]+)$/.test(first);
  if (first === "system") {
    return parts.slice(2).some((part) => /[A-Za-z_]/.test(part));
  }
  if (first === "ihome" && parts[1] === "meta") {
    return parts[2] === "Options";
  }
  if (!adapter || !/^\d+$/.test(parts[1])) return false;
  return parts.slice(2).some((part) => /[A-Za-z_]/.test(part));
}

function adapterNamespaceOf(id: string): string | null {
  const parts = id.split(".");
  if (parts.length < 2) return null;
  if (!/^[A-Za-z0-9_]+$/.test(parts[0])) return null;
  if (!/^\d+$/.test(parts[1])) return null;
  return `${parts[0]}.${parts[1]}`;
}

function owningPartOf(
  id: string,
  target: string,
): BackupPart | null {
  if (isOptionsScopeId(id)) return "options";
  if (id.startsWith(`${target}.`)) {
    const rest = id.slice(target.length + 1);
    const root = rest.split(".")[0];
    if (root === "config") return null;
    if (root === "Logic") return "logic";
    if (root === "phone") return "server";
    if (root === "info") {
      return id === `${target}.info.pushSubscriptions` ? "server" : null;
    }
    if (root === "system") return null;
    if (["ui", "logic", "functions", "variables", "options", "states", "templates", "plugins", "server"].includes(root)) {
      return null;
    }
    return isStateScopeId(id, target) ? "states" : null;
  }
  return null;
}

async function collectWarnings(
  host: BackupHost,
  bundle: BackupBundle,
  selected: BackupPart[],
  remapped: Map<BackupPart, unknown>,
): Promise<string[]> {
  const target = host.namespace;
  const selectedSet = new Set(selected);
  const available = new Set<string>();

  for (const part of selected) {
    const value = remapped.get(part);
    if (!isRecord(value)) continue;
    const docs = PART_DOCUMENTS[part];
    if (docs && isRecord(value.documents)) {
      for (const name of docs) {
        if (value.documents[name] != null) {
          available.add(`${target}.config.${name}`);
        }
      }
    }
    if (Array.isArray(value.objects)) {
      for (const entry of value.objects) {
        if (isRecord(entry) && typeof entry.id === "string") {
          available.add(entry.id);
        }
      }
    }
  }

  const refs = new Set<string>();
  for (const part of selected) {
    const value = remapped.get(part);
    if (!isRecord(value)) continue;
    const strings: string[] = [];
    if (isRecord(value.documents)) walkStrings(value.documents, strings);
    if (Array.isArray(value.objects)) {
      for (const entry of value.objects) {
        if (isRecord(entry) && isRecord(entry.object)) {
          walkStrings(entry.object.common, strings);
          walkStrings(entry.object.native, strings);
        }
      }
    }
    if (Array.isArray(value.files)) {
      for (const file of value.files) {
        if (
          isRecord(file) &&
          file.encoding === "utf8" &&
          typeof file.data === "string" &&
          typeof file.path === "string" &&
          file.path.toLowerCase().endsWith(".json")
        ) {
          strings.push(file.data);
        }
      }
    }
    for (const text of strings) {
      for (const match of text.matchAll(STATE_ID_TOKEN)) {
        if (looksLikeStateId(match[0])) refs.add(match[0]);
      }
    }
  }

  const missingAdapters = new Map<string, string[]>();
  const missingStates: string[] = [];
  const missingPart: string[] = [];

  for (const part of selected) {
    if (part !== "variables") continue;
    const value = remapped.get(part);
    if (!isRecord(value)) continue;
    for (const entry of backupNameEntries(value)) {
      if (await host.objectExists(entry.stateId)) continue;
      const owner = owningPartOf(entry.stateId, target);
      if (owner && !selectedSet.has(owner)) {
        missingPart.push(
          `Missing state: ${entry.stateId} (part "${owner}" is not selected)`,
        );
      } else {
        missingStates.push(
          `Missing state for iHome name: ${entry.stateId}`,
        );
      }
    }
  }

  for (const ref of [...refs].sort()) {
    if (ref.startsWith("ihome.meta.") && !isOptionsScopeId(ref)) continue;
    if (available.has(ref)) continue;
    if (await host.objectExists(ref)) continue;
    const owner = owningPartOf(ref, target);
    if (owner) {
      if (!selectedSet.has(owner)) {
        missingPart.push(
          `Missing state: ${ref} (part "${owner}" is not selected)`,
        );
      } else {
        missingStates.push(`Missing state: ${ref}`);
      }
      continue;
    }
    const adapter = adapterNamespaceOf(ref);
    if (adapter && adapter !== target) {
      const exists =
        (await host.objectExists(`system.adapter.${adapter}`)) ||
        (await host.objectExists(adapter));
      if (!exists) {
        const list = missingAdapters.get(adapter) ?? [];
        list.push(ref);
        missingAdapters.set(adapter, list);
        continue;
      }
    }
    missingStates.push(`Missing state: ${ref}`);
  }

  const warnings: string[] = [];
  for (const adapter of [...missingAdapters.keys()].sort()) {
    const refsFor = missingAdapters.get(adapter) ?? [];
    warnings.push(
      `Missing adapter: ${adapter} (${refsFor.length} referenced state${refsFor.length === 1 ? "" : "s"})`,
    );
  }
  warnings.push(...missingStates, ...missingPart);
  return warnings;
}

function partBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value ?? null), "utf8");
}

function countDocuments(value: Record<string, unknown>): number {
  if (!isRecord(value.documents)) return 0;
  return Object.values(value.documents).filter((doc) => doc != null).length;
}

function countStates(entries: unknown): number {
  if (!Array.isArray(entries)) return 0;
  return entries.filter(
    (entry) => isRecord(entry) && entry.state !== undefined,
  ).length;
}

function countObjects(value: Record<string, unknown>): number {
  let count = Array.isArray(value.objects) ? value.objects.length : 0;
  if (Array.isArray(value.nativePlugins)) count += value.nativePlugins.length;
  if (Array.isArray(value.names)) count += value.names.length;
  return count;
}

function backupNameEntries(value: Record<string, unknown>): BackupNameEntry[] {
  if (Array.isArray(value.names)) {
    return (value.names as unknown[])
      .filter(
        (entry): entry is BackupNameEntry =>
          isRecord(entry) &&
          typeof entry.stateId === "string" &&
          !!entry.stateId.trim(),
      )
      .map((entry) => structuredClone(entry));
  }
  if (isRecord(value.documents) && isRecord(value.documents.variableList)) {
    const doc = value.documents.variableList;
    const list = Array.isArray(doc.variables) ? doc.variables : [];
    const out: BackupNameEntry[] = [];
    for (const entry of list) {
      if (
        isRecord(entry) &&
        typeof entry.stateId === "string" &&
        entry.stateId.trim() &&
        typeof entry.name === "string" &&
        validVariableName(entry.name) &&
        !reservedVariableName(entry.name)
      ) {
        out.push({
          stateId: entry.stateId,
          variableName: entry.name,
        });
      }
    }
    return out;
  }
  return [];
}

async function applyVariablesPart(
  host: BackupHost,
  value: Record<string, unknown>,
): Promise<void> {
  for (const entry of backupNameEntries(value)) {
    const object = await host.getObject(entry.stateId);
    if (
      !isRecord(object) ||
      (object.type !== undefined && object.type !== "state")
    ) {
      continue;
    }
    const common = isRecord(object.common) ? { ...object.common } : {};
    let custom: Record<string, unknown> = isRecord(common.custom)
      ? { ...common.custom }
      : {};
    if (
      typeof entry.variableName === "string" &&
      validVariableName(entry.variableName) &&
      !reservedVariableName(entry.variableName)
    ) {
      custom = withVariableName(custom, entry.variableName);
    }
    if (
      "smartName" in entry &&
      (entry.smartName === undefined ||
        entry.smartName === false ||
        typeof entry.smartName === "string" ||
        isRecord(entry.smartName))
    ) {
      const iot = isRecord(custom[IOT_CUSTOM_KEY])
        ? { ...(custom[IOT_CUSTOM_KEY] as Record<string, unknown>) }
        : {};
      if (entry.smartName === undefined) delete iot.smartName;
      else iot.smartName = structuredClone(entry.smartName);
      custom[IOT_CUSTOM_KEY] = iot;
    }
    await host.setObject(entry.stateId, {
      type: typeof object.type === "string" ? object.type : "state",
      native: isRecord(object.native) ? object.native : {},
      common: { ...common, custom },
    });
  }
}

async function diffFiles(
  host: BackupHost,
  part: BackupPart,
  namespace: string,
  files: BackupFile[],
  sourceNamespace: string,
): Promise<{ add: number; replace: number; delete: number }> {
  if (part !== "ui" && part !== "templates" && part !== "plugins") {
    return { add: 0, replace: 0, delete: 0 };
  }
  const current = new Set(await currentScopedFiles(host, part, namespace));
  const backup = new Set(
    files.map((file) =>
      part === "templates"
        ? remapTemplatePath(file.path, sourceNamespace, namespace)
        : file.path,
    ),
  );
  let add = 0;
  let replace = 0;
  let del = 0;
  for (const path of backup) {
    if (current.has(path)) replace++;
    else add++;
  }
  for (const path of current) {
    if (!backup.has(path)) del++;
  }
  return { add, replace, delete: del };
}

export async function previewBackup(
  host: BackupHost,
  raw: unknown,
  parts?: BackupPart[],
): Promise<{ ok: true; preview: BackupPreview } | { ok: false; error: string }> {
  const envelope = parseBackupEnvelope(raw);
  if ("problem" in envelope) return { ok: false, error: envelope.problem };
  const bundle = envelope.bundle;
  const selectedResult = normaliseParts(parts, true);
  if ("problem" in selectedResult) {
    return { ok: false, error: selectedResult.problem };
  }
  const selected = selectedResult.parts;
  for (const part of selected) {
    const problem = validateBackupPart(bundle, part);
    if (problem) return { ok: false, error: `${part}: ${problem}` };
  }

  const target = host.namespace;
  const remapped = new Map<BackupPart, unknown>();
  const totalRemap: RemapSummary = {
    changed: false,
    sourceNamespace: bundle.source.namespace,
    targetNamespace: target,
    references: 0,
    objects: 0,
    files: 0,
    examples: [],
  };
  for (const part of selected) {
    const result = remapBackupPart(
      part,
      bundle.parts[part],
      bundle.source.namespace,
      target,
    );
    remapped.set(part, result.value);
    mergeRemap(totalRemap, result.remap);
  }

  const previewParts: BackupPartPreview[] = [];
  for (const part of BACKUP_PARTS) {
    const value = (remapped.get(part) ?? bundle.parts[part]) as Record<
      string,
      unknown
    >;
    const files = Array.isArray(value.files) ? (value.files as BackupFile[]) : [];
    previewParts.push({
      part,
      documents: countDocuments(value),
      objects: countObjects(value),
      states: countStates(value.objects),
      files: files.length,
      bytes: partBytes(value),
      fileChanges: await diffFiles(
        host,
        part,
        target,
        files,
        bundle.source.namespace,
      ),
    });
  }

  const warnings = await collectWarnings(host, bundle, selected, remapped);
  return {
    ok: true,
    preview: {
      version: bundle.version,
      createdAt: bundle.createdAt,
      sourceNamespace: bundle.source.namespace,
      targetNamespace: target,
      sensitive: true,
      parts: previewParts,
      remap: totalRemap,
      warnings,
    },
  };
}

async function writeDocuments(
  host: BackupHost,
  part: BackupPart,
  value: Record<string, unknown>,
  target: string,
): Promise<void> {
  const names = PART_DOCUMENTS[part] ?? [];
  const docs = value.documents;
  if (!isRecord(docs)) return;
  for (const name of names) {
    const doc = docs[name];
    const id = `${target}.config.${name}`;
    await host.ensureStateObject(id, name);
    if (doc == null) {
      await host.setState(id, { val: "", ack: true });
      continue;
    }
    const copy = structuredClone(doc) as Record<string, unknown>;
    if (typeof copy.updatedAt === "number") copy.updatedAt = Date.now();
    await host.setState(id, { val: JSON.stringify(copy), ack: true });
  }
}

async function reconcileFiles(
  host: BackupHost,
  partition: BackupPart,
  value: Record<string, unknown>,
  target: string,
): Promise<void> {
  const files = Array.isArray(value.files) ? (value.files as BackupFile[]) : [];
  const current = await currentScopedFiles(host, partition, target);
  const nextPaths = new Set<string>();
  for (const file of files) {
    nextPaths.add(file.path);
    await host.writeFile(file.path, decodeBackupFile(file));
  }
  for (const path of current) {
    if (!nextPaths.has(path)) await host.deleteFile(path);
  }
}

async function replaceObjectScope(
  host: BackupHost,
  part: "options" | "states" | "server",
  value: Record<string, unknown>,
  target: string,
): Promise<void> {
  const existing = await scopeObjects(host, part, target);
  const entries = Array.isArray(value.objects)
    ? (value.objects as BackupObjectEntry[])
    : [];
  const next = new Map<string, BackupObjectEntry>();
  for (const entry of entries) {
    if (isRecord(entry) && typeof entry.id === "string") {
      next.set(entry.id, entry);
    }
  }
  const stale = Object.keys(existing)
    .filter((id) => !next.has(id))
    .sort((a, b) => {
      const depthA = a.split(".").length;
      const depthB = b.split(".").length;
      return depthB - depthA || b.localeCompare(a);
    });
  for (const id of stale) {
    await host.deleteState(id).catch(() => undefined);
    await host.deleteObject(id);
  }
  for (const id of [...next.keys()].sort()) {
    const entry = next.get(id);
    if (!entry) continue;
    await host.setObject(id, structuredClone(entry.object));
  }
  for (const id of [...next.keys()].sort()) {
    const entry = next.get(id);
    if (!entry) continue;
    if (entry.state) {
      await host.setState(id, {
        val: entry.state.val,
        ack: entry.state.ack === true,
      });
    } else if (entry.object.type === "state") {
      await host.deleteState(id).catch(() => undefined);
    }
  }
}

async function applyPluginsPart(
  host: BackupHost,
  value: Record<string, unknown>,
  target: string,
): Promise<boolean> {
  await reconcileFiles(host, "plugins", value, target);
  await writeDocuments(
    host,
    "plugins",
    {
      documents: value.documents,
    },
    target,
  );
  const current = host.getNative();
  const currentPlugins = Array.isArray(current.plugins)
    ? (current.plugins as unknown[])
    : [];
  const builtins = currentPlugins.filter(
    (entry): entry is Record<string, unknown> =>
      isRecord(entry) &&
      (entry.builtin === true ||
        (typeof entry.id === "string" && BUILTIN_IDS.has(entry.id))),
  );
  const backedUp = Array.isArray(value.nativePlugins)
    ? (value.nativePlugins as Record<string, unknown>[])
    : [];
  const nextPlugins: Record<string, unknown>[] = [];
  const indexById = new Map<string, number>();
  const put = (entry: Record<string, unknown>): void => {
    const id = typeof entry.id === "string" && entry.id ? entry.id : "";
    if (!id) {
      nextPlugins.push(entry);
      return;
    }
    const existing = indexById.get(id);
    if (existing === undefined) {
      indexById.set(id, nextPlugins.length);
      nextPlugins.push(entry);
    } else {
      nextPlugins[existing] = entry;
    }
  };
  for (const entry of builtins) put(structuredClone(entry));
  for (const entry of backedUp) put(structuredClone(entry));
  if (JSON.stringify(nextPlugins) === JSON.stringify(currentPlugins)) {
    return false;
  }
  await host.setNative({ ...current, plugins: nextPlugins });
  return true;
}

async function applyServerPart(
  host: BackupHost,
  value: Record<string, unknown>,
  target: string,
): Promise<void> {
  const current = host.getNative();
  const native = isRecord(value.native) ? structuredClone(value.native) : {};
  const next: Record<string, unknown> = { ...native };
  if (current.plugins !== undefined) {
    next.plugins = structuredClone(current.plugins);
  }
  await host.setNative(next);
  await replaceObjectScope(host, "server", value, target);
}

export async function applyBackup(
  host: BackupHost,
  raw: unknown,
  parts: unknown,
): Promise<BackupReply> {
  if (!Array.isArray(parts)) {
    return { ok: false, error: "parts must be an array.", applied: [] };
  }
  const selection = normaliseParts(parts, false);
  if ("problem" in selection) {
    return { ok: false, error: selection.problem, applied: [] };
  }
  const selected = selection.parts;
  const envelope = parseBackupEnvelope(raw);
  if ("problem" in envelope) {
    return { ok: false, error: envelope.problem, applied: [] };
  }
  const bundle = envelope.bundle;
  for (const part of selected) {
    const problem = validateBackupPart(bundle, part);
    if (problem) {
      return { ok: false, error: `${part}: ${problem}`, applied: [] };
    }
  }

  const target = host.namespace;
  const remapped = new Map<BackupPart, unknown>();
  for (const part of selected) {
    remapped.set(
      part,
      remapBackupPart(part, bundle.parts[part], bundle.source.namespace, target)
        .value,
    );
  }
  const warnings = await collectWarnings(host, bundle, selected, remapped);
  const selectedSet = new Set(selected);
  const applied: BackupPart[] = [];
  let pluginsNativeChanged = false;

  for (const part of BACKUP_PARTS) {
    if (!selectedSet.has(part)) continue;
    // Variable/smartName metadata merges into state objects; apply it after
    // object-scope parts so restored state objects cannot overwrite it.
    if (part === "variables") continue;
    const value = remapped.get(part) as Record<string, unknown>;
    try {
      switch (part) {
        case "ui":
          await writeDocuments(host, "ui", value, target);
          await reconcileFiles(host, "ui", value, target);
          break;
        case "logic":
        case "functions":
        case "states":
          await writeDocuments(host, part, value, target);
          if (part === "states") {
            await replaceObjectScope(host, "states", value, target);
          }
          break;
        case "options":
          await replaceObjectScope(host, "options", value, target);
          break;
        case "templates":
          await reconcileFiles(host, "templates", value, target);
          break;
        case "plugins":
          pluginsNativeChanged = await applyPluginsPart(host, value, target);
          break;
        case "server":
          await applyServerPart(host, value, target);
          break;
      }
      applied.push(part);
    } catch (error) {
      return {
        ok: false,
        error: `${part}: ${messageOf(error)}`,
        applied,
      };
    }
  }
  if (selectedSet.has("variables")) {
    const value = remapped.get("variables") as Record<string, unknown>;
    try {
      await applyVariablesPart(host, value);
      applied.push("variables");
    } catch (error) {
      return {
        ok: false,
        error: `variables: ${messageOf(error)}`,
        applied,
      };
    }
  }

  return {
    ok: true,
    applied,
    warnings,
    restartRequired: selectedSet.has("server") || pluginsNativeChanged,
  };
}
