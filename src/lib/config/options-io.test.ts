import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ioBroker: {
    connected: true,
    namespace: "ihome.0",
    objects: { delete: vi.fn() },
    states: { delete: vi.fn() },
    emitAsync: vi.fn(),
    emitOnly: vi.fn(),
    sendTo: vi.fn(),
  },
}));

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({ ioBroker: h.ioBroker }));

import { browserOptionStoreIO } from "#lib/config/options-io.ts";

beforeEach(() => {
  vi.clearAllMocks();
  h.ioBroker.connected = true;
});

describe("browserOptionStoreIO.delObject", () => {
  it("deletes through the adapter command and drops the cached row", async () => {
    h.ioBroker.sendTo.mockResolvedValueOnce({
      ok: true,
      id: "ihome.meta.Options.Heizung.NachtSchedule",
    });
    await browserOptionStoreIO.delObject(
      "ihome.meta.Options.Heizung.NachtSchedule",
    );
    expect(h.ioBroker.sendTo).toHaveBeenCalledWith("ihome.0", "options", {
      action: "delete",
      id: "ihome.meta.Options.Heizung.NachtSchedule",
    });
    expect(h.ioBroker.objects.delete).toHaveBeenCalledWith(
      "ihome.meta.Options.Heizung.NachtSchedule",
    );
  });

  it("surfaces an adapter refusal instead of reporting success", async () => {
    h.ioBroker.sendTo.mockResolvedValueOnce({
      ok: false,
      error: "Not part of the shared options tree.",
    });
    await expect(
      browserOptionStoreIO.delObject("0_userdata.0.keep"),
    ).rejects.toThrow("Not part of the shared options tree.");
    expect(h.ioBroker.objects.delete).not.toHaveBeenCalled();
  });
});
