import { expect, it, vi } from "vitest";

it("initializes the iPlugin fallback storage with the SPA defaults", async () => {
  vi.stubGlobal("document", {
    readyState: "complete",
    visibilityState: "visible",
  });
  const { initAppStorage } = await import("./tools.svelte.js");
  const storage = initAppStorage();
  expect(storage.namespace).toBe("ihome.0");
  expect(storage.hostPort).toBe("");
  expect(storage.pinCache).toEqual({});
  expect(storage.cloudHost).toBe("iobroker.pro");
});
