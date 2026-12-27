// Pure view model for the energy flow tile: normalizes plugin settings, reads
// no states itself and turns raw values into formatted cells and line states.

export interface EnergyCellConfig {
  id: string;
  row: number;
  col: number;
  label: string;
  icon: string;
  state: string;
  unit: string;
  decimals: number;
  secondary: string;
  secondaryUnit: string;
  secondaryDecimals: number;
  levelState: string;
  levelMin?: number;
  levelMax?: number;
  levelColor: string;
  bgColor: string;
  borderColor: string;
  borderWidth: number;
}

export interface EnergyLineConfig {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  state: string;
  threshold: number;
  bidirectional: boolean;
  reverse: boolean;
  fullSpeedAt: number;
  color: string;
  dotColor: string;
}

export interface EnergySettings {
  cells: EnergyCellConfig[];
  lines: EnergyLineConfig[];
}

export interface EnergyViewCell {
  row: number;
  col: number;
  label: string;
  icon: string;
  hasState: boolean;
  hasSecondary: boolean;
  value: string;
  unit: string;
  secondary: string;
  secondaryUnit: string;
  level: number | null;
  bgColor: string;
  borderColor: string;
  borderWidth: number;
  levelColor: string;
}

export interface EnergyViewLine {
  row1: number;
  col1: number;
  row2: number;
  col2: number;
  active: boolean;
  speedMs: number;
  color: string;
  dotColor: string;
}

export interface EnergyView {
  key: string;
  cells: EnergyViewCell[];
  lines: EnergyViewLine[];
}

export const MIN_LINE_MS = 450;
export const MAX_LINE_MS = 3000;

function record(value: unknown): Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function coord(value: unknown, max: number): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
}

function borderWidthOf(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.min(5, Math.max(0, Math.round(n)));
}

function normalizeCell(raw: unknown): EnergyCellConfig | null {
  const cell = record(raw);
  const row = coord(cell.row, 3);
  const col = coord(cell.col, 5);
  if (row === null || col === null) return null;
  return {
    id: text(cell.id) || cellKey(row, col),
    row,
    col,
    label: text(cell.label),
    icon: text(cell.icon),
    state: text(cell.state),
    unit: text(cell.unit),
    decimals: finiteOr(cell.decimals, 1),
    secondary: text(cell.secondary),
    secondaryUnit: text(cell.secondaryUnit),
    secondaryDecimals: finiteOr(cell.secondaryDecimals, 0),
    levelState: text(cell.levelState),
    levelMin: optionalNumber(cell.levelMin),
    levelMax: optionalNumber(cell.levelMax),
    levelColor: text(cell.levelColor),
    bgColor: text(cell.bgColor),
    borderColor: text(cell.borderColor),
    borderWidth: borderWidthOf(cell.borderWidth),
  };
}

function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

function normalizeLine(
  raw: unknown,
  cellsById: Map<string, EnergyCellConfig>,
  cellsByKey: Map<string, EnergyCellConfig>,
): EnergyLineConfig | null {
  const line = record(raw);
  let fromRow: number | null;
  let fromCol: number | null;
  let toRow: number | null;
  let toCol: number | null;
  if (line.from !== undefined || line.to !== undefined) {
    const fromRef = String(line.from ?? "").trim();
    const toRef = String(line.to ?? "").trim();
    const from = cellsById.get(fromRef) ?? cellsByKey.get(fromRef);
    const to = cellsById.get(toRef) ?? cellsByKey.get(toRef);
    if (!from || !to) return null;
    fromRow = from.row;
    fromCol = from.col;
    toRow = to.row;
    toCol = to.col;
  } else {
    fromRow = coord(line.fromRow, 3);
    fromCol = coord(line.fromCol, 5);
    toRow = coord(line.toRow, 3);
    toCol = coord(line.toCol, 5);
    if (
      fromRow === null ||
      fromCol === null ||
      toRow === null ||
      toCol === null
    ) {
      return null;
    }
  }
  return {
    fromRow,
    fromCol,
    toRow,
    toCol,
    state: text(line.state),
    threshold: finiteOr(line.threshold, 0),
    bidirectional: line.bidirectional === true,
    reverse: line.reverse === true,
    fullSpeedAt: finiteOr(line.fullSpeedAt, 1000),
    color: text(line.color),
    dotColor: text(line.dotColor),
  };
}

export function normalizeEnergySettings(raw: unknown): EnergySettings {
  const settings = record(raw);
  const cells = new Map<string, EnergyCellConfig>();
  if (Array.isArray(settings.cells)) {
    for (const entry of settings.cells) {
      const cell = normalizeCell(entry);
      if (!cell) continue;
      cells.set(`${cell.row}-${cell.col}`, cell);
    }
  }
  const byKey = new Map(
    [...cells.values()].map((cell) => [cellKey(cell.row, cell.col), cell]),
  );
  const byId = new Map([...cells.values()].map((cell) => [cell.id, cell]));
  const lines: EnergyLineConfig[] = [];
  if (Array.isArray(settings.lines)) {
    for (const entry of settings.lines) {
      const line = normalizeLine(entry, byId, byKey);
      if (line) lines.push(line);
    }
  }
  return { cells: [...cells.values()], lines };
}

export function energyStyleKey(settings: EnergySettings): string {
  return JSON.stringify(settings);
}

function unitSuffix(unit: string): string {
  return unit ? (unit === "%" ? unit : ` ${unit}`) : "";
}

function formatEnergyParts(
  raw: unknown,
  decimals: number,
  unit: string,
): { text: string; unit: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { text: "—", unit: "" };
  }
  const number =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw.replace(",", "."))
        : NaN;
  if (!Number.isFinite(number)) return { text: String(raw), unit: "" };
  const digits = Math.min(4, Math.max(0, Math.floor(decimals)));
  return { text: number.toFixed(digits), unit: unitSuffix(unit) };
}

export function formatEnergyValue(
  raw: unknown,
  decimals: number,
  unit: string,
): string {
  const parts = formatEnergyParts(raw, decimals, unit);
  return `${parts.text}${parts.unit}`;
}

function numeric(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const number =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw.replace(",", "."))
        : NaN;
  return Number.isFinite(number) ? number : null;
}

function clampFraction(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function levelFraction(
  cell: EnergyCellConfig,
  values: Record<string, unknown>,
): number | null {
  if (
    cell.levelMin === undefined ||
    cell.levelMax === undefined ||
    cell.levelMax <= cell.levelMin
  ) {
    return null;
  }
  const id = cell.levelState || cell.state;
  if (!id) return null;
  const raw = numeric(values[id]);
  if (raw === null) return null;
  return clampFraction((raw - cell.levelMin) / (cell.levelMax - cell.levelMin));
}

function lineSpeed(
  line: EnergyLineConfig,
  magnitude: number,
): number {
  const span = line.fullSpeedAt - line.threshold;
  const fraction =
    span > 0 ? clampFraction((magnitude - line.threshold) / span) : 1;
  return Math.round(MAX_LINE_MS - fraction * (MAX_LINE_MS - MIN_LINE_MS));
}

export function energyStateIds(settings: EnergySettings): string[] {
  const ids = new Set<string>();
  for (const cell of settings.cells) {
    for (const id of [cell.state, cell.secondary, cell.levelState]) {
      if (id) ids.add(id);
    }
  }
  for (const line of settings.lines) {
    if (line.state) ids.add(line.state);
  }
  return [...ids];
}

export function buildEnergyView(
  settings: unknown,
  values: Record<string, unknown>,
): EnergyView {
  const config = normalizeEnergySettings(settings);
  const cells: EnergyViewCell[] = config.cells.map((cell) => {
    const value = cell.state
      ? formatEnergyParts(values[cell.state], cell.decimals, cell.unit)
      : { text: "—", unit: "" };
    const secondary = cell.secondary
      ? formatEnergyParts(
          values[cell.secondary],
          cell.secondaryDecimals,
          cell.secondaryUnit,
        )
      : { text: "", unit: "" };
    return {
      row: cell.row,
      col: cell.col,
      label: cell.label,
      icon: cell.icon,
      hasState: !!cell.state,
      hasSecondary: !!cell.secondary,
      value: value.text,
      unit: value.unit,
      secondary: secondary.text,
      secondaryUnit: secondary.unit,
      level: levelFraction(cell, values),
      bgColor: cell.bgColor,
      borderColor: cell.borderColor,
      borderWidth: cell.borderWidth,
      levelColor: cell.levelColor,
    };
  });

  const lines: EnergyViewLine[] = config.lines.map((line) => {
    const raw = line.state ? numeric(values[line.state]) : null;
    const value = raw === null ? null : line.reverse ? -raw : raw;
    const active =
      value !== null &&
      (line.bidirectional
        ? Math.abs(value) > line.threshold
        : value > line.threshold);
    const reversed = active && line.bidirectional && value < 0;
    const magnitude = active ? (line.bidirectional ? Math.abs(value) : value) : 0;
    return {
      row1: reversed ? line.toRow : line.fromRow,
      col1: reversed ? line.toCol : line.fromCol,
      row2: reversed ? line.fromRow : line.toRow,
      col2: reversed ? line.fromCol : line.toCol,
      active,
      speedMs: active ? lineSpeed(line, magnitude) : MAX_LINE_MS,
      color: line.color,
      dotColor: line.dotColor,
    };
  });

  return { key: energyStyleKey(config), cells, lines };
}
