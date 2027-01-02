import { untrack } from "svelte";
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import {
  variablesFromObjects,
  type GlobalVariable,
  type VariableLibrary,
} from "#lib/config/variables.ts";

let cachedObjects: Map<string, any> | undefined;
let cachedRevision: number | undefined;
let cachedVariables: GlobalVariable[] = [];

export function getVariables(): GlobalVariable[] {
  const objects = (ioBroker.objects as unknown as Map<string, any>) ?? new Map();
  const revision = (objects as unknown as { revision?: number }).revision;
  if (
    revision !== undefined &&
    cachedObjects === objects &&
    cachedRevision === revision
  ) {
    return cachedVariables;
  }
  cachedObjects = objects;
  cachedRevision = revision;
  cachedVariables = untrack(() => variablesFromObjects(objects));
  return cachedVariables;
}

export function getVariableLibrary(): VariableLibrary {
  return { version: 0, updatedAt: 0, variables: getVariables() };
}
