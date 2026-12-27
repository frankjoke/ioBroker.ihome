import { expect, it } from "vitest";
import {
  buildEnergyView,
  energyStateIds,
  formatEnergyValue,
  MAX_LINE_MS,
  MIN_LINE_MS,
  normalizeEnergySettings,
} from "./energyflow-view";

const CELL = {
  row: "1",
  col: "1",
  label: "Solar",
  icon: "solar_power",
  state: "ihome.0.Solar.Power",
  unit: "W",
  decimals: 1,
};

const LINE = {
  fromRow: "1",
  fromCol: "1",
  toRow: "3",
  toCol: "3",
  state: "ihome.0.Solar.Power",
};

it("normalizes cells and lines and drops invalid coordinates", () => {
  const settings = normalizeEnergySettings({
    cells: [
      CELL,
      { ...CELL, col: "6", label: "Outside" },
      { ...CELL, row: "0", label: "Also outside" },
      { ...CELL, col: "2", label: "First" },
      { ...CELL, col: "2", label: "Second" },
    ],
    lines: [
      LINE,
      { ...LINE, toCol: "9" },
      { ...LINE, state: "", threshold: 50, bidirectional: true, fullSpeedAt: 500 },
    ],
  });
  expect(settings.cells).toHaveLength(2);
  expect(settings.cells[0]).toMatchObject({
    row: 1,
    col: 1,
    label: "Solar",
    state: "ihome.0.Solar.Power",
    unit: "W",
    decimals: 1,
    borderWidth: 1,
  });
  // Later entry for the same row/col replaces the earlier one.
  expect(settings.cells[1]).toMatchObject({ row: 1, col: 2, label: "Second" });
  expect(settings.lines).toHaveLength(2);
  expect(settings.lines[0]).toMatchObject({
    fromRow: 1,
    fromCol: 1,
    toRow: 3,
    toCol: 3,
    state: "ihome.0.Solar.Power",
    threshold: 0,
    bidirectional: false,
    fullSpeedAt: 1000,
  });
  expect(settings.lines[1]).toMatchObject({
    state: "",
    threshold: 50,
    bidirectional: true,
    fullSpeedAt: 500,
  });
  expect(normalizeEnergySettings(undefined)).toEqual({ cells: [], lines: [] });
  expect(normalizeEnergySettings("nope")).toEqual({ cells: [], lines: [] });
});

it("resolves line from/to cell keys to the defined cells' grid points", () => {
  const settings = normalizeEnergySettings({
    cells: [
      { ...CELL, row: "1", col: "2", label: "Solar" },
      { ...CELL, row: "3", col: "4", label: "House", state: "ihome.0.House" },
    ],
    lines: [
      {
        from: "1-2",
        to: "3-4",
        state: "ihome.0.Solar.Power",
        threshold: 10,
        bidirectional: true,
      },
      { from: "1-2", to: "2-2", state: "ihome.0.Solar.Power" },
    ],
  });
  expect(settings.lines).toHaveLength(1);
  expect(settings.lines[0]).toMatchObject({
    fromRow: 1,
    fromCol: 2,
    toRow: 3,
    toCol: 4,
    state: "ihome.0.Solar.Power",
    threshold: 10,
    bidirectional: true,
    color: "",
    dotColor: "",
  });
  const view = buildEnergyView(settings, { "ihome.0.Solar.Power": -500 });
  expect(view.lines[0]).toMatchObject({
    row1: 3,
    col1: 4,
    row2: 1,
    col2: 2,
    active: true,
    color: "",
    dotColor: "",
  });
  const colored = buildEnergyView(
    normalizeEnergySettings({
      cells: [{ ...CELL, row: "1", col: "1" }],
      lines: [
        {
          from: "1-1",
          to: "1-1",
          state: "ihome.0.Solar.Power",
          color: "#112233",
          dotColor: "#ff0000",
        },
      ],
    }),
    { "ihome.0.Solar.Power": 500 },
  );
  expect(colored.lines[0]).toMatchObject({
    color: "#112233",
    dotColor: "#ff0000",
  });
});

it("normalizes cell border width from 0 to 5", () => {
  const widths = normalizeEnergySettings({
    cells: [
      { ...CELL, col: "1", borderWidth: "0" },
      { ...CELL, col: "2", borderWidth: "3" },
      { ...CELL, col: "3", borderWidth: 9 },
      { ...CELL, col: "4", borderWidth: "bad" },
    ],
  }).cells;
  expect(widths.map((cell) => cell.borderWidth)).toEqual([0, 3, 5, 1]);
  const view = buildEnergyView(
    normalizeEnergySettings({ cells: [{ ...CELL, borderWidth: "0" }] }),
    { "ihome.0.Solar.Power": 100 },
  );
  expect(view.cells[0].borderWidth).toBe(0);
});

it("resolves lines by stable cell id after the cell moves position", () => {
  const settings = normalizeEnergySettings({
    cells: [
      { ...CELL, id: "c1", row: "3", col: "5", label: "Moved" },
      { ...CELL, id: "c2", row: "3", col: "1", label: "House" },
    ],
    lines: [{ from: "c1", to: "c2", state: "ihome.0.Solar.Power" }],
  });
  expect(settings.cells[0].id).toBe("c1");
  expect(settings.lines[0]).toMatchObject({
    fromRow: 3,
    fromCol: 5,
    toRow: 3,
    toCol: 1,
  });
  const view = buildEnergyView(settings, { "ihome.0.Solar.Power": 500 });
  expect(view.lines[0]).toMatchObject({
    row1: 3,
    col1: 5,
    row2: 3,
    col2: 1,
    active: true,
  });
});

it("formats values with decimals, units and fallbacks", () => {
  expect(formatEnergyValue(null, 1, "W")).toBe("—");
  expect(formatEnergyValue(undefined, 1, "W")).toBe("—");
  expect(formatEnergyValue("", 1, "W")).toBe("—");
  expect(formatEnergyValue(3.14159, 2, "kW")).toBe("3.14 kW");
  expect(formatEnergyValue(45.6, 0, "%")).toBe("46%");
  expect(formatEnergyValue("1234", 1, "W")).toBe("1234.0 W");
  expect(formatEnergyValue("on", 1, "")).toBe("on");
  expect(formatEnergyValue("NaN", 1, "W")).toBe("NaN");
});

it("builds cells with formatted values and level fractions", () => {
  const settings = normalizeEnergySettings({
    cells: [
      {
        ...CELL,
        secondary: "ihome.0.Battery.Soc",
        secondaryUnit: "%",
        secondaryDecimals: 0,
        levelState: "ihome.0.Battery.Soc",
        levelMin: 0,
        levelMax: 100,
      },
      {
        row: "1",
        col: "1",
        label: "Static",
        icon: "home",
      },
      {
        ...CELL,
        col: "2",
        state: "ihome.0.Solar.Power",
        levelMin: 0,
        levelMax: 100,
      },
      {
        ...CELL,
        col: "3",
        levelMin: 100,
        levelMax: 100,
      },
    ],
  });
  const view = buildEnergyView(settings, {
    "ihome.0.Solar.Power": "1500",
    "ihome.0.Battery.Soc": 150,
  });
  // Duplicate 1/1: the static cell came last and replaced the solar cell.
  expect(view.cells).toHaveLength(3);
  const staticCell = view.cells.find(
    (cell) => cell.row === 1 && cell.col === 1,
  )!;
  expect(staticCell).toMatchObject({
    label: "Static",
    value: "—",
    secondary: "",
    level: null,
  });
  const solar = view.cells.find((cell) => cell.col === 2)!;
  expect(solar).toMatchObject({
    value: "1500.0",
    unit: " W",
    secondary: "",
    secondaryUnit: "",
    level: 1, // clamped from solar value 1500 with max 100
  });
  const equalBounds = view.cells.find((cell) => cell.col === 3)!;
  expect(equalBounds.level).toBeNull();

  const levelView = buildEnergyView(
    normalizeEnergySettings({
      cells: [
        {
          ...CELL,
          secondary: "ihome.0.Battery.Soc",
          secondaryUnit: "%",
          secondaryDecimals: 0,
          levelState: "ihome.0.Battery.Soc",
          levelMin: 0,
          levelMax: 100,
        },
      ],
    }),
    {
      "ihome.0.Solar.Power": 500,
      "ihome.0.Battery.Soc": 50,
    },
  );
  expect(levelView.cells[0]).toMatchObject({
    value: "500.0",
    unit: " W",
    secondary: "50",
    secondaryUnit: "%",
    level: 0.5,
  });
  const low = buildEnergyView(
    normalizeEnergySettings({
      cells: [{ ...CELL, levelMin: 0, levelMax: 100 }],
    }),
    { "ihome.0.Solar.Power": -5 },
  );
  expect(low.cells[0].level).toBe(0);
  const high = buildEnergyView(
    normalizeEnergySettings({
      cells: [
        { ...CELL, levelState: "ihome.0.X", levelMin: 0, levelMax: 100 },
      ],
    }),
    { "ihome.0.Solar.Power": 10, "ihome.0.X": 150 },
  );
  expect(high.cells[0].level).toBe(1);
  const noBounds = buildEnergyView(
    normalizeEnergySettings({ cells: [{ ...CELL }] }),
    { "ihome.0.Solar.Power": 50 },
  );
  expect(noBounds.cells[0].level).toBeNull();
  const nonNumeric = buildEnergyView(
    normalizeEnergySettings({
      cells: [{ ...CELL, levelMin: 0, levelMax: 100 }],
    }),
    { "ihome.0.Solar.Power": "off" },
  );
  expect(nonNumeric.cells[0].level).toBeNull();
});

it("computes line activity, direction and animation speed", () => {
  const settings = normalizeEnergySettings({
    lines: [
      { ...LINE, threshold: 100 },
      { ...LINE, threshold: 100, fullSpeedAt: 1100 },
      {
        ...LINE,
        fromRow: "1",
        fromCol: "1",
        toRow: "3",
        toCol: "5",
        threshold: 100,
        fullSpeedAt: 1100,
        bidirectional: true,
      },
    ],
  });
  const at = (value: unknown) =>
    buildEnergyView(settings, { "ihome.0.Solar.Power": value }).lines;

  const below = at(100);
  expect(below[0]).toMatchObject({ active: false });

  const slow = at(101);
  expect(slow[0]).toMatchObject({ active: true, speedMs: 2997 });
  expect(slow[1]).toMatchObject({ active: true, speedMs: 2997 });

  const middle = at(600);
  expect(middle[1].active).toBe(true);
  expect(middle[1].speedMs).toBe(1725);

  const fastest = at(1100);
  expect(fastest[0].speedMs).toBe(MIN_LINE_MS);
  expect(fastest[0].active).toBe(true);
  expect(fastest[1].speedMs).toBe(MIN_LINE_MS);
  expect(at(5000)[0].speedMs).toBe(MIN_LINE_MS);

  // Non-bidirectional lines ignore negative values.
  const negative = at(-600);
  expect(negative[0].active).toBe(false);
  expect(negative[1].active).toBe(false);
  // Bidirectional: a negative value swaps endpoints.
  const reversed = negative[2]!;
  expect(reversed).toMatchObject({
    row1: 3,
    col1: 5,
    row2: 1,
    col2: 1,
    active: true,
    speedMs: 1725,
  });

  // Reverse negates the value before the check, even without bidirectional.
  const reversedLine = normalizeEnergySettings({
    lines: [
      { ...LINE, threshold: 100, bidirectional: false, reverse: true },
      { ...LINE, threshold: 100, bidirectional: true, reverse: true },
    ],
  });
  const reversedAt = (value: unknown) =>
    buildEnergyView(reversedLine, { "ihome.0.Solar.Power": value }).lines;
  expect(reversedAt(-600).at(0)).toMatchObject({
    row1: 1,
    col1: 1,
    row2: 3,
    col2: 3,
    active: true,
    speedMs: 1583,
  });
  expect(reversedAt(600).at(0)?.active).toBe(false);
  // Bidirectional + Reverse: -600 becomes +600 (forward), +600 becomes -600 (reversed).
  expect(reversedAt(-600).at(1)).toMatchObject({
    row1: 1,
    col1: 1,
    row2: 3,
    col2: 3,
    active: true,
  });
  expect(reversedAt(600).at(1)).toMatchObject({
    row1: 3,
    col1: 3,
    row2: 1,
    col2: 1,
    active: true,
  });

  // Threshold 0 without bidirectional: only positive flow activates.
  const zeroLine = normalizeEnergySettings({
    lines: [{ ...LINE, threshold: 0, bidirectional: false }],
  });
  expect(
    buildEnergyView(zeroLine, { "ihome.0.Solar.Power": -1079 }).lines[0]
      .active,
  ).toBe(false);
  expect(
    buildEnergyView(zeroLine, { "ihome.0.Solar.Power": 1079 }).lines[0]
      .active,
  ).toBe(true);

  // Missing / non-numeric values are inactive.
  expect(at(undefined)[0].active).toBe(false);
  expect(at("off")[0].active).toBe(false);

  // fullSpeedAt at or below threshold still gives fastest when active.
  const edge = buildEnergyView(
    normalizeEnergySettings({
      lines: [{ ...LINE, threshold: 100, fullSpeedAt: 100 }],
    }),
    { "ihome.0.Solar.Power": 101 },
  );
  expect(edge.lines[0]).toMatchObject({ active: true, speedMs: MIN_LINE_MS });
  expect(MAX_LINE_MS).toBe(3000);
});

it("collects unique non-empty state ids and keys the config", () => {
  const settings = normalizeEnergySettings({
    cells: [
      {
        ...CELL,
        secondary: "ihome.0.Battery.Soc",
        levelState: "ihome.0.Battery.Soc",
      },
      { ...CELL, col: "2", state: "" },
    ],
    lines: [LINE, { ...LINE, state: "ihome.0.Grid.Power" }],
  });
  expect(energyStateIds(settings)).toEqual([
    "ihome.0.Solar.Power",
    "ihome.0.Battery.Soc",
    "ihome.0.Grid.Power",
  ]);

  const first = buildEnergyView(settings, {
    "ihome.0.Solar.Power": 100,
  });
  const sameConfigOtherValues = buildEnergyView(settings, {
    "ihome.0.Solar.Power": 900,
  });
  expect(sameConfigOtherValues.key).toBe(first.key);
  const changed = buildEnergyView(
    normalizeEnergySettings({
      cells: settings.cells,
      lines: [{ ...LINE, threshold: 10 }],
    }),
    { "ihome.0.Solar.Power": 100 },
  );
  expect(changed.key).not.toBe(first.key);
});
