<script lang="ts">
  import { formatAge, splitReading } from "#lib/config/format.ts";
  import { normalizeStates, unitFor } from "#lib/config/state-meta.ts";
  import {
    ensureHistory,
    noteLive,
    readHistory,
  } from "#lib/stores/history.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { statesAreReady } from "#lib/states.svelte.js";
  import type { EnrichedControl } from "#lib/types/device.ts";

  let { control, count = 4 }: { control: EnrichedControl; count?: number } =
    $props();

  const spec = $derived(control.history);

  $effect(() => {
    if (!control.stateId || !spec) return;
    const mainReady = ioBroker.states.get(control.stateId) !== undefined;
    if (!statesAreReady() && !mainReady) return;
    ensureHistory(ioBroker, spec.source || control.stateId, spec);
  });

  // Feed live samples, or a tablet left open keeps drawing the fetched range.
  $effect(() => {
    if (!control.stateId || !spec) return;
    const historyId = spec.source || control.stateId;
    const st: any = (ioBroker.states as any)?.get(historyId);
    if (st && typeof st.ts === "number" && Number.isFinite(st.val)) {
      noteLive(historyId, spec, { ts: st.ts, val: st.val });
    }
  });

  const entry = $derived(
    control.stateId && spec
      ? readHistory(spec.source || control.stateId, spec)
      : undefined,
  );
  // Newest first — the last N samples.
  const rows = $derived(
    entry?.series?.length ? entry.series.slice(-count).reverse() : [],
  );

  /** A sample with the effective unit and states label. */
  function reading(v: unknown): string {
    const parts = splitReading(
      v,
      unitFor(undefined, control.meta?.unit, control.unit),
      undefined,
      normalizeStates(control.meta?.states ?? control.states),
      control.meta?.role ?? control.role,
    );
    return parts.unit ? `${parts.value} ${parts.unit}` : parts.value;
  }
</script>

{#if spec && rows.length}
  <ul class="history-list">
    {#each rows as p (p.ts)}
      <li>
        <span class="ago text-muted">{formatAge(p.ts)}</span>
        <span class="val mono">{reading(p.val)}</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .history-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .history-list li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: var(--body-sm);
  }

  .ago {
    font-size: 11px;
    white-space: nowrap;
  }

  .mono {
    font-family: var(--ui-font-value, var(--font-family));
    white-space: nowrap;
  }
</style>
