import type { FormulaTemplate, FunctionTemplate } from "#lib/types/device.ts";
import { BUILTIN_FUNCTIONS } from "./function-presets";
import type { Sourced } from "./plugin-contributions";

export type SnippetMode = "expression" | "statements" | "both";

/** Built-ins first, then user snippets, filtered by the field's mode. */
export function snippetChoices(
  user: FunctionTemplate[],
  mode: SnippetMode,
): FunctionTemplate[] {
  const all = [...BUILTIN_FUNCTIONS, ...user];
  return mode === "both" ? all : all.filter((entry) => entry.mode === mode);
}

/** Snippets plus the saved formula code templates, which are expressions. */
/**
 * One list for the code-field picker: callables (inserted as `fn(...)`) and
 * snippets/formulas (inserted as raw code). Callables ignore the field mode —
 * a call is an expression in both — while snippets keep the mode filter.
 */
export function libraryChoices(
  functions: FunctionTemplate[],
  formulas: FormulaTemplate[],
  mode: SnippetMode,
  pluginFunctions: Sourced<FunctionTemplate>[] = [],
  pluginFormulas: Sourced<FormulaTemplate>[] = [],
  allowFunctions = false,
): FunctionTemplate[] {
  const modeOk = (entry: FunctionTemplate) =>
    mode === "both" || entry.mode === mode;
  const out: FunctionTemplate[] = [];
  for (const entry of [...BUILTIN_FUNCTIONS, ...functions]) {
    if (entry.callable === true) {
      if (allowFunctions) out.push(entry);
    } else if (modeOk(entry)) {
      out.push(entry);
    }
  }
  for (const source of pluginFunctions) {
    const entry = {
      ...source.value,
      id: source.key,
      name: `${source.value.name} — ${source.plugin.name}`,
    };
    if (entry.callable === true) {
      if (allowFunctions) out.push(entry);
    } else if (modeOk(entry)) {
      out.push(entry);
    }
  }
  if (mode !== "statements") {
    for (const formula of formulas) {
      if (!String(formula.expr ?? "").trim()) continue;
      out.push({
        id: `formula:${formula.id}`,
        name: `Formula: ${formula.name}`,
        description: formula.notes,
        mode: "expression",
        code: formula.expr,
      });
    }
    for (const source of pluginFormulas) {
      if (!String(source.value.expr ?? "").trim()) continue;
      out.push({
        id: source.key,
        name: `Formula: ${source.value.name} — ${source.plugin.name}`,
        description: source.value.notes,
        mode: "expression",
        code: source.value.expr,
      });
    }
  }
  return out;
}

/** The snippet-only subset, kept for the generic snippet picker. */
export function codeTemplateChoices(
  functions: FunctionTemplate[],
  formulas: FormulaTemplate[],
  mode: SnippetMode,
  pluginFunctions: Sourced<FunctionTemplate>[] = [],
  pluginFormulas: Sourced<FormulaTemplate>[] = [],
): FunctionTemplate[] {
  return libraryChoices(
    functions,
    formulas,
    mode,
    pluginFunctions,
    pluginFormulas,
    false,
  );
}
