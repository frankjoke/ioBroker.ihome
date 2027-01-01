import { variableNameOf } from "#adapter/state-names.ts";
import { reservedName, validName } from "#lib/config/variables.ts";

/** Inline validation for a state's iHome variableName. Empty clears the name. */
export function variableNameProblem(
  name: string,
  stateId: string,
  objects: Iterable<[string, any]>,
  ignoreStateId = "",
): string | null {
  const text = String(name ?? "").trim();
  if (!text) return null;
  if (!validName(text)) {
    return "Names may only use letters, digits and underscores (at least one letter or digit).";
  }
  if (reservedName(text)) {
    return `“${text}” is reserved by expressions or tile fields; choose another name.`;
  }
  const lower = text.toLowerCase();
  for (const [id, object] of objects) {
    if (id === stateId || id === ignoreStateId) continue;
    if (variableNameOf(object).toLowerCase() === lower) {
      return `The name “${text}” is already used by ${id}.`;
    }
  }
  return null;
}

/** The active iot adapter language for smartName editing. */
export function iotLanguageOf(objects: Map<string, any>): string {
  const language = objects.get("system.adapter.iot.0")?.native?.language;
  return typeof language === "string" && language.trim()
    ? language.trim()
    : "de";
}

/** Editing an Alexa name re-enables it; clearing the text keeps the toggle. */
export function alexaDisabledAfterInput(
  disabled: boolean,
  name: string,
): boolean {
  return String(name ?? "").trim() ? false : disabled;
}
