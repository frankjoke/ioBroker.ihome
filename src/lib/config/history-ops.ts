import type { HistoryChartKind, HistorySpec } from "#lib/types/device.ts";

/** A single reduced history sample — timestamp + value only. */
export interface HistoryPoint {
  ts: number;
  val: number;
}

/**
 * Whether a state object has history attached: at least one `common.custom`
 * entry that is not explicitly disabled.
 */
export function historyEnabled(obj: any): boolean {
  return Object.values(obj?.common?.custom ?? {}).some(
    (e: any) => e?.enabled !== false,
  );
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** The backwards window in milliseconds. */
export function durationMs(spec: HistorySpec): number {
  return spec.duration * (spec.durationUnit === "days" ? DAY_MS : HOUR_MS);
}

/** The aggregation bucket size in milliseconds, or undefined when unset. */
export function stepMs(spec: HistorySpec): number | undefined {
  if (!spec.step) return undefined;
  const unit = spec.stepUnit ?? "minutes";
  const scale =
    unit === "seconds" ? 1_000 : unit === "hours" ? HOUR_MS : 60_000;
  return spec.step * scale;
}

/** A stable cache key for a state + spec pair. */
export function historyKey(stateId: string, spec: HistorySpec): string {
  return `${stateId}|${spec.source ?? ""}|${spec.duration}${
    spec.durationUnit
  }|${spec.count ?? ""}|${spec.step ?? ""}${spec.stepUnit ?? ""}|${
    spec.aggregate ?? ""
  }`;
}

/** Build the ioBroker `getHistory` options. `count` wins over `step`. */
export function buildHistoryOptions(
  spec: HistorySpec,
  now: number = Date.now(),
): Record<string, unknown> {
  const options: Record<string, unknown> = {
    start: now - durationMs(spec),
    end: now,
    ignoreNull: true,
    // A dense series hits the adapter's row cap; the newest rows are the ones
    // a chart wants.
    returnNewestEntries: true,
  };
  if (spec.count) {
    options.count = spec.count;
  } else {
    const step = stepMs(spec);
    if (step) {
      options.step = step;
      options.aggregate = spec.aggregate ?? "average";
    } else {
      // The adapters default to average; without an interval that would
      // bucket the range instead of returning the raw values.
      options.aggregate = "none";
    }
  }
  return options;
}

/** Reduce a `getHistory` response to sorted, de-duped `{ ts, val }` pairs. */
export function toSeries(result: any): HistoryPoint[] {
  // The socket callback is (err, rows, step, sessionId): `rows` is the array
  // itself. Tolerate a `{ result: [...] }` wrapper too.
  const rows = Array.isArray(result)
    ? result
    : Array.isArray(result?.result)
      ? result.result
      : [];
  const points: HistoryPoint[] = [];
  for (const r of rows) {
    const ts = r?.ts;
    const val = r?.val;
    if (typeof ts !== "number" || typeof val !== "number") continue;
    if (!Number.isFinite(val)) continue;
    points.push({ ts, val });
  }
  points.sort((a, b) => a.ts - b.ts);
  return points.filter((p, i) => i === 0 || p.ts !== points[i - 1].ts);
}

/** Count and numeric range of a series. */
export function summarize(series: HistoryPoint[]): {
  count: number;
  min?: number;
  max?: number;
} {
  if (!series.length) return { count: 0, min: undefined, max: undefined };
  let min = series[0].val;
  let max = series[0].val;
  for (const p of series) {
    if (p.val < min) min = p.val;
    if (p.val > max) max = p.val;
  }
  return { count: series.length, min, max };
}

/**
 * Drop points outside the window, then cap to the newest `max` points when
 * given. Returns the input array unchanged when nothing is dropped.
 */
export function trimSeries(
  series: HistoryPoint[],
  opts: { windowMs: number; now: number; max?: number },
): HistoryPoint[] {
  const cutoff = opts.now - opts.windowMs;
  let start = 0;
  while (start < series.length && series[start].ts < cutoff) start++;
  const end = series.length;
  if (opts.max && end - start > opts.max) start = end - opts.max;
  if (start === 0 && end === series.length) return series;
  return series.slice(start, end);
}

// ponytail: hard cap keeps the sparkline cheap; the window (not `count`)
// bounds the visible span, so the "last Nh" label stays honest.
const MAX_LIVE_POINTS = 2000;

/**
 * Append a live point to a fetched series when it is strictly newer, keeping
 * the window trimmed. Returns the same array when nothing changed.
 */
export function appendLive(
  series: HistoryPoint[],
  point: HistoryPoint,
  spec: HistorySpec,
  now: number,
): HistoryPoint[] {
  const last = series[series.length - 1];
  if (last && point.ts <= last.ts) return series;
  return trimSeries([...series, point], {
    windowMs: durationMs(spec),
    now,
    max: MAX_LIVE_POINTS,
  });
}

/** Downsample a series for drawing, keeping its first and last point. */
export function sampleHistoryPoints(
  points: HistoryPoint[],
  max: number,
): HistoryPoint[] {
  if (max < 2 || points.length <= max) return points;
  const out: HistoryPoint[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]);
  return out;
}

/** SVG polyline `points` for a series, y inverted; empty string for no points. */
export function sparklinePoints(
  series: HistoryPoint[],
  width: number,
  height: number,
  pad = 0,
): string {
  if (!series.length) return "";
  const flat = `${pad},${height / 2} ${width - pad},${height / 2}`;
  if (series.length === 1) return flat;
  const min = Math.min(...series.map((p) => p.val));
  const max = Math.max(...series.map((p) => p.val));
  if (max === min) return flat;
  const span = max - min;
  const n = series.length;
  return series
    .map((p, i) => {
      const x = pad + (i / (n - 1)) * (width - 2 * pad);
      const y = height - pad - ((p.val - min) / span) * (height - 2 * pad);
      return `${x},${y}`;
    })
    .join(" ");
}

/**
 * SVG polyline `points` for a series placed on a **shared time window** (A61):
 * x by timestamp so differently sampled series line up, y per series (its own
 * min/max — two units cannot share a scale). A constant or one-point series is
 * the flat centre line; a degenerate window falls back to index spacing.
 */
export function seriesPoints(
  series: HistoryPoint[],
  opts: {
    from: number;
    to: number;
    width: number;
    height: number;
    pad?: number;
  },
): string {
  const { width, height, pad = 0 } = opts;
  if (!series.length) return "";
  const flat = `${pad},${height / 2} ${width - pad},${height / 2}`;
  const min = Math.min(...series.map((p) => p.val));
  const max = Math.max(...series.map((p) => p.val));
  if (series.length === 1 || max === min) return flat;
  const span = max - min;
  const time = opts.to > opts.from;
  const n = series.length;
  return series
    .map((p, i) => {
      const t = time
        ? Math.min(1, Math.max(0, (p.ts - opts.from) / (opts.to - opts.from)))
        : i / (n - 1);
      const x = pad + t * (width - 2 * pad);
      const y = height - pad - ((p.val - min) / span) * (height - 2 * pad);
      return `${x},${y}`;
    })
    .join(" ");
}

/** A tile slot's chart style, defaulting to the state's sparkline setting. */
export function sparkChart(
  spec?: Pick<HistorySpec, "chart">,
  override?: HistoryChartKind,
): HistoryChartKind {
  return override ?? spec?.chart ?? "line";
}

export interface HistoryBar {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * SVG bar rectangles for a series on a shared time window, with zero as the
 * baseline when values are positive or negative. Bars are centred on their
 * timestamp and sized from the closest neighbour so daily points stay apart.
 */
export function seriesBars(
  series: HistoryPoint[],
  opts: {
    from: number;
    to: number;
    width: number;
    height: number;
    pad?: number;
  },
): HistoryBar[] {
  if (!series.length) return [];
  const { width, height, pad = 0 } = opts;
  const plotW = width - 2 * pad;
  const plotH = height - 2 * pad;
  let minVal = 0;
  let maxVal = 0;
  for (const point of series) {
    if (!Number.isFinite(point.val)) continue;
    if (point.val < minVal) minVal = point.val;
    if (point.val > maxVal) maxVal = point.val;
  }
  const span = maxVal - minVal;
  const baseline =
    span > 0 ? height - pad - ((0 - minVal) / span) * plotH : height - pad;
  const time = opts.to > opts.from;
  const n = series.length;
  const positions = series.map((point, i) => {
    if (time) {
      return Math.min(
        1,
        Math.max(0, (point.ts - opts.from) / (opts.to - opts.from)),
      );
    }
    return n > 1 ? i / (n - 1) : 0.5;
  });
  let gap = plotW;
  for (let i = 1; i < positions.length; i++) {
    const delta = (positions[i] - positions[i - 1]) * plotW;
    if (delta > 0) gap = Math.min(gap, delta);
  }
  const barW = Math.max(0.5, Math.min(12, plotW * 0.6, gap * 0.7));
  return series.map((point, i) => {
    const val = Number.isFinite(point.val) ? point.val : 0;
    const yVal =
      span > 0
        ? height - pad - ((val - minVal) / span) * plotH
        : baseline;
    const center = pad + barW / 2 + positions[i] * (plotW - barW);
    return {
      x: center - barW / 2,
      y: Math.min(yVal, baseline),
      width: barW,
      height: Math.abs(baseline - yVal),
    };
  });
}

/**
 * SVG y for the zero reference line, using the same scale as the series
 * geometry. Line sparklines only show it when zero lies in the data range;
 * bars always include zero as their baseline.
 */
export function seriesZeroY(
  series: HistoryPoint[],
  opts: { height: number; pad?: number },
  kind: "line" | "bars" = "line",
): number | null {
  if (!series.length) return null;
  const { height, pad = 0 } = opts;
  const plotH = height - 2 * pad;
  if (kind === "bars") {
    let minVal = 0;
    let maxVal = 0;
    for (const point of series) {
      if (!Number.isFinite(point.val)) continue;
      if (point.val < minVal) minVal = point.val;
      if (point.val > maxVal) maxVal = point.val;
    }
    const span = maxVal - minVal;
    return span > 0
      ? height - pad - ((0 - minVal) / span) * plotH
      : height - pad;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const point of series) {
    if (!Number.isFinite(point.val)) continue;
    if (point.val < min) min = point.val;
    if (point.val > max) max = point.val;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (min > 0 || max < 0) return null;
  if (max === min) return height / 2;
  return height - pad - ((0 - min) / (max - min)) * plotH;
}

/** "last 24h" / "last 7d". */
export function durationLabel(spec: HistorySpec): string {
  return `last ${spec.duration}${spec.durationUnit === "days" ? "d" : "h"}`;
}

/** "200 samples" / "30min max" / "raw". */
export function granularityLabel(spec: HistorySpec): string {
  if (spec.count) return `${spec.count} samples`;
  if (spec.step) {
    const unit =
      spec.stepUnit === "seconds"
        ? "s"
        : spec.stepUnit === "hours"
          ? "h"
          : "min";
    return `${spec.step}${unit} ${spec.aggregate ?? "average"}`;
  }
  return "raw";
}
