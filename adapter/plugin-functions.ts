// Callable functions contributed by enabled plugins. Merged into the adapter's
// function library at logic load time; user functions win on name conflicts.

import type { CallableDefinition } from "./logic/function-library";
import type { AdapterPlugin } from "./plugin-ops";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const PARAM_NAME = /^[A-Za-z_$][\w$]*$/;

function parseParams(raw: unknown): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.every((p) => typeof p === "string")) {
    return null;
  }
  const seen = new Set<string>();
  for (const name of raw) {
    if (!PARAM_NAME.test(name) || seen.has(name)) return null;
    seen.add(name);
  }
  return raw as string[];
}

function parseCallable(
  pluginId: string,
  raw: unknown,
  taken: Set<string>,
  log?: (message: string) => void,
): CallableDefinition | null {
  if (!isRecord(raw) || raw.callable !== true) return null;
  const id = text(raw.id) || text(raw.name);
  const name = text(raw.name);
  const code = typeof raw.code === "string" ? raw.code : "";
  const mode =
    raw.mode === "statements"
      ? "statements"
      : raw.mode === "expression"
        ? "expression"
        : null;
  if (!id || !name || !mode || !code.trim()) {
    log?.(`plugin ${pluginId}: skipping invalid function ${id || "(unnamed)"}`);
    return null;
  }
  if (taken.has(name)) {
    log?.(
      `plugin ${pluginId}: function "${name}" conflicts with another function — skipped`,
    );
    return null;
  }
  const params = parseParams(raw.params);
  if (!params) {
    log?.(`plugin ${pluginId}: function "${name}" has invalid parameters`);
    return null;
  }
  const optional = parseParams(raw.optional);
  if (!optional || optional.some((param) => !params.includes(param))) {
    log?.(`plugin ${pluginId}: function "${name}" has invalid optional parameters`);
    return null;
  }
  let defaults: Record<string, string> | undefined;
  if (raw.defaults !== undefined) {
    if (
      !isRecord(raw.defaults) ||
      !Object.values(raw.defaults).every((value) => typeof value === "string")
    ) {
      log?.(`plugin ${pluginId}: function "${name}" has invalid defaults`);
      return null;
    }
    const keys = Object.keys(raw.defaults);
    if (keys.some((key) => !optional.includes(key))) {
      log?.(`plugin ${pluginId}: function "${name}" has invalid defaults`);
      return null;
    }
    defaults = raw.defaults as Record<string, string>;
  }
  taken.add(name);
  return {
    id: `plugin:${pluginId}:${id}`,
    name,
    mode,
    code,
    callable: true,
    params,
    ...(optional.length ? { optional } : {}),
    ...(defaults && Object.keys(defaults).length ? { defaults } : {}),
  };
}

export function collectPluginFunctions(
  plugins: readonly AdapterPlugin[],
  takenNames: Iterable<string> = [],
  log?: (message: string) => void,
): CallableDefinition[] {
  const taken = new Set([...takenNames].map((name) => name.trim()));
  const out: CallableDefinition[] = [];
  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    for (const raw of plugin.contributions?.functions ?? []) {
      const entry = parseCallable(plugin.id, raw, taken, log);
      if (entry) out.push(entry);
    }
  }
  return out;
}

/** Stable value for noticing when a plugin change altered contributed functions. */
export function pluginFunctionSignature(
  plugins: readonly AdapterPlugin[],
): string {
  return JSON.stringify(
    plugins
      .filter((plugin) => plugin.enabled)
      .map((plugin) => ({
        id: plugin.id,
        functions: (plugin.contributions?.functions ?? []).filter(
          (entry) => isRecord(entry) && entry.callable === true,
        ),
      })),
  );
}
