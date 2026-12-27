import { expect, it } from "vitest";
import {
  cellLabelByKey,
  cellStateAt,
  cellStateByKey,
  energyflowLineRow,
  energyflowLineSummary,
  ensureEnergyflowCellIds,
  followLineFromState,
  nextCellId,
} from "./energyflow-settings";

const CELLS = [
  { row: "1", col: "1", label: "Solar", state: "ihome.0.Logic.solarPower" },
  { row: "1", col: "2", state: "ihome.0.Devices.Fronius.Power" },
  { row: "3", col: "5", label: "Haus", state: "ihome.0.Logic.hausverbrauch" },
];

it("looks up the main state of the cell at row/column or by cell key", () => {
  expect(cellStateAt(CELLS, "1", "1")).toBe("ihome.0.Logic.solarPower");
  expect(cellStateAt(CELLS, "3", "5")).toBe("ihome.0.Logic.hausverbrauch");
  expect(cellStateAt(CELLS, 1, 2)).toBe("ihome.0.Devices.Fronius.Power");
  expect(cellStateAt(CELLS, "2", "2")).toBe("");
  expect(cellStateAt(undefined, "1", "1")).toBe("");
  expect(cellStateByKey(CELLS, "1-2")).toBe(
    "ihome.0.Devices.Fronius.Power",
  );
  expect(cellStateByKey(CELLS, "2-2")).toBe("");
});

it("builds a new line row from defined cells and the from cell's state", () => {
  expect(energyflowLineRow(CELLS)).toEqual({
    from: "1-1",
    state: "ihome.0.Logic.solarPower",
    to: "3-5",
    threshold: 0,
    bidirectional: false,
    reverse: false,
    fullSpeedAt: 1000,
  });
  expect(energyflowLineRow([])).toMatchObject({ from: "", to: "", state: "" });
  expect(energyflowLineRow([CELLS[0]])).toMatchObject({
    from: "1-1",
    to: "1-1",
  });
});

it("summarizes a line by cell labels and flow state", () => {
  expect(
    energyflowLineSummary(
      { from: "1-1", to: "3-5", state: "ihome.0.Logic.solarPower" },
      CELLS,
    ),
  ).toBe("Solar - Haus (ihome.0.Logic.solarPower)");
  // Unlabelled cells fall back to their grid position.
  expect(
    energyflowLineSummary(
      { from: "1-2", to: "1-1", state: "" },
      CELLS,
    ),
  ).toBe("1 · 2 - Solar");
  // A missing cell keeps its stored key so the line is still identifiable.
  expect(
    energyflowLineSummary({ from: "1-1", to: "2-2", state: "" }, CELLS),
  ).toBe("Solar - 2-2");
  expect(energyflowLineSummary({ from: "", to: "", state: "" }, CELLS)).toBe(
    "— - —",
  );
});

it("keeps cell ids stable when a cell moves position", () => {
  const cells = [
    { id: "c1", row: "1", col: "1", label: "Solar", state: "ihome.0.Logic.solarPower" },
    { id: "c2", row: "2", col: "4", label: "House", state: "ihome.0.House" },
  ];
  // Lines reference c1/c2; moving the cell keeps the reference.
  const moved = [{ ...cells[0], row: "3", col: "5" }, cells[1]];
  expect(cellStateByKey(moved, "c1")).toBe("ihome.0.Logic.solarPower");
  expect(cellLabelByKey(moved, "c1")).toBe("Solar");
  expect(
    energyflowLineSummary({ from: "c1", to: "c2", state: "" }, moved),
  ).toBe("Solar - House");
  expect(energyflowLineRow(moved)).toMatchObject({
    from: "c1",
    to: "c2",
    state: "ihome.0.Logic.solarPower",
  });
  const initial = energyflowLineRow(moved);
  expect(
    followLineFromState({ ...initial, from: "c2" }, "from", initial, moved),
  ).toMatchObject({ state: "ihome.0.House" });
});

it("prefers a cell id over another cell's current grid position key", () => {
  const cells = [
    { id: "3-2", row: "2", col: "5", label: "Grid", state: "grid" },
    { id: "2-3", row: "2", col: "3", label: "Haus", state: "haus" },
    { id: "2-5", row: "3", col: "5", label: "Heizung", state: "heizung" },
  ];
  expect(cellLabelByKey(cells, "2-5")).toBe("Heizung");
  expect(cellStateByKey(cells, "2-5")).toBe("heizung");
  expect(
    energyflowLineSummary(
      { from: "2-3", to: "2-5", state: "heizung" },
      cells,
    ),
  ).toBe("Haus - Heizung (heizung)");
});

it("migrates positional cell ids and line coordinates to stable cell ids", () => {
  const settings = {
    cells: [
      { id: "1-1", row: "1", col: "2", label: "SolarPool", state: "solar" },
      { id: "3-2", row: "2", col: "5", label: "Grid", state: "grid" },
      { id: "2-3", row: "2", col: "3", label: "Haus", state: "haus" },
      { id: "2-5", row: "3", col: "5", label: "Heizung", state: "heat" },
    ],
    lines: [
      { from: "2-5", state: "heat", to: "2-3", threshold: 0 },
      { from: "3-2", state: "grid", to: "2-3" },
      {
        fromRow: "1",
        fromCol: "1",
        toRow: "3",
        toCol: "1",
        from: "1-1",
        to: "2-3",
        state: "solar",
      },
      { fromRow: "2", fromCol: "3", toRow: "1", toCol: "2", state: "legacy" },
    ],
  };
  const migrated = ensureEnergyflowCellIds(settings) as {
    cells: Array<Record<string, unknown>>;
    lines: Array<Record<string, unknown>>;
  };
  expect(migrated.cells.map((cell) => cell.id)).toEqual([
    "c1",
    "c2",
    "c3",
    "c4",
  ]);
  expect(migrated.lines[0]).toMatchObject({ from: "c4", to: "c3" });
  expect(migrated.lines[1]).toMatchObject({ from: "c2", to: "c3" });
  expect(migrated.lines[2]).toMatchObject({ from: "c1", to: "c3" });
  expect(migrated.lines[3]).toMatchObject({ from: "c3", to: "c1" });
  for (const line of migrated.lines) {
    expect(line).not.toHaveProperty("fromRow");
    expect(line).not.toHaveProperty("fromCol");
    expect(line).not.toHaveProperty("toRow");
    expect(line).not.toHaveProperty("toCol");
  }
  expect(energyflowLineSummary(migrated.lines[0], migrated.cells)).toBe(
    "Heizung - Haus (heat)",
  );
  expect(ensureEnergyflowCellIds(migrated)).toEqual(migrated);
});

it("assigns stable ids to legacy cells and keeps line references attached", () => {
  const ensured = ensureEnergyflowCellIds({
    cells: [
      { row: "1", col: "2", label: "A" },
      { id: "c1", row: "2", col: "3", label: "B" },
    ],
    lines: [{ from: "1-2", to: "c1" }],
  }) as { cells: Array<Record<string, unknown>>; lines: unknown[] };
  expect(ensured.cells.map((c) => c.id)).toEqual(["c2", "c1"]);
  expect(ensured.lines).toEqual([{ from: "c2", to: "c1" }]);
  expect(nextCellId(ensured.cells)).toBe("c3");
  expect(nextCellId([{ row: "1", col: "1" }])).toBe("c1");
});

it("follows the from cell's state while the flow state is still the default", () => {
  const initial = energyflowLineRow(CELLS);
  const moved = followLineFromState(
    { ...initial, from: "1-2" },
    "from",
    initial,
    CELLS,
  );
  expect(moved.state).toBe("ihome.0.Devices.Fronius.Power");

  // A custom flow state is kept when the from cell changes again.
  const custom = { ...initial, state: "ihome.0.Custom.Power" };
  expect(
    followLineFromState({ ...custom, from: "3-5" }, "from", custom, CELLS)
      .state,
  ).toBe("ihome.0.Custom.Power");

  // An empty flow state picks up the new from cell's state.
  const empty = { ...initial, state: "" };
  expect(
    followLineFromState({ ...empty, from: "3-5" }, "from", empty, CELLS).state,
  ).toBe("ihome.0.Logic.hausverbrauch");

  // Changing another field leaves the row untouched.
  expect(
    followLineFromState({ ...initial, to: "1-2" }, "to", initial, CELLS),
  ).toMatchObject({
    from: "1-1",
    state: "ihome.0.Logic.solarPower",
    to: "1-2",
  });
});
