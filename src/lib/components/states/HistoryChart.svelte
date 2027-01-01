<script lang="ts">
  import {
    sampleHistoryPoints,
    seriesBars,
    seriesZeroY,
  } from "#lib/config/history-ops.ts";
  import type { HistoryChartKind } from "#lib/types/device.ts";

  let {
    points,
    height = 160,
    chart: kind = "line",
  }: {
    points: Array<{ ts: number; val: number }>;
    height?: number;
    chart?: HistoryChartKind;
  } = $props();

  const width = 600;
  const pad = 8;

  const chart = $derived.by(() => {
    if (points.length < 2) return null;
    // A year of a chatty state can be 100k rows; draw at most 1200. The min/max
    // loop (not Math.min(...values)) also keeps a huge array from overflowing
    // the argument limit.
    const plotted = sampleHistoryPoints(points, 1200);
    let min = Infinity;
    let max = -Infinity;
    for (const point of plotted) {
      if (point.val < min) min = point.val;
      if (point.val > max) max = point.val;
    }
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const from = plotted[0].ts;
    const to = plotted[plotted.length - 1].ts;
    const span = to - from || 1;
    const x = (ts: number) => pad + ((ts - from) / span) * (width - pad * 2);
    const y = (value: number) =>
      height - pad - ((value - min) / (max - min)) * (height - pad * 2);
    return {
      polyline: plotted
        .map((point) => `${x(point.ts)},${y(point.val)}`)
        .join(" "),
      bars:
        kind === "bars"
          ? seriesBars(plotted, { from, to, width, height, pad })
          : [],
      zeroY: seriesZeroY(plotted, { height, pad }, kind),
      min,
      max,
      from,
      to,
    };
  });
</script>

{#if chart}
  <div class="chart">
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Stored history"
      preserveAspectRatio="none"
    >
      {#if chart.bars.length}
        <g class="bars">
          {#each chart.bars as bar, i (i)}
            <rect
              x={bar.x}
              y={bar.y}
              width={bar.width}
              height={bar.height}
            />
          {/each}
        </g>
      {:else}
        <polyline
          fill="none"
          stroke="var(--primary-color)"
          stroke-width="1.5"
          points={chart.polyline}
        />
      {/if}
      {#if chart.zeroY !== null}
        <line
          class="zero"
          x1={pad}
          x2={width - pad}
          y1={chart.zeroY}
          y2={chart.zeroY}
        />
      {/if}
    </svg>
    <div class="range text-muted">
      <span>{new Date(chart.from).toLocaleString()}</span>
      <span
        >min {chart.min.toLocaleString()} · max {chart.max.toLocaleString()}</span
      >
      <span>{new Date(chart.to).toLocaleString()}</span>
    </div>
  </div>
{:else}
  <p class="hint text-muted">No data in this range.</p>
{/if}

<style>
  .chart {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  svg {
    width: 100%;
    height: 160px;
    background: var(--surface-container-low);
    border-radius: var(--border-radius);
  }

  .bars rect {
    fill: var(--primary-color);
  }

  .zero {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    opacity: 0.55;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }

  .range {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: var(--body-sm);
    flex-wrap: wrap;
  }
</style>
