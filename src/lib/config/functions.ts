import { checkExpression, checkStatement } from "#logic/expr-code.ts";
import type { FunctionLibrary, FunctionTemplate } from "#lib/types/device.ts";

/** Normalise arbitrary persisted data into a FunctionLibrary; never throws. */
export function migrateFunctionLibrary(raw: unknown): FunctionLibrary {
  let val: any = raw;
  if (val && typeof val === "object" && "val" in val) val = val.val;
  if (typeof val === "string") {
    try {
      val = JSON.parse(val);
    } catch {
      val = null;
    }
  }
  const functions: FunctionTemplate[] = Array.isArray(val?.functions)
    ? val.functions
        .filter(
          (t: any) =>
            t && typeof t.id === "string" && typeof t.code === "string",
        )
        .map((t: any) => ({
          id: t.id,
          name: String(t.name ?? t.id),
          description:
            typeof t.description === "string" ? t.description : undefined,
          mode: t.mode === "statements" ? "statements" : "expression",
          code: t.code,
          ...(t.callable === true ? { callable: true } : {}),
          ...(Array.isArray(t.params) &&
          t.params.every((p: unknown) => typeof p === "string")
            ? { params: t.params as string[] }
            : {}),
          ...(Array.isArray(t.optional) &&
          t.optional.every((p: unknown) => typeof p === "string")
            ? { optional: t.optional as string[] }
            : {}),
          ...(t.defaults &&
          typeof t.defaults === "object" &&
          !Array.isArray(t.defaults) &&
          Object.values(t.defaults).every((v) => typeof v === "string")
            ? { defaults: t.defaults as Record<string, string> }
            : {}),
        }))
    : [];
  return {
    version: val?.version ?? 0,
    updatedAt: val?.updatedAt ?? Date.now(),
    functions,
  };
}

/** The first problem with a function template, or null. */
export function functionTemplateProblem(
  value: FunctionTemplate,
): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "A function template must be an object.";
  }
  const template = value as Partial<FunctionTemplate>;
  if (typeof template.id !== "string" || !template.id.trim()) {
    return "A snippet needs a non-empty id.";
  }
  if (typeof template.name !== "string" || !template.name.trim()) {
    return "A name is required.";
  }
  if (template.mode !== "expression" && template.mode !== "statements") {
    return "mode must be expression or statements.";
  }
  if (typeof template.code !== "string" || !template.code.trim()) {
    return "The code is empty.";
  }
  if (template.callable === true) {
    if (template.params !== undefined && !Array.isArray(template.params)) {
      return "The parameters must be a list.";
    }
    const params = template.params ?? [];
    const seen = new Set<string>();
    for (const param of params) {
      if (typeof param !== "string" || !/^[A-Za-z_$][\w$]*$/.test(param)) {
        return `Each parameter must be a valid name (got "${String(param)}").`;
      }
      if (seen.has(param)) return `Duplicate parameter "${param}".`;
      seen.add(param);
    }
    const optional = template.optional ?? [];
    if (
      !Array.isArray(optional) ||
      optional.some((name) => typeof name !== "string")
    ) {
      return "The optional parameters must be a list.";
    }
    const optionalSet = new Set(optional);
    for (const name of optionalSet) {
      if (!params.includes(name)) {
        return `Optional parameter "${name}" is not in the parameter list.`;
      }
    }
    const defaults = template.defaults;
    if (defaults !== undefined) {
      if (
        !defaults ||
        typeof defaults !== "object" ||
        Array.isArray(defaults)
      ) {
        return "The defaults must be an object.";
      }
      for (const [name, value] of Object.entries(defaults)) {
        if (!optionalSet.has(name)) {
          return `Default "${name}" needs an optional parameter.`;
        }
        if (typeof value !== "string" || !value.trim()) {
          return `The default for "${name}" is empty.`;
        }
        const problem = checkExpression(value);
        if (problem) return `Default for "${name}": ${problem}`;
      }
    }
  }
  return template.mode === "statements"
    ? checkStatement(template.code)
    : checkExpression(template.code);
}
