<script lang="ts">
  import { splitReading } from "#lib/config/format.ts";
  import { normalizeStates, unitFor } from "#lib/config/state-meta.ts";
  import { valueShown } from "#lib/config/tile-parts.ts";
  import { time } from "#lib/time.svelte.js";
  import type { Slot } from "#lib/types/display.ts";
  import type { SlotControl } from "#lib/types/device.ts";

  let {
    slot,
    control,
    onPrimary,
    emphasis = "primary",
    home = "tile",
  }: {
    slot: Slot;
    control?: SlotControl;
    /** Set when this slot *is* the tile's action — then it is the button. */
    onPrimary?: () => void;
    /** The tile's main reading is bold; the rest are quieter. */
    emphasis?: "primary" | "secondary";
    /** Which surface renders this value: the tile or the detail page. */
    home?: "tile" | "modal";
  } = $props();

  const shown = $derived(valueShown(slot.options, home));

  const decimals = $derived(
    typeof slot.options?.decimals === "number"
      ? slot.options.decimals
      : undefined,
  );

  const parts = $derived(
    control
      ? splitReading(
          control.liveValue,
          // `hideUnit` drops the unit to save width; a boolean's unit is its
          // OFF/ON label and stays either way. `decimals` is the precision
          // knob — the reading rounds to it, trailing zeros drop.
          slot.options?.hideUnit === true
            ? undefined
            : unitFor(slot.unit, control.meta?.unit, control.unit),
          decimals,
          normalizeStates(control.states),
          control.meta?.role ?? control.role,
          time.now,
        )
      : { value: "—", unit: "" },
  );
</script>

{#if shown}
  {#if onPrimary}
    <button
      type="button"
      class="value mono action"
      class:secondary={emphasis === "secondary"}
      class:modal={home === "modal"}
      title="Toggle"
      onclick={(e) => {
        e.stopPropagation();
        onPrimary();
      }}
      >{parts.value}{#if parts.unit}<span class="unit">{parts.unit}</span
        >{/if}</button
    >
  {:else}
    <span
      class="value mono"
      class:secondary={emphasis === "secondary"}
      class:modal={home === "modal"}
      >{parts.value}{#if parts.unit}<span class="unit">{parts.unit}</span
        >{/if}</span
    >
  {/if}
{/if}

<style>
  /* The main reading: the boldest text on the tile — heavier than the title
     (600), so the number owns the tile. A notch smaller than it used to be
     (0.95 → 0.90rem). */
  .value {
    font-family: var(--ui-font-value, var(--font-family));
    font-size: var(--ui-value-size, 0.99rem);
    font-weight: 800;
    line-height: 1.15;
    /* Sans digits: tabular figures keep the columns aligned without mono. */
    font-variant-numeric: tabular-nums;
    max-width: 100%;
    /* Wrap rather than truncate: on a narrow tile the unit drops to the next
       line ("49.23" / "%"), and the row grows to fit. A clipped number is a
       wrong number. */
    overflow-wrap: break-word;
  }

  /* Its unit: 20% smaller again, and not bold. */
  .value .unit {
    font-size: calc(var(--ui-value-size, 0.99rem) * 0.8);
    font-weight: 400;
    margin-left: 0.15em;
  }

  /* Secondary readings (humidity, dew point, …): quiet, not bold. */
  .value.secondary {
    font-size: var(--ui-secondary-size, 0.924rem);
    font-weight: 400;
  }

  .value.secondary .unit {
    font-size: calc(var(--ui-secondary-size, 0.924rem) * 0.8);
  }

  /* The detail page is the enlarged tile: its number carries the row, so it is
     bold there even when the tile keeps a secondary reading quiet. */
  .value.modal {
    font-weight: 700;
  }

  .value.action {
    padding: 1px 8px;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-pill);
    background-color: var(--surface-container);
    color: inherit;
    cursor: pointer;
  }

  .value.action:hover {
    border-color: var(--primary-color);
  }
</style>
