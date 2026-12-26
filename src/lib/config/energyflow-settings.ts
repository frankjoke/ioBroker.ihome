// Editor helpers for the energyflow plugin settings: line rows default their
// flow state to the main state of the from cell.

function coord(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isInteger(n) ? n : null;
}

export function cellStateAt(
  cells: unknown,
  row: unknown,
  col: unknown,
): string {
  const rowNumber = coord(row);
  const colNumber = coord(col);
  if (rowNumber === null || colNumber === null || !Array.isArray(cells)) {
    return "";
  }
  for (const entry of cells) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const cell = entry as Record<string, unknown>;
    if (coord(cell.row) === rowNumber && coord(cell.col) === colNumber) {
      return typeof cell.state === "string" ? cell.state : "";
    }
  }
  return "";
}

export function energyflowLineRow(cells: unknown): Record<string, unknown> {
  const fromRow = "1";
  const fromCol = "1";
  return {
    fromRow,
    fromCol,
    state: cellStateAt(cells, fromRow, fromCol),
    toRow: "3",
    toCol: "1",
    threshold: 0,
    bidirectional: false,
    fullSpeedAt: 1000,
  };
}

export function followLineFromState(
  row: Record<string, unknown>,
  name: string,
  previous: Record<string, unknown>,
  cells: unknown,
): Record<string, unknown> {
  if (name !== "fromRow" && name !== "fromCol") return row;
  const previousDefault = cellStateAt(cells, previous.fromRow, previous.fromCol);
  const nextDefault = cellStateAt(cells, row.fromRow, row.fromCol);
  const current = typeof row.state === "string" ? row.state : "";
  if (current === "" || current === previousDefault) {
    return { ...row, state: nextDefault };
  }
  return row;
}
