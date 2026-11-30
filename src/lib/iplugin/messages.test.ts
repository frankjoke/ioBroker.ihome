import { expect, it } from "vitest";
import { isHostMessage, isIPluginMessage, safeNavigatePath } from "./messages";

it("recognises the small message set", () => {
  expect(isIPluginMessage({ type: "ready", id: "diagnostics" })).toBe(true);
  expect(isIPluginMessage({ type: "navigate", path: "/states" })).toBe(true);
  expect(isIPluginMessage({ type: "navigate", path: "https://evil" })).toBe(
    false,
  );
  expect(isHostMessage({ type: "theme", dark: true })).toBe(true);
  expect(isHostMessage({ type: "pinUnlocked" })).toBe(true);
  expect(isHostMessage({ type: "theme", dark: "yes" })).toBe(false);
});

it("accepts a selectTab host message with a short tab id", () => {
  expect(isHostMessage({ type: "selectTab", tab: "pages" })).toBe(true);
  expect(isHostMessage({ type: "selectTab", tab: 1 })).toBe(false);
  expect(isHostMessage({ type: "selectTab", tab: "" })).toBe(false);
});

it("accepts a query message with allowlisted keys only", () => {
  expect(isIPluginMessage({ type: "query", query: { tab: "code" } })).toBe(
    true,
  );
  expect(isIPluginMessage({ type: "query", query: { embedded: "1" } })).toBe(
    false,
  );
  expect(isIPluginMessage({ type: "query", query: { tab: 1 } })).toBe(false);
});

it("only allows main-UI paths", () => {
  expect(safeNavigatePath("/states")).toBe("/states");
  expect(safeNavigatePath("/plugins?tab=pages")).toBe("/plugins?tab=pages");
  expect(safeNavigatePath("//evil")).toBeNull();
  expect(safeNavigatePath("https://evil")).toBeNull();
});
