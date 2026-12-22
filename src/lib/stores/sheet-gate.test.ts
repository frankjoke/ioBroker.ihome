import { beforeEach, expect, it, vi } from "vitest";

let canConfigure = true;
let gateNeeded = false;

beforeEach(() => {
  vi.resetModules();
  canConfigure = true;
  gateNeeded = false;
  vi.doMock("#lib/config/users.ts", () => ({
    canConfigure: () => canConfigure,
  }));
  vi.doMock("#lib/config/access.svelte.ts", () => ({
    configGateNeeded: () => gateNeeded,
    getActiveUser: () => (canConfigure ? { name: "admin", role: "admin" } : null),
  }));
});

async function gate() {
  return import("#lib/stores/sheet.svelte.ts");
}

it("opens the sheet directly when no config PIN is required", async () => {
  const { openSheetGated, isPinAsked, sheet } = await gate();
  openSheetGated();
  expect(sheet.open).toBe(true);
  expect(isPinAsked()).toBe(false);
});

it("asks before opening the sheet when a config PIN is required", async () => {
  gateNeeded = true;
  const { openSheetGated, isPinAsked, pinAskTitle, resolvePinAsk, sheet } =
    await gate();
  openSheetGated();
  expect(sheet.open).toBe(false);
  expect(isPinAsked()).toBe(true);
  expect(pinAskTitle()).toBe("Enter PIN for the layout editor");

  resolvePinAsk(true);
  expect(sheet.open).toBe(true);
  expect(isPinAsked()).toBe(false);
});

it("runs a gated action after the PIN and only once", async () => {
  gateNeeded = true;
  let calls = 0;
  const { isPinAsked, pinAskTitle, resolvePinAsk, runSheetGated } =
    await gate();
  runSheetGated(() => calls++, "Enter PIN to delete the tile");
  expect(calls).toBe(0);
  expect(isPinAsked()).toBe(true);
  expect(pinAskTitle()).toBe("Enter PIN to delete the tile");

  resolvePinAsk(true);
  expect(calls).toBe(1);
  resolvePinAsk(true);
  expect(calls).toBe(1);
});

it("drops a gated action when the ask is cancelled", async () => {
  gateNeeded = true;
  let calls = 0;
  const { isPinAsked, resolvePinAsk, runSheetGated } = await gate();
  runSheetGated(() => calls++);
  resolvePinAsk(false);
  expect(calls).toBe(0);
  expect(isPinAsked()).toBe(false);
});

it("runs a gated action directly once the config is unlocked", async () => {
  gateNeeded = false;
  let calls = 0;
  const { isPinAsked, runSheetGated } = await gate();
  runSheetGated(() => calls++);
  expect(calls).toBe(1);
  expect(isPinAsked()).toBe(false);
});

it("does nothing without the config role", async () => {
  canConfigure = false;
  gateNeeded = true;
  let calls = 0;
  const { isPinAsked, runSheetGated } = await gate();
  runSheetGated(() => calls++);
  expect(calls).toBe(0);
  expect(isPinAsked()).toBe(false);
});

it("opens the sheet with a pending add-tile target", async () => {
  const { openSheetForNewTile, sheet } = await gate();
  openSheetForNewTile({ pageId: "p", sectionId: "s", at: 2 });
  expect(sheet.open).toBe(true);
  expect(sheet.addTileAt).toEqual({ pageId: "p", sectionId: "s", at: 2 });
});

it("drops the pending add-tile target when the ask is cancelled", async () => {
  gateNeeded = true;
  const { isPinAsked, openSheetForNewTile, resolvePinAsk, sheet } =
    await gate();
  openSheetForNewTile({ pageId: "p", sectionId: "s" });
  expect(sheet.open).toBe(false);
  expect(sheet.addTileAt).toEqual({ pageId: "p", sectionId: "s" });
  expect(isPinAsked()).toBe(true);
  resolvePinAsk(false);
  expect(sheet.addTileAt).toBeNull();
  expect(sheet.open).toBe(false);
});
