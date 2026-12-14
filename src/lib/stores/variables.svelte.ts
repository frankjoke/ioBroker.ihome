import { configId } from "#lib/config/config-id.ts";
import type {
  GlobalVariable,
  VariableLibrary,
} from "#lib/config/variables.ts";

export const variableListId = (instance: string) =>
  configId("variableList", instance);

const defaultLibrary: VariableLibrary = {
  version: 0,
  updatedAt: Date.now(),
  variables: [],
};

let canonicalLibrary = $state<VariableLibrary>(defaultLibrary);

export function getVariableLibrary() {
  return canonicalLibrary;
}
export function setVariableLibrary(lib: VariableLibrary) {
  canonicalLibrary = lib;
}

export function getVariables(): GlobalVariable[] {
  return canonicalLibrary.variables ?? [];
}

function commit(variables: GlobalVariable[]) {
  canonicalLibrary = {
    version: (canonicalLibrary.version ?? 0) + 1,
    updatedAt: Date.now(),
    variables,
  };
}

export function upsertVariable(v: GlobalVariable) {
  commit(
    getVariables().some((x) => x.id === v.id)
      ? getVariables().map((x) => (x.id === v.id ? v : x))
      : [...getVariables(), v],
  );
}

export function deleteVariable(id: string) {
  commit(getVariables().filter((x) => x.id !== id));
}
