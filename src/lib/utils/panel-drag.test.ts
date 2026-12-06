import { it, expect } from "vitest";
import { clampPanelOffset } from "#lib/utils/panel-drag.ts";

const bounds = {
  panelWidth: 560,
  panelHeight: 400,
  viewportWidth: 1400,
  viewportHeight: 900,
};

it("keeps a centred panel at zero", () => {
  expect(clampPanelOffset(0, 0, bounds)).toEqual({ x: 0, y: 0 });
});

it("keeps the panel inside the viewport margin", () => {
  expect(clampPanelOffset(1000, 1000, bounds)).toEqual({ x: 412, y: 242 });
  expect(clampPanelOffset(-1000, -1000, bounds)).toEqual({ x: -412, y: -242 });
});

it("keeps an oversized panel centred on that axis", () => {
  expect(clampPanelOffset(500, 0, { ...bounds, panelWidth: 1600 })).toEqual({
    x: 0,
    y: 0,
  });
});
