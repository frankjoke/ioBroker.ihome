// Editor helpers for the energyflow plugin settings: lines select defined
// cells by their "row-col" key and default their flow state to the from cell.

function coord(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isInteger(n) ? n : null;
}

function cellEntries(cells: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(cells)) return [];
  return cells.filter(
    (entry): entry is Record<string, unknown> =>
      !!entry && typeof entry === "object" && !Array.isArray(entry),
  );
}

export function cellKeyOf(row: unknown, col: unknown): string {
  const rowText = coord(row);
  const colText = coord(col);
  if (rowText === null || colText === null) return "";
  return `${rowText}-${colText}`;
}

export function cellStateByKey(cells: unknown, key: unknown): string {
  const text = typeof key === "string" ? key.trim() : "";
  if (!text) return "";
  for (const cell of cellEntries(cells)) {
    if (cellKeyOf(cell.row, cell.col) === text) {
      return typeof cell.state === "string" ? cell.state : "";
    }
  }
  return "";
}

export function cellStateAt(
  cells: unknown,
  row: unknown,
  col: unknown,
): string {
  return cellStateByKey(cells, cellKeyOf(row, col));
}

export function cellLabelByKey(cells: unknown, key: unknown): string {
  const text = typeof key === "string" ? key.trim() : "";
  if (!text) return "—";
  for (const cell of cellEntries(cells)) {
    if (cellKeyOf(cell.row, cell.col) !== text) continue;
    const label = typeof cell.label === "string" ? cell.label.trim() : "";
    return label || `${cell.row} · ${cell.col}`;
  }
  return text;
}

export function energyflowLineSummary(
  row: Record<string, unknown>,
  cells: unknown,
): string {
  const from = cellLabelByKey(cells, row.from);
  const to = cellLabelByKey(cells, row.to);
  const state = typeof row.state === "string" ? row.state.trim() : "";
  const base = `${from} - ${to}`;
  return state ? `${base} (${state})` : base;
}

export function energyflowLineRow(cells: unknown): Record<string, unknown> {
  const keys = cellEntries(cells)
    .map((cell) => cellKeyOf(cell.row, cell.col))
    .filter((key) => key !== "");
  const from = keys[0] ?? "";
  const to = keys.length > 1 ? keys[keys.length - 1] : from;
  return {
    from,
    state: cellStateByKey(cells, from),
    to,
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
  if (name !== "from") return row;
  const previousDefault = cellStateByKey(cells, previous.from);
  const nextDefault = cellStateByKey(cells, row.from);
  const current = typeof row.state === "string" ? row.state : "";
  if (current === "" || current === previousDefault) {
    return { ...row, state: nextDefault };
  }
  return row;
}
