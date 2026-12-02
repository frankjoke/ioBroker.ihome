<script lang="ts">
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { sparklinePoints } from "#lib/config/history-ops.ts";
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
  const points = $derived(
    entry ? sparklinePoints(entry.series, width, height, 3) : "",
  );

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
  role="img"
  aria-label="History preview"
>
  <polyline {points} />
</svg>

<style>
  .spark {
    width: 5rem;
    height: 1.4rem;
    flex: 0 0 auto;
  }

  .spark polyline {
    fill: none;
    stroke: var(--primary-color);
    stroke-width: 1.4;
  }
</style>
