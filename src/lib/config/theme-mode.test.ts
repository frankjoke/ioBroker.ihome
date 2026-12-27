import { expect, it } from "vitest";
import {
  nextThemeMode,
  normalizeThemeMode,
  themeCycleLabel,
  themeModeInfo,
} from "./theme-mode";

it("normalizes unknown theme values to auto", () => {
  expect(normalizeThemeMode("light")).toBe("light");
  expect(normalizeThemeMode("dark")).toBe("dark");
  expect(normalizeThemeMode("auto")).toBe("auto");
  expect(normalizeThemeMode(undefined)).toBe("auto");
  expect(normalizeThemeMode("blue")).toBe("auto");
});

it("cycles Auto → Light → Dark → Auto and labels the next step", () => {
  expect(nextThemeMode("auto")).toBe("light");
  expect(nextThemeMode("light")).toBe("dark");
  expect(nextThemeMode("dark")).toBe("auto");
  expect(themeCycleLabel("auto")).toBe("Theme: Auto → Light");
  expect(themeCycleLabel("light")).toBe("Theme: Light → Dark");
  expect(themeCycleLabel("dark")).toBe("Theme: Dark → Auto");
  expect(themeModeInfo("light")).toMatchObject({
    label: "Light",
    icon: "light_mode",
  });
});
