<script lang="ts">
  import type {
    Control,
    HistoryAggregate,
    HistoryChartKind,
    HistoryDurationUnit,
    HistorySpec,
  } from "#lib/types/device.ts";
  import { untrack } from "svelte";
  import {
    durationLabel,
    durationMs,
    granularityLabel,
    seriesBars,
    seriesPoints,
    seriesZeroY,
    summarize,
  } from "#lib/config/history-ops.ts";
  import {
    ensureHistory,
    readHistory,
    refreshHistory,
    noteLive,
  } from "#lib/stores/history.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { debounce } from "#lib/utils/debounce.ts";

  let {
    control,
    onChange,
    onClose,
    inline = false,
    showHead = true,
  }: {
    control: Control;
    onChange: (c: Control) => void;
    onClose: () => void;
    /** Render the fields in place instead of a modal on top of another one. */
    inline?: boolean;
    /** The inline summary with Remove/Refresh; off when the caller's own row
     *  carries those actions. */
    showHead?: boolean;
  } = $props();

  let draft = $state<HistorySpec>(
    JSON.parse(
      JSON.stringify(
        untrack(
          () =>
            control.history ?? {
              duration: 24,
              durationUnit: "hours",
              count: 200,
            },
        ),
      ),
    ),
  );

  const AGGREGATES: HistoryAggregate[] = [
    "average",
    "min",
    "max",
    "total",
    "count",
    "none",
    "onchange",
  ];
  const STEP_UNITS: ("seconds" | "minutes" | "hours")[] = [
    "seconds",
    "minutes",
    "hours",
  ];

  function num(v: string): number | undefined {
    if (v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }

  // Without samples or an interval the request is raw, so say so instead of
  // showing the adapters' average default.
  const aggregate = $derived(
    draft.aggregate ?? (draft.count || draft.step ? "average" : "none"),
  );

  // The draft spec, so effects track the fields rather than the draft object.
  const draftSpec = $derived<HistorySpec>({
    source: draft.source,
    duration: draft.duration,
    durationUnit: draft.durationUnit,
    count: draft.count,
    step: draft.step,
    stepUnit: draft.stepUnit,
    aggregate: draft.aggregate,
    chart: draft.chart,
  });

  // Debounce the preview fetch so typing a duration doesn't fire one
  // getHistory per keystroke.
  const schedulePreview = debounce(
    (stateId: string, s: HistorySpec) => ensureHistory(ioBroker, stateId, s),
    250,
  );

  $effect(() => {
    if (control.stateId) schedulePreview(control.stateId, draftSpec);
  });

  $effect(() => {
    if (!control.stateId) return;
    const st: any = ioBroker.states?.get(control.stateId);
    if (st && typeof st.ts === "number" && Number.isFinite(st.val)) {
      noteLive(control.stateId, draftSpec, { ts: st.ts, val: st.val });
    }
  });

  const entry = $derived(
    control.stateId ? readHistory(control.stateId, draftSpec) : undefined,
  );
  const summary = $derived(entry ? summarize(entry.series) : undefined);
  const settingSummary = $derived(
    `${durationLabel(draft)} · ${granularityLabel(draft)}${
      draft.count ? ` · ${draft.count} samples` : ""
    }`,
  );
  const points = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length) return "";
    const to = series[series.length - 1].ts;
    const from = to - durationMs(draftSpec);
    return seriesPoints(series, { from, to, width: 240, height: 48, pad: 4 });
  });
  const bars = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length || (draft.chart ?? "line") !== "bars") return [];
    const to = series[series.length - 1].ts;
    const from = to - durationMs(draftSpec);
    return seriesBars(series, { from, to, width: 240, height: 48, pad: 4 });
  });
  const zeroY = $derived.by(() => {
    const series = entry?.series ?? [];
    if (!series.length) return null;
    return seriesZeroY(series, { height: 48, pad: 4 }, draft.chart ?? "line");
  });

  // Inline mode is part of the caller's form: publish each change live and
  // leave saving to the caller's own Save.
  $effect(() => {
    if (!inline) return;
    const next = { ...draft };
    untrack(() => onChange({ ...control, history: next }));
  });

  function refresh() {
    if (control.stateId) refreshHistory(ioBroker, control.stateId, draftSpec);
  }
  function save() {
    onChange({ ...control, history: draft });
    onClose();
  }
  function remove() {
    onChange({ ...control, history: undefined });
    onClose();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape" && !inline) onClose();
  }}
/>

{#snippet body()}
  <div class="grid">
    <label class="field"
      ><span class="label-mono">History state</span>
      <input
        type="text"
        placeholder={control.stateId ?? "this state"}
        value={draft.source ?? ""}
        oninput={(e) =>
          (draft.source = e.currentTarget.value.trim() || undefined)}
      /></label
    >
    <span class="hint text-muted">chart from another state</span>
  </div>
  <div class="grid">
    <label class="field"
      ><span class="label-mono">Duration</span>
      <input
        type="number"
        min="1"
        value={draft.duration}
        oninput={(e) => (draft.duration = Number(e.currentTarget.value) || 1)}
      /></label
    >
    <label class="field"
      ><span class="label-mono">Unit</span>
      <select
        value={draft.durationUnit}
        onchange={(e) =>
          (draft.durationUnit = e.currentTarget.value as HistoryDurationUnit)}
      >
        <option value="hours">hours</option>
        <option value="days">days</option>
      </select></label
    >
  </div>

  <div class="grid">
    <label class="field"
      ><span class="label-mono">Samples</span>
      <input
        type="number"
        min="1"
        value={draft.count ?? ""}
        oninput={(e) => (draft.count = num(e.currentTarget.value))}
      /></label
    >
    <label
      class="check"
      title="Draw this state's sparkline as bars by default"
    >
      <input
        type="checkbox"
        checked={draft.chart === "bars"}
        onchange={(e) =>
          (draft.chart = e.currentTarget.checked
            ? ("bars" as HistoryChartKind)
            : undefined)}
      />
      <span>bars</span>
    </label>
  </div>

  <div class="grid three">
    <label class="field"
      ><span class="label-mono">Interval</span>
      <input
        type="number"
        value={draft.step ?? ""}
        oninput={(e) => (draft.step = num(e.currentTarget.value))}
      /></label
    >
    <label class="field"
      ><span class="label-mono">Step unit</span>
      <select
        value={draft.stepUnit ?? "minutes"}
        onchange={(e) =>
          (draft.stepUnit = e.currentTarget.value as
            "seconds" | "minutes" | "hours")}
      >
        {#each STEP_UNITS as u (u)}
          <option value={u}>{u}</option>
        {/each}
      </select></label
    >
    <label class="field"
      ><span class="label-mono">Aggregate</span>
      <select
        value={aggregate}
        onchange={(e) =>
          (draft.aggregate = e.currentTarget.value as HistoryAggregate)}
      >
        {#each AGGREGATES as a (a)}
          <option value={a}>{a}</option>
        {/each}
      </select></label
    >
  </div>

  <div class="preview">
    <span class="label-mono"
      >{durationLabel(draft)} · {granularityLabel(draft)}</span
    >
    <div class="chart-box">
      <svg
        viewBox="0 0 240 48"
        class="spark"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {#if (draft.chart ?? "line") === "bars"}
          <g class="bars">
            {#each bars as bar, i (i)}
              <rect
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
              />
            {/each}
          </g>
        {:else}
          <polyline {points} fill="none" />
        {/if}
        {#if zeroY !== null}
          <line class="zero" x1="0" x2="240" y1={zeroY} y2={zeroY} />
        {/if}
      </svg>
    </div>
    <div class="status text-muted">
      {#if !entry}
        …
      {:else if entry.status === "loading"}
        loading…
      {:else if entry.status === "empty"}
        no data in range
      {:else if entry.status === "error"}
        <span class="err">{entry.error}</span>
      {:else if summary}
        {summary.count} points · {summary.min}–{summary.max}{control.unit
          ? ` ${control.unit}`
          : ""}
      {/if}
    </div>
  </div>
{/snippet}

{#if inline}
  <div class="inline">
    {#if showHead}
      <div class="inline-head">
        <span class="label-mono">History / sparkline</span>
        <span class="hint text-muted">{settingSummary}</span>
        <span class="item-actions">
          {#if control.history}
            <button type="button" class="btn btn-sm" onclick={remove}>
              <span class="material-symbols-outlined" aria-hidden="true"
                >delete</span
              >
              Remove
            </button>
          {/if}
          <button type="button" class="btn btn-sm" onclick={refresh}>
            <span class="material-symbols-outlined" aria-hidden="true"
              >refresh</span
            >
            Refresh
          </button>
        </span>
      </div>
    {/if}
    {@render body()}
  </div>
{:else}
  <div class="modal" role="dialog" aria-modal="true" aria-label="History">
    <div class="modal-card card">
      <h3>History — {control.label || control.feature}</h3>
      {@render body()}
      <div class="actions">
        {#if control.history}
          <button type="button" class="btn" onclick={remove}>
            <span class="material-symbols-outlined" aria-hidden="true"
              >delete</span
            >
            Remove
          </button>
        {/if}
        <button type="button" class="btn" onclick={refresh}>
          <span class="material-symbols-outlined" aria-hidden="true"
            >refresh</span
          >
          Refresh
        </button>
        <button type="button" class="btn" onclick={onClose}>
          <span class="material-symbols-outlined" aria-hidden="true">close</span
          >
          Cancel
        </button>
        <button type="button" class="btn btn-primary" onclick={save}>
          <span class="material-symbols-outlined" aria-hidden="true">check</span
          >
          Save
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1100;
    padding: 1rem;
  }

  .inline {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .inline-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .inline-head .hint {
    padding-bottom: 0;
  }

  .inline-head .item-actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
  }

  .modal-card {
    width: min(520px, 100%);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .modal-card h3 {
    margin: 0;
  }

  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    align-items: end;
  }

  .grid.three {
    grid-template-columns: 1fr 1fr 1fr;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .hint {
    font-size: var(--body-sm);
    padding-bottom: 0.35rem;
  }

  .preview {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-container-low);
  }

  .chart-box {
    /* The chart's own surface: the preview panel is dimmed, and this shows
       the chart area and where the data begins. */
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
  }

  .spark {
    width: 100%;
    height: 48px;
    display: block;
    color: var(--primary-color);
  }

  .spark polyline {
    stroke: currentColor;
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }

  .spark .bars rect {
    fill: currentColor;
  }

  .spark .zero {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 2 2;
    opacity: 0.55;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }

  .status {
    font-size: var(--body-sm);
  }

  .err {
    color: var(--danger-color);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
