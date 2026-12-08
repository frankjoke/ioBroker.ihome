import { expect, it } from "vitest";
import {
  SETTINGS_TABS,
  isSettingsTab,
  resolveSettingsTab,
} from "./settings-tabs";

it("keeps the settings order and icons", () => {
  expect(SETTINGS_TABS.map((tab) => tab.id)).toEqual([
    "interface",
    "pages",
    "templates",
    "icons",
    "connection",
    "security",
    "plugins",
  ]);
  expect(SETTINGS_TABS.every((tab) => tab.icon.length > 0)).toBe(true);
  expect(resolveSettingsTab("plugins")).toBe("plugins");
  expect(resolveSettingsTab("bogus", "security")).toBe("security");
  expect(resolveSettingsTab(null)).toBe("interface");
  expect(isSettingsTab("icons")).toBe(true);
  expect(isSettingsTab("bogus")).toBe(false);
});

it("falls back to the old Setup view once", () => {
  expect(resolveSettingsTab("bogus", undefined, "security")).toBe("security");
  expect(resolveSettingsTab("code", undefined, "security")).toBe("security");
  expect(isSettingsTab("code")).toBe(false);
  expect(resolveSettingsTab(null, "pages", "security")).toBe("pages");
});
