import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { appBaseUrl, appOrigin } from "#lib/config/frame-url.ts";
import { placeholderKeys } from "#lib/config/html-template.ts";
import { getVariables } from "#lib/stores/variables.svelte.ts";
import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";

/**
 * One `{{name}}` value for HTML and frame slots: `{{base}}` / `{{origin}}`,
 * a state variable by name, or a raw dotted state id. A missing value stays
 * `undefined`, so the caller keeps the placeholder visible instead of silently
 * emptying it.
 */
export function placeholderValue(key: string): unknown {
  // Reserved: the web adapter base/origin for this view. Relative in
  // production (works locally and through ioBroker Pro), absolute in dev.
  if (key === "base" || key === "$base") {
    return appBaseUrl({
      dev: import.meta.env.DEV,
      origin: import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
    });
  }
  if (key === "origin" || key === "$origin") {
    return appOrigin({
      dev: import.meta.env.DEV,
      origin: import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
      pageOrigin: globalThis.location?.origin ?? "",
    });
  }
  const variable = getVariables().find((v) => v.name === key);
  if (variable) {
    return variable.stateId
      ? ioBroker.states.get(variable.stateId)?.val
      : undefined;
  }
  return key.includes(".") ? ioBroker.states.get(key)?.val : undefined;
}

/** Subscribe every state a placeholder names, so a raw state id fills in. */
export function subscribePlaceholders(text: string): void {
  for (const key of placeholderKeys(text)) {
    const variable = getVariables().find((v) => v.name === key);
    const id = variable?.stateId ?? (key.includes(".") ? key : "");
    if (id) registerProgramStateId(id);
  }
}
