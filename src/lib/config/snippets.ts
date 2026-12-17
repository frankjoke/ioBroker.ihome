import type { FormulaTemplate, FunctionTemplate } from "#lib/types/device.ts";
import { BUILTIN_FORMULAS, SEED_TEMPLATES } from "./formulas";
import { BUILTIN_FUNCTIONS } from "./function-presets";
import type { Sourced } from "./plugin-contributions";

export type SnippetMode = "expression" | "statements" | "both";

/** A picker entry; plugin entries show their owner in `name` but call the raw
 *  function name. */
export interface LibraryChoice extends FunctionTemplate {
  callName?: string;
}

/** Built-ins first, then user snippets, filtered by the field's mode. */
export function snippetChoices(
  user: FunctionTemplate[],
  mode: SnippetMode,
): FunctionTemplate[] {
  const all = [...BUILTIN_FUNCTIONS, ...user];
  return mode === "both" ? all : all.filter((entry) => entry.mode === mode);
}

/**
 * A formula is an expression snippet for formula fields. Its notes, precision
 * and unit become the description; “Formula fields only” is the soft warning.
 */
function formulaSnippet(formula: FormulaTemplate): FunctionTemplate {
  const meta = [
    formula.precision !== undefined
      ? `Precision ${formula.precision}.`
      : undefined,
    formula.unit ? `Unit ${formula.unit}.` : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    id: `formula-${formula.id}`,
    name: formula.name,
    description: [formula.notes, meta, "Formula fields only."]
      .filter(Boolean)
      .join(" "),
    mode: "expression",
    code: formula.expr,
  };
}

/**
 * One list for the code-field picker: callables (inserted as `fn(...)`) and
 * snippets/formulas (inserted as raw code). Callables ignore the field mode —
 * a call is an expression in both — while snippets keep the mode filter.
 *
 * Snippet codes are deduplicated: a migrated formula snippet wins over the
 * built-in formula with the same expression. Callables are not deduplicated by
 * code, because a call and a raw expression are different insertions.
 */
export function libraryChoices(
  functions: FunctionTemplate[],
  mode: SnippetMode,
  pluginFunctions: Sourced<FunctionTemplate>[] = [],
  pluginFormulas: Sourced<FormulaTemplate>[] = [],
  allowFunctions = false,
): LibraryChoice[] {
  const modeOk = (entry: FunctionTemplate) =>
    mode === "both" || entry.mode === mode;
  const out: LibraryChoice[] = [];
  const snippetCodes = new Set<string>();
  const addSnippet = (entry: FunctionTemplate) => {
    const code = String(entry.code ?? "").trim();
    if (!code || snippetCodes.has(code)) return;
    snippetCodes.add(code);
    out.push(entry);
  };

  for (const entry of [...BUILTIN_FUNCTIONS, ...functions]) {
    if (entry.callable === true) {
      if (allowFunctions) out.push(entry);
    } else if (modeOk(entry)) {
      addSnippet(entry);
    }
  }
  for (const source of pluginFunctions) {
    const entry: LibraryChoice = {
      ...source.value,
      id: source.key,
      name: `${source.value.name} — ${source.plugin.name}`,
      callName: source.value.name,
    };
    if (entry.callable === true) {
      if (allowFunctions) out.push(entry);
    } else if (modeOk(entry)) {
      addSnippet(entry);
    }
  }
  if (mode !== "statements") {
    for (const formula of [...SEED_TEMPLATES, ...BUILTIN_FORMULAS]) {
      if (String(formula.expr ?? "").trim())
        addSnippet(formulaSnippet(formula));
    }
    for (const source of pluginFormulas) {
      if (!String(source.value.expr ?? "").trim()) continue;
      addSnippet({
        ...formulaSnippet(source.value),
        id: source.key,
        name: `${source.value.name} — ${source.plugin.name}`,
      });
    }
  }
  return out;
}

/** The snippet-only subset, kept for the generic snippet picker. */
export function codeTemplateChoices(
  functions: FunctionTemplate[],
  mode: SnippetMode,
  pluginFunctions: Sourced<FunctionTemplate>[] = [],
  pluginFormulas: Sourced<FormulaTemplate>[] = [],
): LibraryChoice[] {
  return libraryChoices(
    functions,
    mode,
    pluginFunctions,
    pluginFormulas,
    false,
  );
}
