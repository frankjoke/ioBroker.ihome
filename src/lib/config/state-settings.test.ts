import { describe, expect, it } from "vitest";
import {
  chartPoints,
  deleteAllPayload,
  deleteRangePayload,
  hasHistoryFeature,
  historyFeatures,
  historyKeys,
  historyCandidates,
  historyRows,
  historyStorageTypeForStateType,
  instanceOf,
  isHistoryAdapter,
  isHistoryCustom,
  isIhomeConfigState,
  newestHistoryTs,
  isSystemInstance,
  keptInstance,
  stateDepth,
  defaultHistoryAdapter,
  restoreSelection,
  stateEntries,
  stateMatches,
  withHistoryStorageType,
} from "./state-settings";
import type { StateEntry } from "./state-settings";
import type { SourceOverride } from "#lib/types/overrides.ts";

const override = (stateId: string): SourceOverride => ({
  id: stateId,
  stateId,
  kind: "repair",
  name: "level",
});

describe("stateEntries", () => {
  it("lists only state objects, sorted, with custom keys and override counts", () => {
    const objects = new Map<string, any>([
      [
        "b",
        {
          type: "state",
          common: {
            name: "Beta",
            role: "level",
            custom: { "history.0": { enabled: true, debounceTime: 0 } },
          },
        },
      ],
      ["a", { type: "state", common: { name: "Alpha", role: "value" } }],
      ["folder", { type: "folder", common: { name: "Folder" } }],
    ]);
    const entries = stateEntries(objects, [override("b")], []);
    expect(entries.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(entries.find((entry) => entry.id === "b")).toMatchObject({
      name: "Beta",
      role: "level",
      instance: "b",
      historyKeys: ["history.0"],
      overrideCount: 1,
    });
  });

  it("includes object variableName in state entries and search", () => {
    const objects = new Map<string, any>([
      [
        "ihome.0.Variables.Mode",
        {
          type: "state",
          common: {
            name: "Mode",
            type: "string",
            custom: { ihome: { version: 1, variableName: "WohnzimmerModus" } },
          },
        },
      ],
    ]);
    const entries = stateEntries(objects, []);
    expect(entries[0].variableName).toBe("WohnzimmerModus");
    expect(stateMatches(entries[0], "wohnzimmer", {})).toBe(true);
    expect(stateMatches(entries[0], "ihome.0", {})).toBe(true);
  });

  it("marks history enabled only when a real history adapter is on", () => {
    const objects = new Map<string, any>([
      [
        "on",
        {
          type: "state",
          common: {
            custom: {
              "history.0": { enabled: true, debounceTime: 0 },
              "influxdb.0": { enabled: false, changesOnly: true },
            },
          },
        },
      ],
      [
        "off",
        {
          type: "state",
          common: { custom: { "history.0": { enabled: false, debounceTime: 0 } } },
        },
      ],
      [
        "other",
        {
          type: "state",
          common: { custom: { "iqontrol.0": { enabled: true } } },
        },
      ],
    ]);
    const entries = stateEntries(objects, [], []);
    expect(entries.find((entry) => entry.id === "on")?.historyEnabled).toBe(
      true,
    );
    expect(entries.find((entry) => entry.id === "off")?.historyEnabled).toBe(
      false,
    );
    expect(entries.find((entry) => entry.id === "other")?.historyEnabled).toBe(
      false,
    );
  });

  it("sorts rows by id, not by the repeated display name", () => {
    const objects = new Map<string, any>([
      [
        "ihome.0.network.WZ_TV.host",
        { type: "state", common: { name: "Host" } },
      ],
      ["ihome.0.network.PC.host", { type: "state", common: { name: "Host" } }],
    ]);
    expect(stateEntries(objects, [], []).map((entry) => entry.id)).toEqual([
      "ihome.0.network.PC.host",
      "ihome.0.network.WZ_TV.host",
    ]);
  });

  it("reads room and function memberships through the parent channel", () => {
    const objects = new Map<string, any>([
      ["0_userdata.0.room.lamp", { type: "state", common: {} }],
    ]);
    const enums = {
      get: (id: string) =>
        id === "0_userdata.0.room"
          ? {
              rooms: [{ _id: "enum.rooms.Kitchen" }],
              functions: [{ _id: "enum.functions.Light" }],
            }
          : null,
    };
    const [entry] = stateEntries(objects, [], [], enums);
    expect(entry.rooms).toEqual(["enum.rooms.Kitchen"]);
    expect(entry.functions).toEqual(["enum.functions.Light"]);
  });

  it("filters by text, badges, role, room and function", () => {
    const entry = {
      id: "0_userdata.0.lamp",
      name: "Lamp",
      variableName: "",
      type: "number",
      role: "level",
      instance: "0_userdata.0",
      historyKeys: ["history.0"],
      historyEnabled: true,
      overrideCount: 1,
      rooms: ["enum.rooms.Kitchen"],
      functions: ["enum.functions.Light"],
    };
    expect(stateMatches(entry, "lam", {})).toBe(true);
    expect(stateMatches(entry, "level", {})).toBe(true);
    expect(stateMatches(entry, "nope", {})).toBe(false);
    expect(stateMatches(entry, "", { history: true })).toBe(true);
    expect(stateMatches(entry, "", { override: true })).toBe(true);
    expect(stateMatches(entry, "", { instance: "0_userdata.0" })).toBe(true);
    expect(stateMatches(entry, "", { instance: "ihome.0" })).toBe(false);
    expect(stateMatches(entry, "", { role: "level" })).toBe(true);
    expect(stateMatches(entry, "", { role: "switch" })).toBe(false);
    expect(stateMatches(entry, "", { room: "enum.rooms.Kitchen" })).toBe(true);
    expect(stateMatches(entry, "", { room: "enum.rooms.Bath" })).toBe(false);
    expect(stateMatches(entry, "", { function: "enum.functions.Light" })).toBe(
      true,
    );
    expect(
      stateMatches(entry, "", { function: "enum.functions.Heating" }),
    ).toBe(false);
    expect(
      stateMatches({ ...entry, overrideCount: 0 }, "", { override: true }),
    ).toBe(false);
  });
});

describe("instances and restore", () => {
  it("drops a remembered instance that no longer exists", () => {
    expect(keptInstance("", [])).toBe("");
    expect(keptInstance("ihome.0", [])).toBe("ihome.0");
    expect(keptInstance("ihome.0", ["ihome.0", "sql.0"])).toBe("ihome.0");
    expect(keptInstance("gone.0", ["ihome.0", "sql.0"])).toBe("");
  });

  it("measures the relative id depth for list indentation", () => {
    expect(stateDepth("ihome.0.test")).toBe(1);
    expect(stateDepth("ihome.0.Devices.MyBattery.avgVoltage")).toBe(3);
    expect(stateDepth("0_userdata.0.example_state")).toBe(1);
    expect(stateDepth("x.y")).toBe(0);
  });

  it("recognises iHome config documents as internal", () => {
    expect(isIhomeConfigState("ihome.0.config.logicList")).toBe(true);
    expect(isIhomeConfigState("ihome.12.config.settings")).toBe(true);
    expect(isIhomeConfigState("ihome.0.Logic.Test")).toBe(false);
    expect(isIhomeConfigState("0_userdata.0.config.x")).toBe(false);
    expect(isIhomeConfigState("ihome.0.configuration.x")).toBe(false);
  });

  it("keeps ioBroker controller instances out of the state list", () => {
    for (const instance of [
      "system.host.x",
      "system.adapter.admin.0",
      "system.certificates",
    ]) {
      expect(isSystemInstance(instance), instance).toBe(true);
    }
    for (const instance of [
      "0_userdata.0",
      "ihome.0",
      "ihome.1",
      "alias.0",
      "zigbee2mqtt.0",
      "admin.0",
      "web.0",
      "sql.0",
      "iqontrol.0",
    ]) {
      expect(isSystemInstance(instance), instance).toBe(false);
    }
  });

  it("groups state ids by adapter instance", () => {
    expect(instanceOf("0_userdata.0.lamp")).toBe("0_userdata.0");
    expect(instanceOf("ihome.0.Variables.x")).toBe("ihome.0");
    expect(instanceOf("system.adapter.history.0.alive")).toBe(
      "system.adapter.history.0",
    );
    expect(instanceOf("system.host.pi.uptime")).toBe("system.host.pi");
    expect(instanceOf("system.certificates")).toBe("system.certificates");
    expect(instanceOf("lonely")).toBe("lonely");
  });

  it("recognises history configs, not other custom entries", () => {
    const custom = {
      "iqontrol.0": { enabled: true },
      "history.0": { enabled: true, debounceTime: 0 },
      "influxdb.0": { enabled: true, changesOnly: false },
      ihome: { overrides: [] },
    };
    expect(isHistoryCustom(custom["iqontrol.0"])).toBe(false);
    expect(historyKeys(custom)).toEqual(["history.0", "influxdb.0"]);
  });

  it("maps a state type to the matching influxdb storage type", () => {
    expect(historyStorageTypeForStateType("number")).toBe("Number");
    expect(historyStorageTypeForStateType("boolean")).toBe("Boolean");
    expect(historyStorageTypeForStateType("string")).toBe("String");
    expect(historyStorageTypeForStateType("mixed")).toBe("");
    expect(historyStorageTypeForStateType(undefined)).toBe("");
  });

  it("fixes a copied influxdb template for the target state type", () => {
    const numeric = {
      enabled: true,
      storageType: "Number",
      changesOnly: false,
    };
    expect(withHistoryStorageType(numeric, "influxdb.0", "string")).toEqual({
      enabled: true,
      storageType: "String",
      changesOnly: false,
    });
    expect(
      withHistoryStorageType({ enabled: true }, "influxdb.0", "boolean"),
    ).toEqual({ enabled: true, storageType: "Boolean" });
    const historyOnly = { enabled: true, debounceTime: 0 };
    expect(withHistoryStorageType(historyOnly, "history.0", "string")).toBe(
      historyOnly,
    );
  });

  it("reads the default history adapter from system.config", () => {
    const config = (value: unknown) =>
      new Map<string, any>([
        ["system.config", { common: { defaultHistory: value } }],
      ]);
    expect(defaultHistoryAdapter(config("history.0"))).toBe("history.0");
    expect(defaultHistoryAdapter(config(""))).toBe("");
    expect(defaultHistoryAdapter(config(4))).toBe("");
    expect(defaultHistoryAdapter(new Map())).toBe("");
  });

  it("puts the default history adapter first", () => {
    const objects = new Map<string, any>([
      ["system.config", { common: { defaultHistory: "influxdb.0" } }],
      [
        "a.0.s",
        {
          common: {
            custom: { "history.0": { enabled: true, debounceTime: 0 } },
          },
        },
      ],
      ["system.adapter.sql.0.alive", {}],
    ]);
    expect(historyCandidates(objects)).toEqual([
      "influxdb.0",
      "history.0",
      "sql.0",
    ]);
  });

  it("restores the remembered state, else a sibling, else the first", () => {
    const row = (id: string): StateEntry => ({
      id,
      name: id,
      variableName: "",
      type: "number",
      role: "value",
      instance: instanceOf(id),
      historyKeys: [],
      historyEnabled: false,
      overrideCount: 0,
      rooms: [],
      functions: [],
    });
    const rows = [
      row("0_userdata.0.a"),
      row("0_userdata.0.room.lamp"),
      row("ihome.0.x"),
    ];
    expect(restoreSelection(rows, "0_userdata.0.a")).toBe("0_userdata.0.a");
    expect(restoreSelection(rows, "0_userdata.0.room.gone")).toBe(
      "0_userdata.0.room.lamp",
    );
    expect(restoreSelection(rows, "gone.0.x")).toBe("0_userdata.0.a");
    expect(restoreSelection(rows, "")).toBe("0_userdata.0.a");
    expect(restoreSelection([], "x")).toBe("");
  });
});

describe("history adapter helpers", () => {
  const reply = {
    supportedFeatures: ["getHistory", "deleteRange", "deleteAll"],
  };

  it("reads supported features", () => {
    expect(historyFeatures(reply)).toEqual([
      "getHistory",
      "deleteRange",
      "deleteAll",
    ]);
    expect(historyFeatures({ supportedFeatures: "nope" })).toEqual([]);
    expect(hasHistoryFeature(reply, "deleteRange")).toBe(true);
    expect(hasHistoryFeature({}, "deleteAll")).toBe(false);
  });

  it("treats getHistory as the baseline of a history adapter", () => {
    const bare = { supportedFeatures: ["deleteRange", "deleteAll"] };
    expect(isHistoryAdapter(bare)).toBe(true);
    expect(isHistoryAdapter({})).toBe(false);
    expect(hasHistoryFeature(bare, "getHistory")).toBe(true);
    expect(hasHistoryFeature({ supportedFeatures: [] }, "getHistory")).toBe(
      true,
    );
    expect(hasHistoryFeature({}, "getHistory")).toBe(false);
  });

  it("builds the standard delete payloads", () => {
    expect(deleteRangePayload("s", 10, 20)).toEqual([
      { id: "s", start: 10, end: 20 },
    ]);
    expect(deleteAllPayload("s")).toEqual({ id: "s" });
  });

  it("turns numeric and boolean history rows into chart points", () => {
    expect(
      chartPoints([
        { ts: 2, val: false },
        { ts: 1, val: 3 },
        { ts: 3, val: "text" },
      ]),
    ).toEqual([
      { ts: 1, val: 3 },
      { ts: 2, val: 0 },
    ]);
  });

  it("keeps every raw row for the table", () => {
    expect(
      historyRows([
        { ts: 2, val: "text" },
        { ts: 1, val: 3 },
        { ts: 3, val: null },
      ]),
    ).toEqual([
      { ts: 1, val: 3 },
      { ts: 2, val: "text" },
      { ts: 3, val: null },
    ]);
  });

  it("keeps the ack flag on history rows", () => {
    expect(
      historyRows([
        { ts: 1, val: 3, ack: false, from: "ihome.0" },
        { ts: 2, val: 4, ack: true, from: "ihome.0" },
      ]),
    ).toEqual([
      { ts: 1, val: 3, ack: false, from: "ihome.0" },
      { ts: 2, val: 4, ack: true, from: "ihome.0" },
    ]);
  });

  it("finds the newest timestamp, including planned values", () => {
    expect(
      newestHistoryTs([
        { ts: 2, val: 1 },
        { ts: 9, val: 0 },
      ]),
    ).toBe(9);
    expect(newestHistoryTs({ result: [{ ts: 6, val: 2 }] })).toBe(6);
    expect(newestHistoryTs([])).toBeUndefined();
  });
});
