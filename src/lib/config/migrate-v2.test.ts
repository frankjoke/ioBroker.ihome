import { it, expect } from "vitest";
import { migratePagesV2 } from "#lib/config/migrate-v2.ts";
import type { Control, Device } from "#lib/types/device.ts";
import type {
  PageRegistry,
  Placement,
  SlotSource,
  TileConfig,
} from "#lib/types/display.ts";

const ctl = (
  id: string,
  feature: string,
  over: Partial<Control> = {},
): Control => ({
  id,
  feature,
  writable: true,
  ...over,
});

const light = (): Device => ({
  id: "light",
  name: "Light",
  type: "Light",
  controls: [
    ctl("p", "power", { common: { type: "boolean" } }),
    ctl("b", "brightness", { common: { min: 0, max: 100 } }),
  ],
});

const reg = (tiles: Placement[]): PageRegistry => ({
  version: 1,
  updatedAt: 1,
  pages: [{ id: "p", title: "P", groups: [{ id: "g", tiles }] }],
});

const source = (s: unknown): SlotSource => s as SlotSource;

it("keeps a hint-only badge by resolving its pick", () => {
  const doc = reg([
    {
      id: "t",
      device: "light",
      tile: { slots: [{ kind: "badge", options: { pick: "power" } }] },
    },
  ]);
  const { registry, report } = migratePagesV2(doc, [light()], []);
  expect(report.droppedSlots).toBe(0);
  expect(
    registry.pages[0].groups[0].tiles?.[0].tile?.slots?.[0].source,
  ).toEqual({ kind: "control", device: "light", control: "p" });
});

it("leaves an already-v2 document alone, even with a legacy source", () => {
  const doc: PageRegistry = {
    ...reg([{ id: "t", tile: { slots: [{ kind: "badge", source: "ago" }] } }]),
    version: 2,
  };
  const { registry, changed } = migratePagesV2(doc, [light()], []);
  expect(changed).toBe(false);
  expect(registry).toBe(doc);
});

it("migrates a chain-only placement to the device's real controls", () => {
  const { registry, report } = migratePagesV2(
    reg([{ id: "t", device: "light" }]),
    [light()],
    [],
  );
  const placement = registry.pages[0].groups[0].tiles[0];
  expect(placement.device).toBeUndefined();
  const slots = placement.tile?.slots ?? [];
  expect(slots[0].kind).toBe("switch");
  expect(slots[1].kind).toBe("level");
  expect(slots[0].source).toEqual({
    kind: "control",
    device: "light",
    control: "p",
  });
  expect(slots[1].source).toEqual({
    kind: "control",
    device: "light",
    control: "b",
  });
  const ago = slots.find(
    (slot) => slot.kind === "badge" && slot.options?.derive === "ago",
  );
  expect(ago?.source).toEqual({
    kind: "control",
    device: "light",
    control: "p",
  });
  expect(ago?.options).toMatchObject({ derive: "ago", from: "lc" });
  expect(report.droppedSlots).toBeGreaterThanOrEqual(1); // colour has no control
});

it("converts raw states, frames, badges and the active condition", () => {
  const tile: TileConfig = {
    size: { w: 2, h: 1 },
    background: { kind: "solid", value: "#000" },
    pin: "1234",
    active: { source: "power", op: "truthy" },
    slots: [
      { kind: "value", source: "0_userdata.0.raw" },
      { kind: "frame", options: { url: "https://example.com" } },
      { kind: "value", source: "power", label: "Mine" },
      { kind: "badge", source: "offline" },
      {
        kind: "badge",
        source: "ago",
        options: { of: "brightness", from: "lc" },
      },
      { kind: "value", source: "missing" },
    ],
  };
  const { registry, report } = migratePagesV2(
    reg([{ id: "t", device: "light", title: "Lamp", tile }]),
    [light()],
    [],
  );
  const placement = registry.pages[0].groups[0].tiles[0];
  const slots = placement.tile?.slots ?? [];
  expect(placement.tile?.size).toEqual({ w: 2, h: 1 });
  expect(placement.tile?.background).toEqual({ kind: "solid", value: "#000" });
  expect(placement.tile?.pin).toBe("1234");
  expect(placement.tile?.active?.source).toEqual({
    kind: "control",
    device: "light",
    control: "p",
  });
  expect(slots.map((s) => s.source && source(s.source).kind)).toEqual([
    "state",
    undefined,
    "control",
    "device",
    "control",
  ]);
  expect(slots[2]).toMatchObject({
    kind: "switch",
    label: "Mine",
    source: { kind: "control", device: "light", control: "p" },
  });
  expect(slots[4]).toMatchObject({
    kind: "badge",
    source: { kind: "control", device: "light", control: "b" },
    options: { derive: "ago", from: "lc" },
  });
  expect(report.droppedSlots).toBe(1); // the missing source
});

it("drops a placement whose device is gone and has no slots", () => {
  const { registry, report } = migratePagesV2(
    reg([{ id: "t", device: "gone" }]),
    [light()],
    [],
  );
  expect(registry.pages[0].groups[0].tiles).toEqual([]);
  expect(report.droppedPlacements).toBe(1);
});

it("resolves a pick-hint slot to a real control", () => {
  const thermo: Device = {
    id: "thermo",
    name: "Thermometer",
    type: "Thermometer",
    controls: [
      ctl("t", "temperature", {
        label: "Temperature",
        common: { role: "value.temperature", unit: "°C" },
      }),
    ],
  };
  const { registry, report } = migratePagesV2(
    reg([{ id: "t", device: "thermo" }]),
    [thermo],
    [],
  );
  const slots = registry.pages[0].groups[0].tiles[0].tile?.slots ?? [];
  expect(slots[0]).toMatchObject({
    kind: "value",
    source: { kind: "control", device: "thermo", control: "t" },
  });
  expect(report.droppedSlots).toBeGreaterThan(0); // humidity pick has no control
});

it("copies a device name without its type suffix as the tile title", () => {
  const thermo: Device = {
    id: "bad",
    name: "Bad.Thermometer",
    type: "Thermometer",
    controls: [
      ctl("t", "temperature", {
        label: "Temperature",
        common: { role: "value.temperature" },
      }),
    ],
  };
  const { registry } = migratePagesV2(
    reg([{ id: "t", device: "bad" }]),
    [thermo],
    [],
  );
  expect(registry.pages[0].groups[0].tiles[0].title).toBe("Bad");
});

it("leaves a v2 placement alone", () => {
  const v2: Placement = {
    id: "t",
    tile: {
      slots: [{ kind: "value", source: { kind: "state", stateId: "x.y" } }],
    },
  };
  const { registry, changed } = migratePagesV2(reg([v2]), [], []);
  expect(changed).toBe(false);
  expect(registry.pages[0].groups[0].tiles[0]).toEqual(v2);
});
