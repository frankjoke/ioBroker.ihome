import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import {
  variablesFromObjects,
  type GlobalVariable,
  type VariableLibrary,
} from "#lib/config/variables.ts";

export function getVariables(): GlobalVariable[] {
  const objects = (ioBroker.objects as unknown as Map<string, any>) ?? new Map();
  return variablesFromObjects(objects);
}

export function getVariableLibrary(): VariableLibrary {
  return { version: 0, updatedAt: 0, variables: getVariables() };
}
