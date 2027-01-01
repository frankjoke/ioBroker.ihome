import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ioBroker: {
    connected: true,
    namespace: "ihome.0",
    objects: { update: vi.fn(), delete: vi.fn() },
    states: { delete: vi.fn() },
    emitAsync: vi.fn(),
    sendTo: vi.fn(),
  },
}));

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({ ioBroker: h.ioBroker }));

import {
  deleteStateObject,
  moveStateSmartName,
  moveStateVariableName,
  writeStateNames,
} from "#lib/config/state-write.ts";

function mockStateObject(object: Record<string, any>) {
  let current = structuredClone(object);
  h.ioBroker.emitAsync.mockImplementation(
    async (event: string, _id: string, next?: Record<string, any>) => {
      if (event === "getObject") return structuredClone(current);
      if (event === "setObject") {
        current = structuredClone(next ?? {});
        return { id: _id, value: current };
      }
      return undefined;
    },
  );
  return () => current;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.ioBroker.connected = true;
});

describe("deleteStateObject", () => {
  it("deletes through the adapter command and drops the cached object and state", async () => {
    h.ioBroker.sendTo.mockResolvedValueOnce({
      ok: true,
      id: "ihome.0.Variables.Test",
    });
    await deleteStateObject("ihome.0.Variables.Test");
    expect(h.ioBroker.sendTo).toHaveBeenCalledWith("ihome.0", "states", {
      action: "delete",
      id: "ihome.0.Variables.Test",
    });
    expect(h.ioBroker.objects.delete).toHaveBeenCalledWith(
      "ihome.0.Variables.Test",
    );
    expect(h.ioBroker.states.delete).toHaveBeenCalledWith(
      "ihome.0.Variables.Test",
    );
  });

  it("surfaces an adapter refusal instead of reporting success", async () => {
    h.ioBroker.sendTo.mockResolvedValueOnce({
      ok: false,
      error: "not a state: ihome.0.Variables.Test",
    });
    await expect(
      deleteStateObject("ihome.0.Variables.Test"),
    ).rejects.toThrow("not a state: ihome.0.Variables.Test");
    expect(h.ioBroker.objects.delete).not.toHaveBeenCalled();
    expect(h.ioBroker.states.delete).not.toHaveBeenCalled();
  });

  it("fails before sending when disconnected", async () => {
    h.ioBroker.connected = false;
    await expect(
      deleteStateObject("ihome.0.Variables.Test"),
    ).rejects.toThrow("Not connected");
    expect(h.ioBroker.sendTo).not.toHaveBeenCalled();
  });
});

describe("writeStateNames", () => {
  it("writes variableName and smartName while preserving other custom keys", async () => {
    const current = mockStateObject({
      _id: "zigbee.0.x.state",
      type: "state",
      common: {
        name: "X",
        type: "boolean",
        custom: {
          "influxdb.0": { enabled: true },
          ihome: {
            version: 1,
            updatedAt: 3,
            overrides: [{ id: "o" }],
          },
          "iot.0": {
            smartName: { de: "Küche", smartType: "LIGHT", byON: "75" },
            keep: 1,
          },
        },
      },
      native: { keep: true },
    });
    await writeStateNames("zigbee.0.x.state", {
      variableName: "Kueche",
      smartName: { language: "de", name: "Kueche Licht", disabled: false },
    });
    const object = current();
    expect(object.common.custom["influxdb.0"]).toEqual({ enabled: true });
    expect(object.common.custom.ihome).toMatchObject({
      version: 1,
      updatedAt: 3,
      variableName: "Kueche",
      overrides: [{ id: "o" }],
    });
    expect(object.common.custom["iot.0"]).toMatchObject({
      smartName: { de: "Kueche Licht", smartType: "LIGHT", byON: "75" },
      keep: 1,
    });
    expect(object.common.name).toBe("X");
    expect(object.native).toEqual({ keep: true });
  });

  it("clears variableName and disables Alexa without dropping other iot keys", async () => {
    const current = mockStateObject({
      _id: "zigbee.0.x.state",
      type: "state",
      common: {
        custom: {
          ihome: { version: 1, updatedAt: 3, variableName: "Kueche" },
          "iot.0": { smartName: { de: "Küche" }, keep: 1 },
        },
      },
      native: {},
    });
    await writeStateNames("zigbee.0.x.state", {
      variableName: "",
      smartName: { language: "de", name: "", disabled: true },
    });
    const custom = current().common.custom;
    expect(custom.ihome).toBeNull();
    expect(custom["iot.0"]).toMatchObject({ smartName: false, keep: 1 });
  });
});

describe("moveStateVariableName", () => {
  it("moves variableName to another state and preserves other metadata", async () => {
    const objects: Record<string, any> = {
      "ihome.0.Variables.Source": {
        type: "state",
        common: {
          custom: {
            ihome: {
              version: 1,
              updatedAt: 3,
              variableName: "Kueche",
              overrides: [{ id: "o" }],
            },
          },
        },
        native: {},
      },
      "zigbee.0.target.state": {
        type: "state",
        common: { custom: { "influxdb.0": { enabled: true } } },
        native: {},
      },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await moveStateVariableName("ihome.0.Variables.Source", "zigbee.0.target.state");
    expect(objects["ihome.0.Variables.Source"].common.custom.ihome).toEqual({
      version: 1,
      updatedAt: 3,
      overrides: [{ id: "o" }],
    });
    expect(objects["zigbee.0.target.state"].common.custom).toEqual({
      "influxdb.0": { enabled: true },
      ihome: { version: 1, variableName: "Kueche" },
    });
  });

  it("refuses when the target already has a variable name", async () => {
    const objects: Record<string, any> = {
      "ihome.0.Variables.Source": {
        type: "state",
        common: {
          custom: { ihome: { version: 1, variableName: "Kueche" } },
        },
      },
      "ihome.0.Variables.Target": {
        type: "state",
        common: {
          custom: { ihome: { version: 1, variableName: "Fluter" } },
        },
      },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string) => {
        if (event === "getObject") return structuredClone(objects[id]);
        return undefined;
      },
    );
    await expect(
      moveStateVariableName(
        "ihome.0.Variables.Source",
        "ihome.0.Variables.Target",
      ),
    ).rejects.toThrow(/already has a variable name/i);
    expect(objects["ihome.0.Variables.Source"].common.custom.ihome.variableName).toBe(
      "Kueche",
    );
  });
});

describe("moveStateSmartName", () => {
  it("moves the whole smartName entry and preserves other metadata", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: {
          custom: {
            "influxdb.0": { enabled: true },
            "iot.0": {
              smartName: {
                de: "Fluter",
                en: "Fluter",
                smartType: "LIGHT",
                byON: "75",
              },
              keep: 1,
            },
          },
        },
        native: {},
      },
      "shelly.0.new": {
        type: "state",
        common: { custom: { "iot.0": { targetKeep: 2 } } },
        native: {},
      },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await moveStateSmartName("shelly.0.old", "shelly.0.new");
    expect(objects["shelly.0.old"].common.custom["iot.0"]).toEqual({ keep: 1 });
    expect(objects["shelly.0.old"].common.custom["influxdb.0"]).toEqual({
      enabled: true,
    });
    expect(objects["shelly.0.new"].common.custom["iot.0"]).toEqual({
      smartName: {
        de: "Fluter",
        en: "Fluter",
        smartType: "LIGHT",
        byON: "75",
      },
      targetKeep: 2,
    });
  });

  it("moves a legacy string smartName intact", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: "Fluter", keep: 1 } } },
      },
      "shelly.0.new": { type: "state", common: { custom: {} } },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await moveStateSmartName("shelly.0.old", "shelly.0.new");
    expect(objects["shelly.0.new"].common.custom["iot.0"].smartName).toBe(
      "Fluter",
    );
    expect(objects["shelly.0.old"].common.custom["iot.0"]).toEqual({ keep: 1 });
  });

  it("refuses a target with a malformed smartName entry", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Fluter" } } } },
      },
      "shelly.0.new": {
        type: "state",
        common: { custom: { "iot.0": { smartName: null } } },
      },
    };
    const setObject = vi.fn();
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string) =>
        event === "getObject" ? structuredClone(objects[id]) : setObject(),
    );
    await expect(
      moveStateSmartName("shelly.0.old", "shelly.0.new"),
    ).rejects.toThrow(/already has an Alexa name/i);
    expect(setObject).not.toHaveBeenCalled();
  });

  it("overwrites a target disabled by iot with smartName false", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Fluter" } } } },
      },
      "shelly.0.new": {
        type: "state",
        common: { custom: { "iot.0": { smartName: false, keep: 2 } } },
      },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await moveStateSmartName("shelly.0.old", "shelly.0.new");
    expect(objects["shelly.0.new"].common.custom["iot.0"]).toEqual({
      smartName: { de: "Fluter" },
      keep: 2,
    });
    expect(objects["shelly.0.old"].common.custom["iot.0"] ?? null).toBeNull();
  });

  it("overwrites an empty-object target smartName", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Fluter" } } } },
      },
      "shelly.0.new": {
        type: "state",
        common: { custom: { "iot.0": { smartName: {} } } },
      },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await moveStateSmartName("shelly.0.old", "shelly.0.new");
    expect(objects["shelly.0.new"].common.custom["iot.0"].smartName).toEqual({
      de: "Fluter",
    });
  });

  it("refuses an active target smartName and makes no write", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Fluter" } } } },
      },
      "shelly.0.new": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Other" } } } },
      },
    };
    const setObject = vi.fn();
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string) =>
        event === "getObject" ? structuredClone(objects[id]) : setObject(),
    );
    await expect(
      moveStateSmartName("shelly.0.old", "shelly.0.new"),
    ).rejects.toThrow(/already has an Alexa name/i);
    expect(setObject).not.toHaveBeenCalled();
  });

  it("refuses a source with only a disabled or empty smartName", async () => {
    for (const smartName of [false, {}, ""]) {
      const objects: Record<string, any> = {
        "shelly.0.old": {
          type: "state",
          common: { custom: { "iot.0": { smartName } } },
        },
        "shelly.0.new": { type: "state", common: { custom: {} } },
      };
      const setObject = vi.fn();
      h.ioBroker.emitAsync.mockImplementation(
        async (event: string, id: string) =>
          event === "getObject" ? structuredClone(objects[id]) : setObject(),
      );
      await expect(
        moveStateSmartName("shelly.0.old", "shelly.0.new"),
      ).rejects.toThrow(/No Alexa name/i);
      expect(setObject).not.toHaveBeenCalled();
    }
  });

  it("rolls back the target when clearing the source fails", async () => {
    const objects: Record<string, any> = {
      "shelly.0.old": {
        type: "state",
        common: { custom: { "iot.0": { smartName: { de: "Fluter" } } } },
      },
      "shelly.0.new": { type: "state", common: { custom: {} } },
    };
    h.ioBroker.emitAsync.mockImplementation(
      async (event: string, id: string, next?: Record<string, any>) => {
        if (event === "getObject") return structuredClone(objects[id]);
        if (event === "setObject") {
          if (id === "shelly.0.old") {
            if (next?.common?.custom?.["iot.0"]?.smartName === undefined) {
              throw new Error("source locked");
            }
          }
          objects[id] = structuredClone(next);
          return { id, value: objects[id] };
        }
        return undefined;
      },
    );
    await expect(
      moveStateSmartName("shelly.0.old", "shelly.0.new"),
    ).rejects.toThrow(/source locked/);
    expect(objects["shelly.0.new"].common.custom["iot.0"] ?? null).toBeNull();
    expect(objects["shelly.0.old"].common.custom["iot.0"].smartName).toEqual({
      de: "Fluter",
    });
  });
});
