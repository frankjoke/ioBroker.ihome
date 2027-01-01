<script lang="ts">
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    durationMs,
    seriesBars,
    seriesPoints,
    seriesZeroY,
    sparkChart,
  } from "#lib/config/history-ops.ts";
  import {
    ensureHistory,
    noteLive,
    readHistory,
  } from "#lib/stores/history.svelte.ts";
  import type { HistorySpec } from "#lib/types/device.ts";

  /**
   * A history preview on a state line. It shares the tile sparkline store, so
   * the same state + window is fetched once, wherever it is shown.
   */
  let {
    stateId,
    spec,
    width = 120,
    height = 28,
  }: {
    stateId: string;
    spec: HistorySpec;
    width?: number;
    height?: number;
  } = $props();

  const historyId = $derived(spec.source || stateId);
  const entry = $derived(readHistory(historyId, spec));
  const kind = $derived(sparkChart(spec));
  /** Time on x, exactly like the tile chart, so both look the same. */
  const points = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length) return "";
    const to = series[series.length - 1].ts;
    const from = to - durationMs(spec);
    return seriesPoints(series, { from, to, width, height, pad: 3 });
  });
  const bars = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length || kind !== "bars") return [];
    const to = series[series.length - 1].ts;
    const from = to - durationMs(spec);
    return seriesBars(series, { from, to, width, height, pad: 3 });
  });
  const zeroY = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length) return null;
    return seriesZeroY(series, { height, pad: 3 }, kind);
  });
  /** Area between the line and zero: positive fills up, negative down. */
  const area = $derived.by(() => {
    if (!entry?.series?.length || !points) return "";
    const values = entry.series
      .map((point) => point.val)
      .filter((value): value is number => Number.isFinite(value));
    if (!values.length) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (max === min) return "";
    const pad = 3;
    const zero = Math.max(
      0,
      Math.min(
        height,
        height - pad - ((0 - min) / (max - min)) * (height - 2 * pad),
      ),
    );
    const pairs = points
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(","));
    const first = pairs[0]?.[0];
    const last = pairs[pairs.length - 1]?.[0];
    if (first === undefined || last === undefined) return "";
    return `M ${points.replace(/ /g, " L ")} L ${last},${zero} L ${first},${zero} Z`;
  });

  $effect(() => {
    ensureHistory(ioBroker, historyId, spec);
  });

  $effect(() => {
    const state: any = ioBroker.states?.get(historyId);
    if (state && typeof state.ts === "number" && Number.isFinite(state.val)) {
      noteLive(historyId, spec, { ts: state.ts, val: state.val });
    }
  });
</script>

<svg
  viewBox={`0 0 ${width} ${height}`}
  class="spark"
  preserveAspectRatio="none"
  role="img"
  aria-label="History preview"
>
  {#if kind === "bars"}
    <g class="bars">
      {#each bars as bar, i (i)}
        <rect x={bar.x} y={bar.y} width={bar.width} height={bar.height} />
      {/each}
    </g>
  {:else}
    <path class="area" d={area} />
    <polyline {points} />
  {/if}
  {#if zeroY !== null}
    <line class="zero" x1="0" x2={width} y1={zeroY} y2={zeroY} />
  {/if}
</svg>

<style>
  .spark {
    width: 5rem;
    height: 1.4rem;
    flex: 0 0 auto;
    /* Own surface: the row may sit on a dimmed panel, and the box then shows
       the chart's size and where the data begins. */
    background: var(--surface-color);
    border: 1px solid var(--surface-container-highest);
    border-radius: 4px;
  }

  .spark .area {
    fill: var(--primary-color);
    opacity: 0.15;
  }

  .spark polyline {
    fill: none;
    stroke: var(--primary-color);
    stroke-width: 1.4;
  }

  .spark .bars rect {
    fill: var(--primary-color);
  }

  .spark .zero {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 2 2;
    opacity: 0.55;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
</style>
