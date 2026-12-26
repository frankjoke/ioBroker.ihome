import { expect, it, vi } from "vitest";

// tools.svelte.js reads `document` at import time (getVisibility).
vi.stubGlobal("document", {
  readyState: "complete",
  visibilityState: "visible",
});
const { RECONNECT_AFTER_HIDDEN_MS } = await import("#lib/tools.svelte.js");

it("reconnects after five minutes hidden", () => {
  expect(RECONNECT_AFTER_HIDDEN_MS).toBe(5 * 60_000);
});
