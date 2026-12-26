import { expect, it } from "vitest";
import type { LogicDef } from "#logic/types.ts";
import type { GlobalVariable } from "#lib/config/variables.ts";
import type { Page } from "#lib/types/display.ts";
import { findStateReferences } from "./state-references.ts";

const variables: GlobalVariable[] = [
  { id: "v1", name: "helligkeit", type: "number", stateId: "ihome.0.Logic.Helligkeit" },
  { id: "v2", name: "lamp", type: "boolean", stateId: "zigbee.0.lamp.state" },
];

const logic = (extra: Partial<LogicDef> = {}): LogicDef =>
  ({
    id: "light",
    name: "Light",
    kind: "function",
    inputs: {
      sensor: {
        from: { type: "state", ref: "ihome.0.Logic.Helligkeit", refs: [] },
        kind: "event",
      },
      named: {
        from: { type: "state", ref: "lamp", refs: [] },
        kind: "event",
      },
    },
    output: { scope: "state", ref: "zigbee.0.lamp.state", type: "boolean" },
    expr: { code: 'set("ihome.0.Logic.Helligkeit", 1); get("lamp")' },
    ...extra,
  }) as LogicDef;

const pages: Page[] = [
  {
    id: "home",
    title: "Home",
    groups: [
      {
        id: "g1",
        title: "Living",
        tiles: [
          {
            id: "p1",
            title: "Lamp tile",
            tile: {
              slots: [
                { kind: "value", source: { kind: "state", stateId: "zigbee.0.lamp.state" }, label: "Lamp" },
                { kind: "value", source: "helligkeit", label: "Brightness" },
              ],
              active: { source: "ihome.0.Logic.Helligkeit", op: "truthy" },
            },
          },
        ],
      },
    ],
  },
];

it("finds variables pointing at the state", () => {
  const refs = findStateReferences("ihome.0.Logic.Helligkeit", {
    logics: [],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.variables).toEqual([{ variableId: "v1", name: "helligkeit" }]);
});

it("finds logic inputs, outputs and code refs, resolving variables", () => {
  const refs = findStateReferences("ihome.0.Logic.Helligkeit", {
    logics: [logic(), { ...logic({ id: "sun", kind: "function" }), output: { scope: "logic", type: "number" } }],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.logics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ logicId: "light", role: "input", detail: expect.stringContaining("sensor") }),
      expect.objectContaining({ logicId: "light", role: "write", detail: 'set("ihome.0.Logic.Helligkeit")' }),
    ]),
  );
  expect(refs.logics.some((r) => r.logicId === "light" && r.role === "output")).toBe(false);
});

it("finds output logic states by namespace-prefixed id", () => {
  const machine = logic({
    id: "Dunkelheit",
    kind: "machine",
    states: { Off: {}, On: {} },
    output: { scope: "logic", type: "boolean" },
  });
  const refs = findStateReferences("ihome.0.Logic.Dunkelheit", {
    logics: [machine],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.logics[0]).toMatchObject({ logicId: "Dunkelheit", role: "output" });
});

it("finds machine $var row references", () => {
  const machine = logic({
    id: "m",
    kind: "machine",
    states: {
      Idle: { on: [{ on: "$var.lamp" }] },
    },
    output: { scope: "memory" },
  });
  const refs = findStateReferences("zigbee.0.lamp.state", {
    logics: [machine],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.logics.some((r) => r.role === "state" && r.detail.includes("lamp"))).toBe(true);
});

it("finds tile slot and active references with labels", () => {
  const refs = findStateReferences("zigbee.0.lamp.state", {
    logics: [],
    variables,
    pages,
    namespace: "ihome.0",
  });
  expect(refs.tiles).toEqual([
    expect.objectContaining({
      pageId: "home",
      sectionId: "g1",
      placementId: "p1",
      role: "slot",
      detail: expect.stringContaining("Lamp"),
    }),
  ]);
  const active = findStateReferences("ihome.0.Logic.Helligkeit", {
    logics: [],
    variables,
    pages,
    namespace: "ihome.0",
  });
  expect(active.tiles).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ role: "active", placementId: "p1" }),
      expect.objectContaining({ role: "slot", detail: expect.stringContaining("Brightness") }),
    ]),
  );
});

it("finds state ids named in code literals for dynamic set targets", () => {
  const powerLogs = logic({
    id: "powerLogs",
    name: "powerLogs",
    inputs: {},
    output: { scope: "memory" },
    expr: {
      code: 'const defs = [["washer", "ihome.0.Logic.WashingMachinePowerLog"]];\nfor (const [key, id] of defs) set(id, 1);\nset("ihome.0.Logic.Verbraucher", 1);',
    },
  });
  const refs = findStateReferences("ihome.0.Logic.WashingMachinePowerLog", {
    logics: [powerLogs],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.logics).toEqual([
    expect.objectContaining({
      logicId: "powerLogs",
      name: "powerLogs",
      kind: "function",
      role: "state",
      detail: 'string literal "ihome.0.Logic.WashingMachinePowerLog"',
    }),
  ]);
  // A direct literal set call is still reported once, not twice.
  const direct = findStateReferences("ihome.0.Logic.Verbraucher", {
    logics: [powerLogs],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(direct.logics).toHaveLength(1);
  expect(direct.logics[0]).toMatchObject({ role: "write" });
});

it("ignores pseudo and unrelated references", () => {
  const refs = findStateReferences("zigbee.0.other.state", {
    logics: [logic({ inputs: { x: { from: { type: "state", ref: "$logic.foo" }, kind: "event" } } })],
    variables,
    pages: [],
    namespace: "ihome.0",
  });
  expect(refs.logics).toEqual([]);
});
