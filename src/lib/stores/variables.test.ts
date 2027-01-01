import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  objects: new Map<string, any>([
    [
      "ihome.0.Variables.Mode",
      {
        type: "state",
        common: {
          type: "string",
          custom: { ihome: { version: 1, variableName: "ModeName" } },
        },
      },
    ],
    [
      "zigbee.0.lamp.state",
      {
        type: "state",
        common: {
          type: "boolean",
          custom: { "influxdb.0": { enabled: true } },
        },
      },
    ],
  ]),
}));

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: { objects: h.objects },
}));

import * as variablesStore from "#lib/stores/variables.svelte.ts";

describe("variables store after variableList cutover", () => {
  it("derives variables from state object metadata only", () => {
    expect(variablesStore.getVariables()).toEqual([
      expect.objectContaining({
        id: "ihome.0.Variables.Mode",
        name: "ModeName",
        stateId: "ihome.0.Variables.Mode",
        type: "string",
      }),
    ]);
    expect(variablesStore.getVariableLibrary().variables).toEqual(
      variablesStore.getVariables(),
    );
  });

  it("does not expose the legacy variableList API", () => {
    expect("variableListId" in variablesStore).toBe(false);
    expect("getStoredVariableLibrary" in variablesStore).toBe(false);
    expect("upsertVariable" in variablesStore).toBe(false);
    expect("deleteVariable" in variablesStore).toBe(false);
  });
});
