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

const POSITIONAL_CELL_ID = /^[1-3]-[1-5]$/;

/** A matching cell id wins over a legacy grid-position key. */
function findCell(
  cells: unknown,
  key: unknown,
): Record<string, unknown> | undefined {
  const text = typeof key === "string" ? key.trim() : "";
  if (!text) return undefined;
  const entries = cellEntries(cells);
  const byId = entries.find((cell) => cellIdOf(cell) === text);
  if (byId) return byId;
  return entries.find((cell) => cellKeyOf(cell.row, cell.col) === text);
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

/** Give cells stable non-positional ids and rewrite line refs to them. */
export function ensureEnergyflowCellIds(
  settings: unknown,
): Record<string, unknown> {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return settings as Record<string, unknown>;
  }
  const doc = settings as Record<string, unknown>;
  if (!Array.isArray(doc.cells)) return doc;
  const used = new Set<string>();
  for (const cell of cellEntries(doc.cells)) {
    const id = typeof cell.id === "string" ? cell.id.trim() : "";
    if (id && !POSITIONAL_CELL_ID.test(id)) used.add(id);
  }
  let nextIndex = 1;
  const allocate = (): string => {
    while (used.has(`c${nextIndex}`)) nextIndex += 1;
    const id = `c${nextIndex}`;
    nextIndex += 1;
    used.add(id);
    return id;
  };
  const oldToNew = new Map<string, string>();
  const cells = doc.cells.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }
    const cell = entry as Record<string, unknown>;
    const oldId = typeof cell.id === "string" ? cell.id.trim() : "";
    const oldKey = cellKeyOf(cell.row, cell.col);
    const newId =
      oldId && !POSITIONAL_CELL_ID.test(oldId) ? oldId : allocate();
    const oldRef = oldId || oldKey;
    if (oldRef && !oldToNew.has(oldRef)) oldToNew.set(oldRef, newId);
    return { ...cell, id: newId };
  });
  const positionToId = new Map<string, string>();
  for (const cell of cellEntries(cells)) {
    const key = cellKeyOf(cell.row, cell.col);
    const id = cellIdOf(cell);
    if (key && id && !positionToId.has(key)) positionToId.set(key, id);
  }
  const resolveRef = (value: unknown): string => {
    const ref = typeof value === "string" ? value.trim() : "";
    if (!ref) return "";
    return oldToNew.get(ref) ?? positionToId.get(ref) ?? ref;
  };
  if (!Array.isArray(doc.lines)) return { ...doc, cells };
  const lines = doc.lines.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }
    const line = entry as Record<string, unknown>;
    const { fromRow, fromCol, toRow, toCol, ...rest } = line;
    const hasExplicit =
      typeof line.from === "string" || typeof line.to === "string";
    let from: string | undefined;
    let to: string | undefined;
    if (hasExplicit) {
      if (typeof line.from === "string") from = resolveRef(line.from);
      if (typeof line.to === "string") to = resolveRef(line.to);
    } else if (
      fromRow !== undefined ||
      fromCol !== undefined ||
      toRow !== undefined ||
      toCol !== undefined
    ) {
      const fromKey = cellKeyOf(fromRow, fromCol);
      const toKey = cellKeyOf(toRow, toCol);
      from = fromKey
        ? (positionToId.get(fromKey) ?? oldToNew.get(fromKey) ?? fromKey)
        : "";
      to = toKey
        ? (positionToId.get(toKey) ?? oldToNew.get(toKey) ?? toKey)
        : "";
    } else {
      return line;
    }
    const next: Record<string, unknown> = { ...rest };
    if (from !== undefined) next.from = from;
    if (to !== undefined) next.to = to;
    return next;
  });
  return { ...doc, cells, lines };
}

export function cellStateByKey(cells: unknown, key: unknown): string {
  const cell = findCell(cells, key);
  return cell && typeof cell.state === "string" ? cell.state : "";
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
  const cell = findCell(cells, text);
  if (!cell) return text;
  const label = typeof cell.label === "string" ? cell.label.trim() : "";
  return label || `${cell.row} · ${cell.col}`;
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
