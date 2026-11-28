import { deviceTemplateProblem } from "#lib/config/device-templates.ts";
import { formulaTemplateProblem } from "#lib/config/formulas.ts";
import { functionTemplateProblem } from "#lib/config/functions.ts";
import { logicTemplateProblem } from "#lib/config/logic-templates.ts";
import { slugify } from "#lib/config/slug.ts";
import { templateBundleProblem } from "#lib/config/template-bundles.ts";
import { visualTemplateProblem } from "#lib/config/visual-templates.ts";
import { scaleSize } from "#lib/config/size-ops.ts";
import { newId } from "#lib/utils/ids.ts";
import type { Size } from "#lib/types/display.ts";
import type { FunctionTemplate } from "#lib/types/device.ts";

/** Template files before 2 carry sizes in the old coarse module. */
export const TEMPLATE_FILE_VERSION = 2;

export const TEMPLATE_KINDS = [
  "formula",
  "snippet",
  "device",
  "logic",
  "api",
  "bundle",
] as const;

export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export interface TemplateFile {
  format: "ihome-template";
  version: typeof TEMPLATE_FILE_VERSION;
  kind: TemplateKind;
  definition: unknown;
}

export function templateFile(
  kind: TemplateKind,
  definition: unknown,
): TemplateFile {
  return {
    format: "ihome-template",
    version: TEMPLATE_FILE_VERSION,
    kind,
    definition,
  };
}

export function serializeTemplateFile(file: TemplateFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

function definitionProblem(kind: TemplateKind, value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "The template definition must be an object.";
  }
  const id = (value as { id?: unknown }).id;
  if (typeof id !== "string" || !id.trim()) {
    return "The template needs a non-empty id.";
  }
  switch (kind) {
    case "formula":
      return formulaTemplateProblem(value);
    case "snippet":
      return functionTemplateProblem(value as FunctionTemplate);
    case "device":
      return visualTemplateProblem(value, [], id);
    case "logic":
      return logicTemplateProblem(value, [], [], id);
    case "api":
      // Import never executes the source or the conversion strings.
      return deviceTemplateProblem(value, { evaluate: false });
    case "bundle":
      return templateBundleProblem(value, [], [], id, {
        validateApi: false,
        evaluateConversions: false,
      });
  }
}

/** A v1 file stores the coarse module; scale its size to the fine unit once. */
function scaleLegacyDefinition(kind: TemplateKind, value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const clone = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  if (kind === "device" && clone.size) {
    clone.size = scaleSize(clone.size as Size);
  }
  if (kind === "bundle") {
    const device = clone.device as Record<string, unknown> | undefined;
    if (device?.size) device.size = scaleSize(device.size as Size);
  }
  return clone;
}

export function parseTemplateFile(
  raw: unknown,
): { file: TemplateFile } | { problem: string } {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return { problem: "The file is not valid JSON." };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { problem: "The file must contain a template object." };
  }
  const wrapper = value as Record<string, unknown>;
  if (wrapper.format !== "ihome-template") {
    return {
      problem: 'Not an iHome template file (format must be "ihome-template").',
    };
  }
  if (wrapper.version !== 1 && wrapper.version !== TEMPLATE_FILE_VERSION) {
    return {
      problem: `Unsupported template file version: ${String(wrapper.version)}.`,
    };
  }
  if (!TEMPLATE_KINDS.includes(wrapper.kind as TemplateKind)) {
    return { problem: `Unknown template kind: ${String(wrapper.kind)}.` };
  }
  const kind = wrapper.kind as TemplateKind;
  const definition =
    wrapper.version === 1
      ? scaleLegacyDefinition(kind, wrapper.definition)
      : wrapper.definition;
  const problem = definitionProblem(kind, definition);
  if (problem) return { problem };
  return {
    file: {
      format: "ihome-template",
      version: TEMPLATE_FILE_VERSION,
      kind,
      definition,
    },
  };
}

export function prepareTemplateImport(
  kind: TemplateKind,
  definition: unknown,
  takenIds: Iterable<string>,
  name?: string,
): { definition: Record<string, unknown>; id: string; renamed: boolean } {
  const clone = JSON.parse(JSON.stringify(definition)) as Record<
    string,
    unknown
  >;
  const taken = new Set(takenIds);
  const renamed = typeof clone.id === "string" && taken.has(clone.id);
  if (renamed) {
    clone.id = newId();
    if (!name?.trim()) clone.name = `${String(clone.name)} (imported)`;
  }
  const chosen = name?.trim();
  if (chosen) clone.name = chosen;
  if (kind === "device") clone.builtin = false;
  return { definition: clone, id: String(clone.id), renamed };
}

export function templateExport(
  kind: TemplateKind,
  definition: unknown,
): { fileName: string; text: string } {
  const name = (definition as { name?: unknown } | null)?.name;
  const slug = slugify(typeof name === "string" ? name : "") || "template";
  return {
    fileName: `ihome-${kind}-${slug}.json`,
    text: serializeTemplateFile(templateFile(kind, definition)),
  };
}

export function templateGroup(kind: TemplateKind): "code" | "templates" {
  return kind === "formula" || kind === "snippet" ? "code" : "templates";
}
