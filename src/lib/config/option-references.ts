/** Find config/template references to the old ids of an options rename/delete. */

export interface OptionReference {
  instance: string;
  document: string;
  path: string;
  snippet: string;
}

export interface OptionReferenceIO {
  instances: readonly string[];
  readConfig(instance: string, document: string): Promise<unknown>;
  readTemplates(): Promise<{ path: string; text: string }[]>;
  /** Room/function memberships are enum references, warned not rewritten. */
  readEnums?(ids: readonly string[]): Promise<OptionReference[]>;
}

export interface OptionReferenceSearch {
  references: OptionReference[];
  errors: string[];
}

export const OPTION_REFERENCE_DOCUMENTS = [
  "logicList",
  "deviceList",
  "pageList",
  "variableList",
  "historyList",
  "sparkList",
  "overrideList",
  "templateList",
  "templateBundleList",
  "formulaList",
  "functionList",
  "pluginPages",
  "pluginSettings",
  "settings",
] as const;

function message(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

/** A match is bounded by non-identifier characters; a following dot is a group prefix. */
function matches(text: string, id: string): boolean {
  let from = 0;
  for (;;) {
    const at = text.indexOf(id, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : text[at - 1];
    const after = text[at + id.length] ?? "";
    if (!/[A-Za-z0-9_]/.test(before) && !/[A-Za-z0-9_]/.test(after)) {
      return true;
    }
    from = at + 1;
  }
}

function snippet(text: string, id: string): string {
  const at = text.indexOf(id);
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + id.length + 40);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

type VisitString = (path: string, text: string) => void;
type VisitKey = (path: string, key: string) => void;

function walk(value: unknown, path: string, visit: VisitString, key: VisitKey) {
  if (typeof value === "string") {
    visit(path, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      walk(item, `${path}[${index}]`, visit, key),
    );
    return;
  }
  if (value && typeof value === "object") {
    for (const [name, item] of Object.entries(value)) {
      key(path, name);
      walk(item, path ? `${path}.${name}` : name, visit, key);
    }
  }
}

export function referencesInValue(
  instance: string,
  document: string,
  value: unknown,
  oldIds: readonly string[],
): OptionReference[] {
  const ids = [...new Set(oldIds.filter(Boolean))];
  if (!ids.length) return [];

  const references: OptionReference[] = [];
  const seen = new Set<string>();
  const add = (path: string, text: string) => {
    const id = ids.find((candidate) => matches(text, candidate));
    if (!id) return;
    const body = snippet(text, id);
    const key = `${path}\u0000${body}`;
    if (seen.has(key)) return;
    seen.add(key);
    references.push({ instance, document, path, snippet: body });
  };

  walk(
    value,
    "",
    (path, text) => add(path || "(value)", text),
    (path, key) => add(path ? `${path}.${key}` : key, `key: ${key}`),
  );
  return references;
}

export async function findOptionReferences(
  oldIds: readonly string[],
  io: OptionReferenceIO,
): Promise<OptionReferenceSearch> {
  const ids = [...new Set(oldIds.filter(Boolean))];
  const references: OptionReference[] = [];
  const errors: string[] = [];
  if (!ids.length) return { references, errors };

  const seen = new Set<string>();
  const append = (found: OptionReference[]) => {
    for (const reference of found) {
      const key = [
        reference.instance,
        reference.document,
        reference.path,
        reference.snippet,
      ].join("\u0000");
      if (seen.has(key)) continue;
      seen.add(key);
      references.push(reference);
    }
  };

  const tasks: Promise<void>[] = [];
  for (const instance of io.instances) {
    for (const document of OPTION_REFERENCE_DOCUMENTS) {
      tasks.push(
        (async () => {
          try {
            const value = await io.readConfig(instance, document);
            if (value != null) {
              append(referencesInValue(instance, document, value, ids));
            }
          } catch (failure) {
            errors.push(
              `${instance}.config.${document}: ${message(failure)}`,
            );
          }
        })(),
      );
    }
  }
  await Promise.all(tasks);

  try {
    const files = await io.readTemplates();
    for (const file of files) {
      let value: unknown = file.text;
      try {
        value = JSON.parse(file.text);
      } catch {
        // Not JSON: search the raw text.
      }
      append(referencesInValue("", file.path, value, ids));
    }
  } catch (failure) {
    errors.push(`templates: ${message(failure)}`);
  }

  if (io.readEnums) {
    try {
      append(await io.readEnums(ids));
    } catch (failure) {
      errors.push(`rooms/functions: ${message(failure)}`);
    }
  }

  return { references, errors };
}
