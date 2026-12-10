import { it, expect } from "vitest";
import { BREAKPOINTS } from "#lib/config/size-ops.ts";
import {
  UI_DEFAULTS,
  effectiveUi,
  scaledTile,
  uiCss,
} from "#lib/config/ui-settings.ts";

it("effectiveUi returns the shipped defaults for an empty document", () => {
  expect(effectiveUi({})).toEqual({
    primary: 0.99,
    secondary: 0.924,
    tileScale: 1,
    reloadMinutes: 0,
    textFont: "inter",
    valueFont: "inter",
    ageHalf: true,
  });
  expect(UI_DEFAULTS).toEqual({
    primary: 0.99,
    secondary: 0.924,
    tileScale: 1,
    reloadMinutes: 0,
    textFont: "inter",
    valueFont: "inter",
    ageHalf: true,
  });
});

it("reads the age half-step switch, defaulting to on", () => {
  expect(effectiveUi({ "ui.ageHalf": false }).ageHalf).toBe(false);
  expect(effectiveUi({ "ui.ageHalf": true }).ageHalf).toBe(true);
  expect(effectiveUi({ "ui.ageHalf": "no" }).ageHalf).toBe(true);
});

it("accepts only known font ids", () => {
  const chosen = effectiveUi({
    "ui.textFont": "plex",
    "ui.valueFont": "mono",
  });
  expect(chosen.textFont).toBe("plex");
  expect(chosen.valueFont).toBe("mono");
  const junk = effectiveUi({
    "ui.textFont": "comic-sans",
    "ui.valueFont": 7,
  });
  expect(junk.textFont).toBe("inter");
  expect(junk.valueFont).toBe("inter");
});

it("effectiveUi accepts only hex colours", () => {
  const ui = effectiveUi({
    "ui.pageBackground": "#abc",
    "ui.sectionBackground": "#aabbcc",
    "ui.tileBackground": "#aabbccdd",
  });
  expect(ui.pageBackground).toBe("#abc");
  expect(ui.sectionBackground).toBe("#aabbcc");
  expect(ui.tileBackground).toBe("#aabbccdd");
  const bad = effectiveUi({
    "ui.pageBackground": "red",
    "ui.sectionBackground": "#12",
    "ui.tileBackground": 42,
  });
  expect(bad.pageBackground).toBeUndefined();
  expect(bad.sectionBackground).toBeUndefined();
  expect(bad.tileBackground).toBeUndefined();
});

it("effectiveUi clamps the numbers and ignores non-numbers", () => {
  expect(effectiveUi({ "ui.primaryText": 0.1 }).primary).toBe(0.7);
  expect(effectiveUi({ "ui.primaryText": 3 }).primary).toBe(1.6);
  expect(effectiveUi({ "ui.secondaryText": 0.1 }).secondary).toBe(0.6);
  expect(effectiveUi({ "ui.secondaryText": 9 }).secondary).toBe(1.4);
  expect(effectiveUi({ "ui.tileScale": 0.5 }).tileScale).toBe(0.7);
  expect(effectiveUi({ "ui.tileScale": 3 }).tileScale).toBe(1.5);
  expect(effectiveUi({ "ui.primaryText": "1.2" }).primary).toBe(0.99); // a string is not a number
  expect(effectiveUi({ "ui.primaryText": Number.NaN }).primary).toBe(0.99);
  expect(effectiveUi({ "ui.reloadMinutes": -5 }).reloadMinutes).toBe(0);
  expect(effectiveUi({ "ui.reloadMinutes": 9999 }).reloadMinutes).toBe(1440);
  expect(effectiveUi({ "ui.reloadMinutes": 15.4 }).reloadMinutes).toBe(15);
});

it("uiCss emits colours only when set and always the sizes", () => {
  const plain = uiCss(effectiveUi({}));
  expect(plain).not.toContain("--ui-page-bg");
  expect(plain).not.toContain("--ui-section-bg");
  expect(plain).not.toContain("--ui-tile-bg");
  expect(plain).toContain("--ui-value-size: 0.99rem");
  expect(plain).toContain("--ui-name-size: 0.825rem"); // 0.99 × 12 / 14.4
  expect(plain).toContain("--ui-secondary-size: 0.924rem");
  expect(plain).toContain('--ui-font-text: "Inter"');
  expect(plain).toContain('--ui-font-value: "Inter"');

  const custom = uiCss(
    effectiveUi({
      "ui.pageBackground": "#112233",
      "ui.primaryText": 1.2,
      "ui.secondaryText": 1,
    }),
  );
  expect(custom).toContain("--ui-page-bg: #112233");
  expect(custom).toContain("--ui-value-size: 1.2rem");
  expect(custom).toContain("--ui-name-size: 1rem"); // 1.2 × 12 / 14.4
  expect(custom).toContain("--ui-secondary-size: 1rem");
});

it("scaledTile scales the fine module and rounds to 0.1 px", () => {
  const desktop = BREAKPOINTS.find((b) => b.name === "desktop")!;
  expect(scaledTile(desktop, 1)).toEqual({ w: 26.5, h: 44.2 });
  expect(scaledTile(desktop, 1.5)).toEqual({ w: 39.8, h: 66.3 });
  expect(scaledTile(desktop, 1.05)).toEqual({ w: 27.8, h: 46.4 });
});
