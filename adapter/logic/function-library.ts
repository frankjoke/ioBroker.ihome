import { Script, type Context } from "node:vm";
import { wrapExpression } from "./expr-code";

/** The subset of a saved function template the adapter needs. */
export interface CallableDefinition {
  id: string;
  name: string;
  mode: "expression" | "statements";
  code: string;
  callable?: boolean;
  params?: string[];
  optional?: string[];
  defaults?: Record<string, string>;
}

export interface CompiledFunction {
  name: string;
  params: string[];
  call(thisObject: unknown, args: unknown[]): unknown;
}

const PARAM_NAME = /^[A-Za-z_$][\w$]*$/;

type CompiledCallable = (this: unknown, ...args: unknown[]) => unknown;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Compile every callable template into the runtime's vm context. The function
 * wrapper keeps the parameters local; `this` and the sandbox helpers resolve at
 * call time, so a function may call `fn` and read/write through the hooks.
 */
export function compileFunctions(
  templates: readonly CallableDefinition[],
  context: Context,
  filename: (entry: CallableDefinition) => string,
): Map<string, CompiledFunction> {
  const out = new Map<string, CompiledFunction>();
  for (const entry of templates) {
    if (entry.callable !== true) continue;
    const name = String(entry.name ?? "").trim();
    if (!name) throw new Error(`function "${entry.id}": the name is empty`);
    if (entry.mode !== "expression" && entry.mode !== "statements") {
      throw new Error(
        `function "${name}": mode must be expression or statements`,
      );
    }
    if (typeof entry.code !== "string" || !entry.code.trim()) {
      throw new Error(`function "${name}": the code is empty`);
    }
    const params = entry.params ?? [];
    const seen = new Set<string>();
    for (const param of params) {
      if (typeof param !== "string" || !PARAM_NAME.test(param)) {
        throw new Error(
          `function "${name}": parameter "${String(param)}" is not a valid name`,
        );
      }
      if (seen.has(param)) {
        throw new Error(`function "${name}": duplicate parameter "${param}"`);
      }
      seen.add(param);
    }
    const optional = entry.optional ?? [];
    const optionalSet = new Set<string>();
    for (const param of optional) {
      if (typeof param !== "string" || !params.includes(param)) {
        throw new Error(
          `function "${name}": optional parameter "${String(param)}" is not in the parameter list`,
        );
      }
      optionalSet.add(param);
    }
    const defaults = entry.defaults ?? {};
    for (const param of Object.keys(defaults)) {
      if (!optionalSet.has(param)) {
        throw new Error(
          `function "${name}": default for "${param}" needs an optional parameter`,
        );
      }
      if (typeof defaults[param] !== "string" || !defaults[param].trim()) {
        throw new Error(
          `function "${name}": the default for "${param}" is empty`,
        );
      }
    }
    const body =
      entry.mode === "expression"
        ? `return ${wrapExpression(entry.code)};`
        : entry.code;
    const guards = params.flatMap((param) => {
      if (!optionalSet.has(param)) return [];
      const fallback = defaults[param];
      return typeof fallback === "string" && fallback.trim()
        ? [
            `if (${param} === undefined || ${param} === null) ${param} = ${fallback};`,
          ]
        : [];
    });
    const guarded = guards.length ? `${guards.join("\n")}\n${body}` : body;
    let fn: unknown;
    try {
      fn = new Script(`(function (${params.join(", ")}) {\n${guarded}\n})`, {
        filename: filename(entry),
      }).runInContext(context);
    } catch (error) {
      throw new Error(
        `function "${name}": failed to compile: ${message(error)}`,
      );
    }
    if (typeof fn !== "function") {
      throw new Error(
        `function "${name}": the compiled value is not a function`,
      );
    }
    if (out.has(name)) {
      throw new Error(`function "${name}" is defined twice`);
    }
    const callable = fn as CompiledCallable;
    out.set(name, {
      name,
      params,
      call: (thisObject, args) => callable.apply(thisObject, args),
    });
  }
  return out;
}
