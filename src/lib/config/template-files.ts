// Template files in the shared space: one `TemplateFile` per template at
// `ihome.meta/templates/<kind>/<id>.json`. The folder is the truth; the file
// format is exactly the export/import format.

import {
  deleteMetaFile,
  listMetaDir,
  readMetaText,
  verifiedWrite,
} from "#lib/config/meta-files.ts";
import {
  TEMPLATE_KINDS,
  parseTemplateFile,
  serializeTemplateFile,
  templateFile,
  type TemplateFile,
  type TemplateKind,
} from "#lib/config/template-file.ts";

const ADAPTER = "ihome.meta";
const DIR = "templates";
const DEFAULT_INSTANCE = "ihome.0";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KINDS = new Set<string>(TEMPLATE_KINDS);

export function validTemplateId(value: unknown): string | undefined {
  const id = typeof value === "string" ? value.trim() : "";
  return ID.test(id) ? id : undefined;
}

export function isTemplateKind(value: unknown): value is TemplateKind {
  return typeof value === "string" && KINDS.has(value);
}

export function templateMetaFolder(
  kind: TemplateKind,
  instance = DEFAULT_INSTANCE,
): string {
  return instance === DEFAULT_INSTANCE
    ? `${DIR}/${kind}`
    : `${DIR}/${instance}/${kind}`;
}

export function templateMetaPath(
  kind: TemplateKind,
  id: string,
  instance = DEFAULT_INSTANCE,
): string {
  return `${templateMetaFolder(kind, instance)}/${id}.json`;
}

/** `templates/device/a.json` → `{kind: "device", id: "a"}`. */
export function parseTemplateMetaPath(
  path: string,
): { kind: TemplateKind; id: string } | null {
  const match = /^templates\/(?:(ihome\.\d+)\/)?([^/]+)\/([^/]+)\.json$/.exec(
    String(path),
  );
  if (!match) return null;
  const [, , kind, id] = match;
  if (!isTemplateKind(kind) || !validTemplateId(id)) return null;
  return { kind, id };
}

/** `a.json` → `a`; anything that is not a valid id file → null. */
export function templateIdFromFile(name: string): string | null {
  const match = /^(.+)\.json$/.exec(String(name));
  return match ? (validTemplateId(match[1]) ?? null) : null;
}

export async function readTemplate(
  kind: TemplateKind,
  id: string,
  instance = DEFAULT_INSTANCE,
): Promise<TemplateFile | null> {
  const text = await readMetaText(
    ADAPTER,
    templateMetaPath(kind, id, instance),
  );
  if (text === null) return null;
  let raw: unknown = text;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = parseTemplateFile(raw);
  if ("problem" in parsed) return null;
  // The folder decides the kind and the id; a copy that kept a foreign kind or
  // another definition id cannot be listed or applied under it.
  if (parsed.file.kind !== kind) return null;
  return {
    ...parsed.file,
    definition: { ...(parsed.file.definition as object), id },
  };
}

export async function writeTemplate(
  kind: TemplateKind,
  id: string,
  file: TemplateFile,
  instance = DEFAULT_INSTANCE,
): Promise<void> {
  if (validTemplateId(id) !== id) {
    throw new Error(`invalid template id: ${id}`);
  }
  await verifiedWrite(
    ADAPTER,
    templateMetaPath(kind, id, instance),
    serializeTemplateFile(file),
  );
}

export async function deleteTemplate(
  kind: TemplateKind,
  id: string,
  instance = DEFAULT_INSTANCE,
): Promise<void> {
  await deleteMetaFile(ADAPTER, templateMetaPath(kind, id, instance));
}

/** Every template file of one kind; corrupt files stay listed with an error. */
export async function listTemplates(
  kind: TemplateKind,
  instance = DEFAULT_INSTANCE,
): Promise<{ id: string; file: TemplateFile | null; error?: string }[]> {
  const entries = await listMetaDir(
    ADAPTER,
    templateMetaFolder(kind, instance),
  );
  const out: { id: string; file: TemplateFile | null; error?: string }[] = [];
  for (const entry of entries) {
    if (entry.isDir) continue;
    const id = templateIdFromFile(entry.name);
    if (!id) continue;
    const file = await readTemplate(kind, id, instance);
    out.push(
      file
        ? { id, file }
        : { id, file: null, error: "The file is not a readable template." },
    );
  }
  return out.sort((a, b) => {
    // Unreadable files sink to the bottom; the rest sort by their name.
    if (!!a.error !== !!b.error) return a.error ? 1 : -1;
    const left = a.file?.definition as { name?: string } | undefined;
    const right = b.file?.definition as { name?: string } | undefined;
    return (
      (left?.name ?? a.id).localeCompare(right?.name ?? b.id) ||
      a.id.localeCompare(b.id)
    );
  });
}

/** Write every definition of one kind and remove the files that are gone. */
export async function syncKind(
  kind: TemplateKind,
  definitions: { id: string }[],
  previousIds: Iterable<string>,
  instance = DEFAULT_INSTANCE,
): Promise<void> {
  const ids = new Set(definitions.map((definition) => definition.id));
  for (const definition of definitions) {
    await writeTemplate(
      kind,
      definition.id,
      templateFile(kind, definition),
      instance,
    );
  }
  for (const id of previousIds) {
    if (!ids.has(id)) await deleteTemplate(kind, id, instance);
  }
}
