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

import { deleteStateObject } from "#lib/config/state-write.ts";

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
