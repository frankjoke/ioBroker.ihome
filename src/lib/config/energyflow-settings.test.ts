import { expect, it } from "vitest";
import {
  cellStateAt,
  cellStateByKey,
  energyflowLineRow,
  energyflowLineSummary,
  followLineFromState,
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
