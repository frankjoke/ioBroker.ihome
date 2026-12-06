<script lang="ts">
  import IconButton from "#lib/components/common/IconButton.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import { timerLabel } from "#logic/timer-ops.ts";
  import type { LogicDef, TimerSpec } from "#logic/types.ts";
  import { stateIdRef } from "#lib/components/common/state-id-menu.svelte.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { idWithName } from "#lib/config/format.ts";

  /** Several states bound to one input name: a button in the corridor and one
   *  by the door both arrive as the same local event. */
  let {
    value,
    label,
    onchange,
    logics = [],
    selfId = "",
    hideAdd = false,
    timers = [],
    onTimers = undefined,
    onEditTimer = undefined,
  }: {
    value: string[];
    label: string;
    onchange: (ids: string[]) => void;
    /** Other logics, selectable as `$logic.<id>` sources. */
    logics?: LogicDef[];
    selfId?: string;
    /** The host renders its own add control (the event line). */
    hideAdd?: boolean;
    /** Repeating triggers shown in the same source list (D32). */
    timers?: TimerSpec[];
    onTimers?: (timers: TimerSpec[]) => void;
    /** Opens the timer editor for a chip. */
    onEditTimer?: (index: number) => void;
  } = $props();

  let picking = $state(false);
  /** The other logics, offered by the picker's Logic tab as event sources. */
  const logicSources = $derived(
    logics.filter((source) => source.id !== selfId),
  );

  function remove(id: string) {
    onchange(value.filter((entry) => entry !== id));
  }

  function add(id: string) {
    if (!value.includes(id)) onchange([...value, id]);
  }

  function removeTimer(index: number) {
    onTimers?.(timers.filter((_, i) => i !== index));
  }

  /** A logic source reads by name; a state keeps its id and adds its name. */
  function chipLabel(id: string): string {
    if (!id.startsWith("$logic.")) {
      const stateId = stateIdFor(id, getVariables());
      return idWithName(id, ioBroker.objects.get(stateId));
    }
    const sourceId = id.slice("$logic.".length);
    return logics.find((source) => source.id === sourceId)?.name ?? sourceId;
  }

  function chipStateId(id: string): string {
    return id && !id.startsWith("$logic.")
      ? stateIdFor(id, getVariables())
      : "";
  }
</script>

<div class="multi-state">
  {#each value as id (id)}
    <span class="chip" use:stateIdRef={chipStateId(id)}>
      <span class="mono" title={id}>{chipLabel(id)}</span>
      <button
        type="button"
        class="chip-x"
        aria-label={`Remove ${id}`}
        title="Remove"
        onclick={() => remove(id)}
      >
        <span class="material-symbols-outlined">close</span>
      </button>
    </span>
  {/each}
  {#if onTimers}
    {#each timers as timer, index (index)}
      <span class="chip timer">
        <button
          type="button"
          class="timer-open"
          title="Edit timer"
          onclick={() => onEditTimer?.(index)}
        >
          {timerLabel(timer)}
        </button>
        <button
          type="button"
          class="chip-x"
          aria-label={`Remove timer ${index + 1}`}
          title="Remove"
          onclick={() => removeTimer(index)}
        >
          <span class="material-symbols-outlined">close</span>
        </button>
      </span>
    {/each}
  {/if}
  {#if !hideAdd}
    <IconButton
      icon="add"
      label={`Add a state or logic to ${label}`}
      title="Add state or logic"
      onclick={() => (picking = true)}
    />
  {/if}
</div>

{#if picking}
  <SourcePicker
    mode="state"
    title={label}
    logics={logicSources}
    logicPick="trigger"
    onState={(id) => {
      add(id);
      picking = false;
    }}
    onClose={() => (picking = false)}
  />
{/if}

<style>
  .multi-state {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.15rem 0.2rem 0.15rem 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-pill, 999px);
    background: var(--surface-container);
    font-size: var(--body-sm);
  }

  .chip-x {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.4rem;
    height: 1.4rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .chip-x:hover {
    background: var(--surface-container-high);
    color: var(--text-color);
  }

  .chip-x .material-symbols-outlined {
    font-size: 1rem;
  }

  .chip.timer .timer-open {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    font-size: var(--body-sm);
    cursor: pointer;
  }
</style>
