import { expect, it, vi } from "vitest";

const mock = vi.hoisted(() => {
  const objects = new Map<string, any>();
  const ioBroker = {
    namespace: "ihome.0",
    connected: true,
    objects: {
      get: (id: string) => objects.get(id),
      update: (id: string, object: any) => objects.set(id, object),
    },
    emitAsync: async (event: string, ...args: any[]) => {
      if (event === "getObject") return objects.get(args[0]);
      if (event === "setObject") objects.set(args[0], args[1]);
      return undefined;
    },
    setState: async () => {},
  };
  return { objects, ioBroker };
});

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({ ioBroker: mock.ioBroker }));

import { validateLogicDocument } from "#logic/validate.ts";
import {
  createTemplateStates,
  isGeneratedForBase,
  planDeviceTemplate,
} from "./device-template-apply";
import type { LogicDef } from "#logic/types.ts";

const SOURCE = `({
  itemList: [{ name: "power", type: "boolean", source: "data.power", foreignWriteName: "power" }],
  readRequest() { return { url: "https://x/status" }; },
  writeRequest(v, item) { return { url: "https://x/set?" + item.foreignWriteName + "=" + v }; },
})`;

it("recognises a template-generated machine or action for a base state", () => {
  const machine = (code: string) =>
    ({
      id: "meter",
      name: "Meter",
      kind: "machine",
      states: { Run: { on: [{ on: "poll", do: { code } }] } },
    }) as LogicDef;
  // An HTTP template's header is JSON, without a space after the colon.
  const http = machine(
    'const T = ({});\nconst P = {"baseState":"ihome.0.Devices.PowerMeter","baseUrl":"http://x"};',
  );
  expect(isGeneratedForBase(http, "ihome.0.Devices.PowerMeter")).toBe(true);
  // A state template's header is a literal object.
  const stateCode =
    'const T = ({});\nconst P = { baseState: "ihome.0.Devices.PowerMeter" };';
  const stateMachine = machine(stateCode);
  expect(isGeneratedForBase(stateMachine, "ihome.0.Devices.PowerMeter")).toBe(
    true,
  );
  const stateAction = {
    id: "meter",
    name: "Meter",
    kind: "function",
    mode: "statements",
    expr: { code: stateCode },
  } as LogicDef;
  expect(isGeneratedForBase(stateAction, "ihome.0.Devices.PowerMeter")).toBe(
    true,
  );
  expect(isGeneratedForBase(http, "ihome.0.Other")).toBe(false);
  expect(
    isGeneratedForBase(
      {
        id: "custom",
        name: "Custom",
        kind: "function",
        mode: "statements",
        expr: { code: "set('x', 1);" },
      } as LogicDef,
      "ihome.0.Devices.PowerMeter",
    ),
  ).toBe(false);
});

it("plans states and a valid machine", () => {
  const template = new Function("return (" + SOURCE + ")")();
  const plan = planDeviceTemplate(
    template,
    SOURCE,
    {},
    "ihome.0.Variables.Garten",
    "garden",
    "Garden",
  );
  expect(plan.specs[0].id).toBe("ihome.0.Variables.Garten.power");
  expect(plan.logic.id).toBe("garden");
  expect(
    validateLogicDocument({ version: 3, logics: [plan.logic] }).filter(
      (issue) => issue.severity === "error",
    ),
  ).toEqual([]);
});

it("rejects an invalid template before planning", () => {
  const template = new Function("return (" + SOURCE + ")")();
  const bad = { ...template, itemList: [] };
  expect(() =>
    planDeviceTemplate(
      bad,
      SOURCE,
      {},
      "ihome.0.Variables.Garten",
      "garden",
      "Garden",
    ),
  ).toThrow();
});

it("creates the device container as a channel under folder ancestors", async () => {
  await createTemplateStates([], "ihome.0.Devices.TestDevice");
  expect(mock.objects.get("ihome.0.Devices")?.type).toBe("folder");
  expect(mock.objects.get("ihome.0.Devices.TestDevice")?.type).toBe("channel");
  // Re-applying accepts the existing channel instead of rejecting it.
  await expect(
    createTemplateStates([], "ihome.0.Devices.TestDevice"),
  ).resolves.toBeUndefined();
});

it("rejects a base state outside the adapter namespace", async () => {
  await expect(createTemplateStates([], "0_userdata.0.X")).rejects.toThrow(
    "base state must start with ihome.0.",
  );
});

it("rejects a reserved base folder", async () => {
  await expect(
    createTemplateStates([], "ihome.0.Logic.Device"),
  ).rejects.toThrow("base state may not use the Logic folder");
});

it("aborts when a foreign state would be overwritten", async () => {
  mock.objects.set("0_userdata.0.X", {
    _id: "0_userdata.0.X",
    type: "state",
    common: { type: "string" },
  });
  await expect(
    createTemplateStates(
      [{ id: "0_userdata.0.X", common: { type: "string" } }],
      "ihome.0.Variables.Garten",
    ),
  ).rejects.toThrow("existing foreign states were not overwritten");
});
