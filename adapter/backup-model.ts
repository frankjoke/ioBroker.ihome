// Pure backup bundle model: format, validation, scope helpers and namespace
// remapping. No ioBroker or filesystem calls live here; Buffer is only touched
// inside the encoding helpers.

import { reservedVariableName, validVariableName } from "./state-names";

export const BACKUP_FORMAT = "ihome-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_PARTS = [
  "ui",
  "logic",
  "functions",
  "variables",
  "options",
  "states",
  "templates",
  "plugins",
  "server",
] as const;
export type BackupPart = (typeof BACKUP_PARTS)[number];

export const UI_DOCUMENTS = [
  "pageList",
  "overrideList",
  "iconPool",
  "sparkList",
  "settings",
  "pluginPages",
  "userList",
] as const;

export const TEMPLATE_KINDS = [
  "formula",
  "snippet",
  "device",
  "logic",
  "api",
  "bundle",
] as const;

const RESERVED_ROOTS = new Set([
  "config",
  "info",
  "phone",
  "Logic",
  "system",
]);

export interface PortableObject {
  type: string;
  common: Record<string, unknown>;
  native: Record<string, unknown>;
}

export interface BackupObjectEntry {
  id: string;
  object: PortableObject;
  state?: { val: unknown; ack: boolean };
}

export interface BackupNameEntry {
  stateId: string;
  variableName?: string;
  smartName?: unknown;
}

export interface BackupVariablesPart {
  names?: BackupNameEntry[];
  /** Legacy format: the old variableList document. Converted on restore. */
  documents?: Record<string, unknown>;
}

export interface BackupFile {
  path: string;
  encoding: "utf8" | "base64";
  data: string;
}

export interface BackupBundle {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  generatedBy: { adapter: string };
  source: { namespace: string };
  sensitive: true;
  parts: {
    ui: { documents: Record<string, unknown>; files: BackupFile[] };
    logic: { documents: Record<string, unknown> };
    functions: { documents: Record<string, unknown> };
    variables: BackupVariablesPart;
    options: { objects: BackupObjectEntry[] };
    states: { documents: Record<string, unknown>; objects: BackupObjectEntry[] };
    templates: { files: BackupFile[] };
    plugins: {
      documents: Record<string, unknown>;
      nativePlugins: Record<string, unknown>[];
      files: BackupFile[];
    };
    server: {
      native: Record<string, unknown>;
      objects: BackupObjectEntry[];
    };
  };
}

export interface RemapSummary {
  changed: boolean;
  sourceNamespace: string;
  targetNamespace: string;
  references: number;
  objects: number;
  files: number;
  examples: { kind: "reference" | "object" | "file"; before: string; after: string }[];
}

export interface BackupPartPreview {
  part: BackupPart;
  documents: number;
  objects: number;
  states: number;
  files: number;
  bytes: number;
  fileChanges: { add: number; replace: number; delete: number };
}

export interface BackupPreview {
  version: number;
  createdAt: string;
  sourceNamespace: string;
  targetNamespace: string;
  sensitive: true;
  parts: BackupPartPreview[];
  remap: RemapSummary;
  warnings: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function isBackupPart(value: unknown): value is BackupPart {
  return (
    typeof value === "string" && (BACKUP_PARTS as readonly string[]).includes(value)
  );
}

function validFileEntry(entry: unknown): entry is BackupFile {
  return (
    isRecord(entry) &&
    typeof entry.path === "string" &&
    (entry.encoding === "utf8" || entry.encoding === "base64") &&
    typeof entry.data === "string"
  );
}

function validContainerShape(part: BackupPart, value: unknown): string | null {
  if (!isRecord(value)) return `part "${part}" must be an object.`;
  const needDocs = (): boolean | string =>
    isRecord(value.documents) ? true : "documents must be an object.";
  const needFiles = (): boolean | string =>
    Array.isArray(value.files) ? true : "files must be an array.";
  const needObjects = (): boolean | string =>
    Array.isArray(value.objects) ? true : "objects must be an array.";
  switch (part) {
    case "ui": {
      const docs = needDocs();
      if (docs !== true) return `part "ui": ${docs}`;
      const files = needFiles();
      if (files !== true) return `part "ui": ${files}`;
      return null;
    }
    case "logic":
    case "functions": {
      const docs = needDocs();
      if (docs !== true) return `part "${part}": ${docs}`;
      return null;
    }
    case "variables": {
      if (Array.isArray(value.names)) return null;
      if (isRecord(value.documents)) return null;
      return 'part "variables": needs a names array or legacy documents object.';
    }
    case "options": {
      const objects = needObjects();
      if (objects !== true) return `part "options": ${objects}`;
      return null;
    }
    case "states": {
      const docs = needDocs();
      if (docs !== true) return `part "states": ${docs}`;
      const objects = needObjects();
      if (objects !== true) return `part "states": ${objects}`;
      return null;
    }
    case "templates": {
      const files = needFiles();
      if (files !== true) return `part "templates": ${files}`;
      return null;
    }
    case "plugins": {
      const docs = needDocs();
      if (docs !== true) return `part "plugins": ${docs}`;
      if (!Array.isArray(value.nativePlugins)) {
        return "part \"plugins\": nativePlugins must be an array.";
      }
      const files = needFiles();
      if (files !== true) return `part "plugins": ${files}`;
      return null;
    }
    case "server": {
      if (!isRecord(value.native)) {
        return 'part "server": native must be an object.';
      }
      const objects = needObjects();
      if (objects !== true) return `part "server": ${objects}`;
      return null;
    }
  }
}

/** Validate format/version/source/parts container; deep validation is per part. */
export function parseBackupEnvelope(
  raw: unknown,
): { bundle: BackupBundle } | { problem: string } {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return { problem: "The backup is not valid JSON." };
    }
  }
  if (!isRecord(value)) return { problem: "The backup must be a JSON object." };
  if (value.format !== BACKUP_FORMAT) {
    return {
      problem: `Not an iHome backup (format must be "${BACKUP_FORMAT}").`,
    };
  }
  if (value.version !== BACKUP_VERSION) {
    return {
      problem: `Unsupported backup version: ${String(value.version)}.`,
    };
  }
  if (typeof value.createdAt !== "string" || !value.createdAt.trim()) {
    return { problem: "The backup has no createdAt timestamp." };
  }
  if (
    !isRecord(value.generatedBy) ||
    typeof value.generatedBy.adapter !== "string"
  ) {
    return { problem: "The backup has no generatedBy.adapter version." };
  }
  if (
    !isRecord(value.source) ||
    typeof value.source.namespace !== "string" ||
    !/^ihome\.\d+$/.test(value.source.namespace)
  ) {
    return { problem: "The backup has an invalid source namespace." };
  }
  if (value.sensitive !== true) {
    return { problem: "The backup must be marked sensitive." };
  }
  if (!isRecord(value.parts)) {
    return { problem: "The backup has no parts object." };
  }
  for (const key of Object.keys(value.parts)) {
    if (!isBackupPart(key)) return { problem: `Unknown part: ${key}.` };
  }
  for (const part of BACKUP_PARTS) {
    if (!(part in value.parts)) return { problem: `Missing part: ${part}.` };
  }
  return { bundle: structuredClone(value) as unknown as BackupBundle };
}

function safeRelativePath(path: string): string | null {
  if (!path) return "empty path";
  if (path.startsWith("/") || path.includes("\\")) return "must be relative with /";
  if (path.endsWith("/")) return "must name a file";
  for (const segment of path.split("/")) {
    if (!segment || segment === "." || segment === "..") {
      return "contains an empty or unsafe path segment";
    }
  }
  return null;
}

function validBase64(value: string): boolean {
  if (value === "") return true;
  if (value.length % 4 !== 0) return false;
  return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
    value,
  );
}

function validateDocuments(
  documents: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
): string | null {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(documents)) {
    if (!allowedSet.has(key)) {
      return `${label} has an unknown document: ${key}.`;
    }
  }
  for (const [key, value] of Object.entries(documents)) {
    if (value !== null && !isPlainObject(value)) {
      return `${label} document ${key} must be an object or null.`;
    }
  }
  return null;
}

function validateFileEntry(
  entry: unknown,
  allowedPrefixes: readonly string[],
  label: string,
): string | null {
  if (!validFileEntry(entry)) {
    return `${label} has an invalid file entry.`;
  }
  const pathProblem = safeRelativePath(entry.path);
  if (pathProblem) return `${label} file path "${entry.path}" ${pathProblem}.`;
  if (
    allowedPrefixes.length > 0 &&
    !allowedPrefixes.some((prefix) => entry.path.startsWith(prefix))
  ) {
    return `${label} file path "${entry.path}" is outside its scope.`;
  }
  if (entry.encoding === "base64" && !validBase64(entry.data)) {
    return `${label} file "${entry.path}" is not valid base64.`;
  }
  return null;
}

function validateObjectEntry(
  entry: unknown,
  idCheck: (id: string) => boolean,
  label: string,
  scopeName = "its scope",
): string | null {
  if (!isRecord(entry)) return `${label} has an invalid object entry.`;
  if (typeof entry.id !== "string" || !entry.id.trim()) {
    return `${label} object id must be a non-empty string.`;
  }
  if (!idCheck(entry.id)) {
    return `${label} object "${entry.id}" is outside ${scopeName}.`;
  }
  if (!isRecord(entry.object)) {
    return `${label} object "${entry.id}" has no object definition.`;
  }
  if (typeof entry.object.type !== "string" || !entry.object.type) {
    return `${label} object "${entry.id}" has no type.`;
  }
  if (!isRecord(entry.object.common)) {
    return `${label} object "${entry.id}" has no common record.`;
  }
  if (!isRecord(entry.object.native)) {
    return `${label} object "${entry.id}" has no native record.`;
  }
  if (entry.state !== undefined) {
    if (!isRecord(entry.state)) {
      return `${label} object "${entry.id}" has an invalid state.`;
    }
    if (!("val" in entry.state)) {
      return `${label} state "${entry.id}" has no value.`;
    }
    if (typeof entry.state.ack !== "boolean") {
      return `${label} state "${entry.id}" needs a boolean ack.`;
    }
  }
  return null;
}

/** Deep validation of one part against the source namespace in the bundle. */
export function validateBackupPart(
  bundle: BackupBundle,
  part: BackupPart,
): string | null {
  const value = bundle.parts[part];
  const shape = validContainerShape(part, value);
  if (shape) return shape;
  const source = bundle.source.namespace;
  switch (part) {
    case "ui": {
      const docs = validateDocuments(
        (value as BackupBundle["parts"]["ui"]).documents,
        UI_DOCUMENTS,
        "ui",
      );
      if (docs) return docs;
      for (const file of (value as BackupBundle["parts"]["ui"]).files) {
        const problem = validateFileEntry(file, ["icons/"], "ui");
        if (problem) return problem;
      }
      return null;
    }
    case "logic":
    case "functions": {
      const keys: Record<typeof part, readonly string[]> = {
        logic: ["logicList"],
        functions: ["functionList"],
      };
      return validateDocuments(
        (value as { documents: Record<string, unknown> }).documents,
        keys[part],
        part,
      );
    }
    case "variables": {
      const variables = value as BackupVariablesPart;
      if (Array.isArray(variables.names)) {
        for (const [index, entry] of variables.names.entries()) {
          if (!isRecord(entry)) {
            return `variables name ${index + 1}: entry must be an object.`;
          }
          if (typeof entry.stateId !== "string" || !entry.stateId.trim()) {
            return `variables name ${index + 1}: stateId is required.`;
          }
          if (
            entry.variableName !== undefined &&
            (typeof entry.variableName !== "string" ||
              !validVariableName(entry.variableName) ||
              reservedVariableName(entry.variableName))
          ) {
            return `variables name ${index + 1}: variableName must be a valid, non-reserved name.`;
          }
          if (
            entry.smartName !== undefined &&
            entry.smartName !== false &&
            typeof entry.smartName !== "string" &&
            !isPlainObject(entry.smartName)
          ) {
            return `variables name ${index + 1}: smartName must be false, a string or an object.`;
          }
        }
        return null;
      }
      return validateDocuments(
        variables.documents ?? {},
        ["variableList"],
        "variables",
      );
    }
    case "options": {
      for (const entry of (value as BackupBundle["parts"]["options"]).objects) {
        const problem = validateObjectEntry(
          entry,
          isOptionsScopeId,
          "options",
          "ihome.meta.Options",
        );
        if (problem) return problem;
      }
      return null;
    }
    case "states": {
      const states = value as BackupBundle["parts"]["states"];
      // Legacy backups may still carry the retired derived-history document.
      const docs = validateDocuments(states.documents, ["historyList"], "states");
      if (docs) return docs;
      for (const entry of states.objects) {
        const problem = validateObjectEntry(
          entry,
          (id) => isStateScopeId(id, source),
          "states",
        );
        if (problem) return problem;
      }
      return null;
    }
    case "templates": {
      for (const file of (value as BackupBundle["parts"]["templates"]).files) {
        const problem = validateFileEntry(file, ["templates/"], "templates");
        if (problem) return problem;
      }
      return null;
    }
    case "plugins": {
      const plugins = value as BackupBundle["parts"]["plugins"];
      const docs = validateDocuments(
        plugins.documents,
        ["pluginSettings"],
        "plugins",
      );
      if (docs) return docs;
      if (!Array.isArray(plugins.nativePlugins)) {
        return "plugins nativePlugins must be an array.";
      }
      for (const entry of plugins.nativePlugins) {
        if (!isRecord(entry)) {
          return "plugins nativePlugins entries must be objects.";
        }
      }
      for (const file of plugins.files) {
        const problem = validateFileEntry(
          file,
          ["plugins/", "external-access/"],
          "plugins",
        );
        if (problem) return problem;
      }
      return null;
    }
    case "server": {
      const server = value as BackupBundle["parts"]["server"];
      if (!isRecord(server.native)) {
        return "server native must be an object.";
      }
      if ("plugins" in server.native) {
        return "server native must not contain plugins.";
      }
      for (const entry of server.objects) {
        const problem = validateObjectEntry(
          entry,
          (id) => isPhoneScopeId(id, source) || isPushSubscriptionId(id, source),
          "server",
        );
        if (problem) return problem;
      }
      return null;
    }
  }
}

export function isReservedRoot(root: string): boolean {
  return RESERVED_ROOTS.has(root);
}

/** Non-reserved object/state ids owned by one iHome instance. */
export function isStateScopeId(id: string, namespace: string): boolean {
  if (!id.startsWith(`${namespace}.`)) return false;
  const rest = id.slice(namespace.length + 1);
  if (!rest) return false;
  const root = rest.split(".")[0];
  if (!root || isReservedRoot(root)) return false;
  return true;
}

export function isOptionsScopeId(id: string): boolean {
  return id === "ihome.meta.Options" || id.startsWith("ihome.meta.Options.");
}

export function isPhoneScopeId(id: string, namespace: string): boolean {
  return id === `${namespace}.phone` || id.startsWith(`${namespace}.phone.`);
}

export function isPushSubscriptionId(id: string, namespace: string): boolean {
  return id === `${namespace}.info.pushSubscriptions`;
}

/** Template folders for one instance; ihome.0 keeps the unprefixed layout. */
export function templateScopeRoots(namespace: string): string[] {
  return namespace === "ihome.0"
    ? TEMPLATE_KINDS.map((kind) => `templates/${kind}`)
    : [`templates/${namespace}`];
}

export function remapTemplatePath(
  path: string,
  source: string,
  target: string,
): string {
  if (source === target) return path;
  if (source === "ihome.0") {
    if (!path.startsWith("templates/")) return path;
    const rest = path.slice("templates/".length);
    if (rest.startsWith("ihome.")) return path;
    return target === "ihome.0"
      ? path
      : `templates/${target}/${rest}`;
  }
  const prefix = `templates/${source}/`;
  if (!path.startsWith(prefix)) return path;
  const rest = path.slice(prefix.length);
  return target === "ihome.0"
    ? `templates/${rest}`
    : `templates/${target}/${rest}`;
}

function emptyRemap(source: string, target: string): RemapSummary {
  return {
    changed: false,
    sourceNamespace: source,
    targetNamespace: target,
    references: 0,
    objects: 0,
    files: 0,
    examples: [],
  };
}

function addExample(
  remap: RemapSummary,
  kind: RemapSummary["examples"][number]["kind"],
  before: string,
  after: string,
): void {
  if (remap.examples.length >= 5) return;
  remap.examples.push({ kind, before, after });
}

function textSnippet(text: string, needle: string): string {
  if (text.length <= 160) return text;
  const at = Math.max(0, text.indexOf(needle));
  const start = Math.max(0, at - 60);
  const end = Math.min(text.length, at + needle.length + 100);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

function replaceNamespace(
  text: string,
  source: string,
  target: string,
): { text: string; count: number } {
  if (source === target) return { text, count: 0 };
  const needle = `${source}.`;
  const parts = text.split(needle);
  if (parts.length === 1) return { text, count: 0 };
  return {
    text: parts.join(`${target}.`),
    count: parts.length - 1,
  };
}

function remapStrings(
  value: unknown,
  source: string,
  target: string,
  remap: RemapSummary,
): unknown {
  if (typeof value === "string") {
    const replaced = replaceNamespace(value, source, target);
    if (replaced.count > 0) {
      remap.references += replaced.count;
      addExample(
        remap,
        "reference",
        textSnippet(value, `${source}.`),
        textSnippet(replaced.text, `${target}.`),
      );
    }
    return replaced.text;
  }
  if (Array.isArray(value)) {
    return value.map((item) => remapStrings(item, source, target, remap));
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const newKey = replaceNamespace(key, source, target);
      if (newKey.count > 0) {
        remap.references += newKey.count;
        addExample(
          remap,
          "reference",
          textSnippet(key, `${source}.`),
          textSnippet(newKey.text, `${target}.`),
        );
      }
      out[newKey.text] = remapStrings(item, source, target, remap);
    }
    return out;
  }
  return value;
}

function cloneJson<T>(value: T): T {
  // JSON-safe copy: Svelte $state proxies and other non-cloneable objects are
  // valid document inputs here (structuredClone rejects them).
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/** Remap one backup part to the running namespace. */
export function remapBackupPart(
  part: BackupPart,
  value: unknown,
  source: string,
  target: string,
): { value: unknown; remap: RemapSummary } {
  const remap = emptyRemap(source, target);
  if (source === target) {
    return { value: cloneJson(value), remap };
  }
  if (!isRecord(value)) {
    return { value: cloneJson(value), remap };
  }
  const out = cloneJson(value);

  if (part === "options") {
    if (Array.isArray(out.objects)) {
      out.objects = out.objects.map((entry) => {
        if (!isRecord(entry)) return entry;
        return {
          ...entry,
          object: remapStrings(entry.object, source, target, remap),
        };
      });
    }
    remap.changed =
      remap.references + remap.objects + remap.files > 0;
    return { value: out, remap };
  }

  if (isRecord(out.documents)) {
    out.documents = remapStrings(out.documents, source, target, remap);
  }

  if (Array.isArray(out.names)) {
    out.names = out.names.map((entry) => {
      if (!isRecord(entry) || typeof entry.stateId !== "string") return entry;
      const replaced = replaceNamespace(entry.stateId, source, target);
      if (replaced.count === 0) return entry;
      remap.references += replaced.count;
      addExample(
        remap,
        "reference",
        textSnippet(entry.stateId, `${source}.`),
        textSnippet(replaced.text, `${source}.`),
      );
      return { ...entry, stateId: replaced.text };
    });
  }

  if (Array.isArray(out.objects)) {
    out.objects = out.objects.map((entry) => {
      if (!isRecord(entry)) return entry;
      let next = entry;
      if (typeof entry.id === "string") {
        const replaced = replaceNamespace(entry.id, source, target);
        if (replaced.count > 0) {
          remap.objects += 1;
          addExample(remap, "object", entry.id, replaced.text);
          next = { ...next, id: replaced.text };
        }
      }
      if (isRecord(next.object)) {
        next = {
          ...next,
          object: remapStrings(next.object, source, target, remap),
        };
      }
      return next;
    });
  }

  if (Array.isArray(out.nativePlugins)) {
    out.nativePlugins = out.nativePlugins.map((entry) =>
      remapStrings(entry, source, target, remap),
    );
  }

  if (Array.isArray(out.files)) {
    out.files = out.files.map((entry) => {
      if (!isRecord(entry)) return entry;
      let next = entry;
      if (
        part === "templates" &&
        typeof entry.path === "string"
      ) {
        const mapped = remapTemplatePath(entry.path, source, target);
        if (mapped !== entry.path) {
          remap.files += 1;
          addExample(remap, "file", entry.path, mapped);
          next = { ...next, path: mapped };
        }
      }
      if (
        (part === "templates" || part === "plugins") &&
        typeof next.data === "string" &&
        next.encoding === "utf8" &&
        typeof next.path === "string" &&
        next.path.toLowerCase().endsWith(".json")
      ) {
        const replaced = replaceNamespace(next.data, source, target);
        if (replaced.count > 0) {
          remap.references += replaced.count;
          addExample(
            remap,
            "reference",
            textSnippet(next.data, `${source}.`),
            textSnippet(replaced.text, `${target}.`),
          );
          next = { ...next, data: replaced.text };
        }
      }
      return next;
    });
  }

  remap.changed = remap.references + remap.objects + remap.files > 0;
  return { value: out, remap };
}

const TEXT_EXTENSIONS = new Set([
  ".json",
  ".js",
  ".mjs",
  ".cjs",
  ".txt",
  ".md",
  ".conf",
  ".svg",
  ".html",
  ".css",
]);

function isTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot));
}

/** Encode file content as utf8 text or base64 bytes based on its extension. */
export function encodeBackupFile(
  path: string,
  content: string | Uint8Array,
): BackupFile {
  if (isTextPath(path)) {
    let text: string;
    if (typeof content === "string") {
      text = content;
    } else {
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(content);
      } catch {
        throw new Error(`text file is not valid UTF-8: ${path}`);
      }
    }
    return { path, encoding: "utf8", data: text };
  }
  if (typeof content === "string") {
    throw new Error(`binary file content must be bytes: ${path}`);
  }
  return {
    path,
    encoding: "base64",
    data: Buffer.from(content).toString("base64"),
  };
}

export function decodeBackupFile(file: BackupFile): string | Uint8Array {
  if (file.encoding === "utf8") return file.data;
  return new Uint8Array(Buffer.from(file.data, "base64"));
}
