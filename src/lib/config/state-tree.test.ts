import { it, expect } from "vitest";
import {
  collectStates,
  applyFilters,
  buildStateTree,
  buildVariableNode,
  collectVisibleLeaves,
  clipboardSearchCandidate,
  ancestorObjects,
  parentName,
  nodeKey,
  firstState,
} from "#lib/config/state-tree.ts";

it("gives a state and a folder with the same path distinct keys", () => {
  const objs = new Map<string, any>([
    ["mqtt.0.f", { _id: "mqtt.0.f", type: "state", common: { name: "F" } }],
    ["mqtt.0.f.s", { _id: "mqtt.0.f.s", type: "state", common: { name: "S" } }],
  ]);
  const tree = buildStateTree(collectStates(objs));
  const adapter = tree.find((n) => n.id === "mqtt.0")!;
  const keys = adapter.children!.map(nodeKey);
  expect(new Set(keys).size).toBe(keys.length);
});

it("resolves the parent name from common.name or the id segment", () => {
  expect(parentName(objects, "hue.0.lamp.on")).toBe("Lamp");
  expect(parentName(objects, "a.0.folder.x")).toBe("folder");
});

const objects = new Map<string, any>([
  [
    "hue.0.lamp.on",
    {
      _id: "hue.0.lamp.on",
      type: "state",
      common: { name: "Lamp", type: "boolean", role: "switch" },
    },
  ],
  [
    "hue.0.lamp.bri",
    {
      _id: "hue.0.lamp.bri",
      type: "state",
      common: { name: "Bright", type: "number", role: "level" },
    },
  ],
  [
    "hue.0.lamp",
    { _id: "hue.0.lamp", type: "channel", common: { name: "Lamp" } },
  ],
  [
    "zigbee.0.temp",
    {
      _id: "zigbee.0.temp",
      type: "state",
      common: { name: "Temp", type: "number", role: "value.temperature" },
    },
  ],
]);

it("collects only state objects", () => {
  expect(collectStates(objects).every((s) => s.obj.type === "state")).toBe(
    true,
  );
  expect(collectStates(objects)).toHaveLength(3);
});
it("filters by function membership", () => {
  const functionsOf = (id: string) =>
    id === "hue.0.lamp.bri" ? ["enum.functions.Licht"] : [];
  expect(
    applyFilters(
      collectStates(objects),
      { functions: ["enum.functions.Licht"] },
      undefined,
      functionsOf,
    ),
  ).toHaveLength(1);
});

it("filters by adapter", () => {
  expect(
    applyFilters(collectStates(objects), { adapter: "hue.0" }),
  ).toHaveLength(2);
});
it("filters by role substring", () => {
  expect(applyFilters(collectStates(objects), { role: "level" })).toHaveLength(
    1,
  );
});
it("filters by type", () => {
  expect(
    applyFilters(collectStates(objects), { type: "boolean" }),
  ).toHaveLength(1);
});
it("filters by text search over id and name", () => {
  expect(
    applyFilters(collectStates(objects), { search: "bright" }),
  ).toHaveLength(1);
});

const searchState = (id: string, name: string) => ({
  id,
  obj: { _id: id, type: "state", common: { name } },
});

it("filters by the state's common.name", () => {
  const states = [
    searchState("x.0.a", "Kitchen humidity"),
    searchState("x.0.b", "Outside"),
  ];
  expect(applyFilters(states, { search: "kitchen" })).toHaveLength(1);
});

it("filters and labels states by custom.ihome.variableName", () => {
  const named = {
    id: "x.0.a",
    obj: {
      _id: "x.0.a",
      type: "state",
      common: {
        name: "Kanal A",
        custom: { ihome: { version: 1, variableName: "Wohnzimmer" } },
      },
    },
  };
  expect(applyFilters([named], { search: "wohnzimmer" })).toHaveLength(1);
  const tree = buildStateTree([named]);
  const adapter = tree.find((node) => node.id === "x.0")!;
  expect(adapter.children?.[0]?.label).toBe("Wohnzimmer");
});

it("filters by an override name", () => {
  const states = [searchState("x.0.a", "Kitchen")];
  expect(
    applyFilters(states, { search: "dewpoint" }, undefined, undefined, (id) =>
      id === "x.0.a" ? ["Dew point"] : [],
    ),
  ).toHaveLength(1);
});

it("keeps a state whose own name and id do not match out of the override search", () => {
  const states = [searchState("x.0.a", "Kitchen")];
  expect(
    applyFilters(states, { search: "dewpoint" }, undefined, undefined, () => [
      "Outside",
    ]),
  ).toHaveLength(0);
});
it("treats empty filter values as no filter", () => {
  expect(
    applyFilters(collectStates(objects), {
      adapter: "",
      room: [],
      type: [],
      role: [],
      search: "",
    }),
  ).toHaveLength(3);
});
it("filters by multiple roles (OR within a field)", () => {
  expect(
    applyFilters(collectStates(objects), { role: ["level", "switch"] }),
  ).toHaveLength(2);
});
it("filters by multiple types", () => {
  expect(
    applyFilters(collectStates(objects), { type: ["boolean", "number"] }),
  ).toHaveLength(3);
});
it("filters by room using the injected resolver", () => {
  const roomsOf = (id: string) =>
    id.startsWith("zigbee") ? ["enum.rooms.living"] : [];
  expect(
    applyFilters(
      collectStates(objects),
      { room: "enum.rooms.living" },
      roomsOf,
    ),
  ).toHaveLength(1);
});
it("collects ancestor objects walking up the id", () => {
  const anc = ancestorObjects(objects, "hue.0.lamp.on");
  expect(anc.map((o: any) => o._id)).toContain("hue.0.lamp");
});
it("finds the first state leaf and the branches leading to it", () => {
  const tree = buildStateTree(collectStates(objects));
  expect(firstState(tree)).toEqual({
    leaf: "hue.0.lamp.bri",
    branches: ["hue.0", "hue.0.lamp"],
  });
  expect(firstState([])).toBeNull();
});
it("collects leaves only under expanded branches, up to the limit", () => {
  const tree = buildStateTree(collectStates(objects));
  const expanded = new Set<string>(["hue.0", "hue.0.lamp"]);
  expect(collectVisibleLeaves(tree, expanded).sort()).toEqual([
    "hue.0.lamp.bri",
    "hue.0.lamp.on",
  ]);
});
it("returns nothing while all branches are collapsed", () => {
  const tree = buildStateTree(collectStates(objects));
  expect(collectVisibleLeaves(tree, new Set())).toEqual([]);
});
it("shows a folder's common.name when it differs from the id part", () => {
  const objs = new Map<string, any>([
    [
      "zigbee.0.deviceA.temp",
      {
        _id: "zigbee.0.deviceA.temp",
        type: "state",
        common: { name: "Temperature", type: "number" },
      },
    ],
    [
      "zigbee.0.deviceA",
      {
        _id: "zigbee.0.deviceA",
        type: "folder",
        common: { name: "Living room" },
      },
    ],
    [
      "zigbee.0.deviceB.temp",
      {
        _id: "zigbee.0.deviceB.temp",
        type: "state",
        common: { name: "Temperature", type: "number" },
      },
    ],
    [
      "zigbee.0.deviceB",
      {
        _id: "zigbee.0.deviceB",
        type: "folder",
        common: { name: "deviceB" },
      },
    ],
    [
      "zigbee.0.deviceC.temp",
      {
        _id: "zigbee.0.deviceC.temp",
        type: "state",
        common: { name: "Temperature", type: "number" },
      },
    ],
    [
      "zigbee.0.deviceC",
      {
        _id: "zigbee.0.deviceC",
        type: "folder",
        common: { name: { en: "Kitchen", de: "Küche" } },
      },
    ],
  ]);
  const tree = buildStateTree(collectStates(objs), objs);
  const adapter = tree.find((node) => node.id === "zigbee.0")!;
  const byId = new Map(adapter.children!.map((node) => [node.id, node]));
  expect(byId.get("zigbee.0.deviceA")).toMatchObject({
    label: "deviceA",
    name: "Living room",
  });
  expect(byId.get("zigbee.0.deviceB")!.name).toBeUndefined();
  expect(byId.get("zigbee.0.deviceC")!.name).toBe("Kitchen");
});

it("resolves a localized name for the label", () => {
  const objs = new Map<string, any>([
    [
      "a.0.x",
      {
        _id: "a.0.x",
        type: "state",
        common: { name: { en: "Lamp", de: "Lampe" } },
      },
    ],
  ]);
  const tree = buildStateTree(collectStates(objs));
  expect(tree[0].children![0].label).toBe("Lamp");
});
it("searches a localized name", () => {
  const objs = new Map<string, any>([
    [
      "a.0.x",
      {
        _id: "a.0.x",
        type: "state",
        common: { name: { en: "Lamp", de: "Lampe" } },
      },
    ],
  ]);
  expect(applyFilters(collectStates(objs), { search: "lampe" })).toHaveLength(
    1,
  );
});
it("builds an adapter-rooted tree with state leaves", () => {
  const tree = buildStateTree(collectStates(objects));
  expect(tree.map((n) => n.id).sort()).toEqual(["hue.0", "zigbee.0"]);
  const hue = tree.find((n) => n.id === "hue.0")!;
  const leaves: string[] = [];
  const walk = (n: any) =>
    n.kind === "state" ? leaves.push(n.id) : n.children?.forEach(walk);
  walk(hue);
  expect(leaves.sort()).toEqual(["hue.0.lamp.bri", "hue.0.lamp.on"]);
});

it("builds the _Variables group from state variables, named as states", () => {
  const objects = new Map<string, any>([
    [
      "0_userdata.0.T",
      {
        _id: "0_userdata.0.T",
        type: "state",
        common: {
          name: "Temp",
          role: "value.temperature",
          unit: "°C",
          write: true,
        },
      },
    ],
  ]);
  const vars = [
    {
      id: "1",
      name: "TestVar",
      stateId: "0_userdata.0.T",
      type: "number",
    },
    { id: "2", name: "LegacyConst", kind: "constant", type: "number", value: "14" },
    {
      id: "3",
      name: "Missing",
      stateId: "0_userdata.0.X",
      type: "boolean",
    },
  ] as any;
  const node = buildVariableNode(vars, objects)!;
  expect(node.id).toBe("_Variables");
  expect(node.label).toBe("_Variables");
  // the name is the state name; a missing state is synthesized read-only;
  // legacy constant entries without a state are ignored.
  expect(node.children!.map((n) => [n.id, n.label, n.obj?._id])).toEqual([
    ["Missing", "Missing", "0_userdata.0.X"],
    ["TestVar", "TestVar", "0_userdata.0.T"],
  ]);
  expect(node.children![1].obj.common.write).toBe(true);
  expect(node.children![0].obj.common.write).toBe(false);
  expect(buildVariableNode([], objects)).toBeNull();
  expect(
    buildVariableNode(
      vars.filter((v: any) => v.kind === "constant"),
      objects,
    ),
  ).toBeNull();
});

it("sanitizes clipboard text for the picker search", () => {
  expect(clipboardSearchCandidate("  zigbee.0.temp  ")).toBe("zigbee.0.temp");
  expect(clipboardSearchCandidate("")).toBeNull();
  expect(clipboardSearchCandidate("one\ntwo")).toBeNull();
  expect(clipboardSearchCandidate(null)).toBeNull();
  expect(clipboardSearchCandidate("x".repeat(201))).toBeNull();
});

it("fetches a variable leaf's value from the real state behind it", () => {
  const tree = [
    {
      id: "_Variables",
      label: "_Variables",
      kind: "adapter" as const,
      children: [
        {
          id: "TestVar",
          label: "TestVar",
          kind: "state" as const,
          obj: { _id: "0_userdata.0.T" },
        },
      ],
    },
  ];
  expect(collectVisibleLeaves(tree, new Set(["_Variables"]))).toEqual([
    "0_userdata.0.T",
  ]);
});
