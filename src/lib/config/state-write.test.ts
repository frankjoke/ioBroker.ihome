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

import { deleteStateObject, writeStateNames } from "#lib/config/state-write.ts";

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
