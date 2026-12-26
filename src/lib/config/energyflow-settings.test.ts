import { expect, it } from "vitest";
import {
  cellStateAt,
  energyflowLineRow,
  followLineFromState,
} from "./energyflow-settings";

const CELLS = [
  { row: "1", col: "1", state: "ihome.0.Logic.solarPower" },
  { row: "1", col: "2", state: "ihome.0.Devices.Fronius.Power" },
  { row: "3", col: "5", state: "ihome.0.Logic.hausverbrauch" },
];

it("looks up the main state of the cell at row/column", () => {
  expect(cellStateAt(CELLS, "1", "1")).toBe("ihome.0.Logic.solarPower");
  expect(cellStateAt(CELLS, "3", "5")).toBe("ihome.0.Logic.hausverbrauch");
  expect(cellStateAt(CELLS, 1, 2)).toBe("ihome.0.Devices.Fronius.Power");
  expect(cellStateAt(CELLS, "2", "2")).toBe("");
  expect(cellStateAt(undefined, "1", "1")).toBe("");
});

it("builds a new line row with the from cell's state", () => {
  expect(energyflowLineRow(CELLS)).toEqual({
    fromRow: "1",
    fromCol: "1",
    state: "ihome.0.Logic.solarPower",
    toRow: "3",
    toCol: "1",
    threshold: 0,
    bidirectional: false,
    fullSpeedAt: 1000,
  });
  expect(energyflowLineRow([])).toMatchObject({ state: "" });
});

it("follows the from cell's state while the flow state is still the default", () => {
  const initial = energyflowLineRow(CELLS);
  const moved = followLineFromState(
    { ...initial, fromCol: "2" },
    "fromCol",
    initial,
    CELLS,
  );
  expect(moved.state).toBe("ihome.0.Devices.Fronius.Power");

  // A custom flow state is kept when coordinates change again.
  const custom = { ...initial, state: "ihome.0.Custom.Power" };
  expect(
    followLineFromState({ ...custom, fromRow: "3" }, "fromRow", custom, CELLS)
      .state,
  ).toBe("ihome.0.Custom.Power");

  // An empty flow state picks up the new from cell's state.
  const empty = { ...initial, state: "" };
  expect(
    followLineFromState({ ...empty, fromRow: "3", fromCol: "5" }, "fromRow", empty, CELLS)
      .state,
  ).toBe("ihome.0.Logic.hausverbrauch");

  // Changing another field leaves the row untouched.
  expect(followLineFromState({ ...initial, toCol: "3" }, "toCol", initial, CELLS)).toMatchObject(
    { fromCol: "1", state: "ihome.0.Logic.solarPower", toCol: "3" },
  );
});
