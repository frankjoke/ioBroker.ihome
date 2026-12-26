// Editor helpers for the energyflow plugin settings: lines reference cells by
// a stable id and default their flow state to the from cell.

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

/** A cell's stable id; legacy cells without one fall back to their grid key. */
export function cellIdOf(cell: Record<string, unknown>): string {
  const id = typeof cell.id === "string" ? cell.id.trim() : "";
  return id || cellKeyOf(cell.row, cell.col);
}

function cellMatches(cell: Record<string, unknown>, ref: string): boolean {
  return cellIdOf(cell) === ref || cellKeyOf(cell.row, cell.col) === ref;
}

export function nextCellId(cells: unknown): string {
  const used = new Set<string>();
  for (const cell of cellEntries(cells)) {
    const id = cellIdOf(cell);
    if (id) used.add(id);
  }
  let index = 1;
  while (used.has(`c${index}`)) index += 1;
  return `c${index}`;
}

export function ensureEnergyflowCellIds(settings: unknown): Record<string, unknown> {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return settings as Record<string, unknown>;
  }
  const doc = settings as Record<string, unknown>;
  if (!Array.isArray(doc.cells)) return doc;
  return {
    ...doc,
    cells: doc.cells.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return entry;
      }
      const cell = entry as Record<string, unknown>;
      return { ...cell, id: cellIdOf(cell) };
    }),
  };
}

export function cellStateByKey(cells: unknown, key: unknown): string {
  const text = typeof key === "string" ? key.trim() : "";
  if (!text) return "";
  for (const cell of cellEntries(cells)) {
    if (cellMatches(cell, text)) {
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
    if (!cellMatches(cell, text)) continue;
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
  const ids = cellEntries(cells)
    .map((cell) => cellIdOf(cell))
    .filter((id) => id !== "");
  const from = ids[0] ?? "";
  const to = ids.length > 1 ? ids[ids.length - 1] : from;
  return {
    from,
    state: cellStateByKey(cells, from),
    to,
    threshold: 0,
    bidirectional: false,
    reverse: false,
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
