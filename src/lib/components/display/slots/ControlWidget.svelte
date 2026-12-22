<script lang="ts">
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { enumWriteValue, writeControl } from "#lib/utils/control-write.ts";
  import { splitReading } from "#lib/config/format.ts";
  import { time } from "#lib/time.svelte.js";
  import {
    effectiveWidget,
    normalizeStates,
    unitFor,
  } from "#lib/config/state-meta.ts";
  import { levelRange, levelValueSide } from "#lib/config/features.ts";
  import { valueShown } from "#lib/config/tile-parts.ts";
  import type { EnrichedControl, Widget } from "#lib/types/device.ts";

  let {
    control,
    options = {},
    home = "tile",
    widget: widgetOverride,
    label,
    style,
  }: {
    control: EnrichedControl;
    /** The slot's own knobs (min/max/step): what the user set in the tile editor. */
    options?: Record<string, unknown>;
    /** Which surface renders this control: the tile or the detail page. */
    home?: "tile" | "modal";
    /** The slot kind the tile asked for; it wins over the control feature. */
    widget?: Widget;
    /** The slot's caption, used as the button text when it is a button. */
    label?: string;
    /** The slot's resolved rule style: tints and backgrounds the button. */
    style?: { color?: string; background?: string };
  } = $props();

  function truthy(v: unknown): boolean {
    return v === true || v === "true" || v === 1 || v === "1";
  }

  /** `lock` is for toggles: one press must mean one change of state, never two. */
  function write(value: unknown, lock = false) {
    writeControl(ioBroker, control, value, Date.now(), {
      // The lock is the *value*: released as soon as the broker confirms it.
      lockMs: lock ? 3000 : 0,
    });
  }

  function enumOptions(): { value: string; label: string }[] {
    // The corrected map wins over the broker object (spec §6); raw states carry
    // their own states through the resolver.
    const states = normalizeStates(
      control.meta?.states ?? control.states ?? control.object?.common?.states,
    );
    return states
      ? Object.entries(states).map(([value, label]) => ({ value, label }))
      : [];
  }

  const common = $derived(
    (control.object?.common ?? {}) as Record<string, any>,
  );
  const range = $derived(
    levelRange((control.meta ?? common) as Record<string, unknown>, options),
  );

  /** The body's own homes; absent = both. `hideValue` turns it off entirely. */
  const showValue = $derived(valueShown(options, home));

  /** The value under the thumb while a drag is in flight; `null` = live value. */
  let dragValue = $state<number | null>(null);
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const levelSide = $derived(
    levelValueSide(dragValue ?? control.liveValue, range),
  );

  function settle(value: number): void {
    write(value);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => (dragValue = null), 1500);
  }

  $effect(() => {
    if (dragValue !== null && Number(control.liveValue) === dragValue) {
      clearTimeout(settleTimer);
      dragValue = null;
    }
  });
  /** A read-only level or multistate is a reading, not a disabled input. */
  const widget = $derived(
    (widgetOverride === "level" || widgetOverride === "enum") &&
      control.writable !== true
      ? "value"
      : (widgetOverride ??
          (control.writable === true &&
          control.type === "boolean" &&
          (control.widget ?? "value") === "value"
            ? "switch"
            : effectiveWidget(control.widget, control.writable === true))),
  );

  // Keep a drag on a slider from reaching the tile underneath it.
  function stop(e: Event) {
    e.stopPropagation();
  }
</script>

<!-- The reading with its effective unit and states labels, split so the detail
     page can bold the number without bolding the unit. -->
{#snippet reading(value: unknown)}
  {@const r = splitReading(
    value,
    unitFor(undefined, control.meta?.unit, control.unit),
    undefined,
    normalizeStates(control.meta?.states ?? control.states),
    control.meta?.role ?? control.role,
    time.now,
  )}
  <span class="num">{r.value}</span>{#if r.unit}<span class="unit"
      >{r.unit}</span
    >{/if}
{/snippet}

{#if !control.available && control.kind !== "virtual"}
  <span class="text-muted">unavailable</span>
{:else if showValue && widget === "switch"}
  <button
    type="button"
    class="btn"
    disabled={!control.writable}
    style:color={style?.color}
    style:background-color={style?.background}
    style:border-color={style?.color ?? style?.background}
    onclick={(e) => {
      e.stopPropagation();
      write(!truthy(control.liveValue), true);
    }}
  >
    {truthy(control.liveValue) ? "On" : "Off"}
  </button>
{:else if widget === "level"}
  <div class="level">
    <div class="level-track">
      <input
        type="range"
        aria-label={control.label || control.feature}
        min={range.min}
        max={range.max}
        step={range.step}
        value={control.liveValue ?? 0}
        disabled={!control.writable}
        onpointerdown={stop}
        onclick={stop}
        oninput={(e) => (dragValue = Number(e.currentTarget.value))}
        onchange={(e) => settle(Number(e.currentTarget.value))}
        onblur={() => (dragValue = null)}
      />
      {#if showValue}
        <span
          class="level-value"
          class:modal={home === "modal"}
          class:left={levelSide === "left"}
          class:right={levelSide === "right"}
          class:center={levelSide === "center"}
          >{@render reading(dragValue ?? control.liveValue)}</span
        >
      {/if}
    </div>
  </div>
{:else if showValue && widget === "color"}
  <input
    class="color"
    type="color"
    aria-label={control.label || control.feature}
    value={control.liveValue ?? "#000000"}
    disabled={!control.writable}
    onpointerdown={stop}
    onclick={stop}
    onchange={(e) => write(e.currentTarget.value)}
  />
{:else if showValue && widget === "enum"}
  <select
    aria-label={control.label || control.feature}
    value={String(control.liveValue ?? "")}
    disabled={!control.writable}
    onpointerdown={stop}
    onclick={stop}
    onchange={(e) =>
      write(
        enumWriteValue(
          control.meta?.type ?? control.type ?? control.object?.common?.type,
          e.currentTarget.value,
        ),
      )}
  >
    {#each enumOptions() as opt (opt.value)}
      <option value={opt.value}>{opt.label}</option>
    {/each}
  </select>
{:else if showValue && widget === "button"}
  <button
    type="button"
    class="btn"
    aria-label={label || control.label || control.feature}
    disabled={!control.writable}
    style:color={style?.color}
    style:background-color={style?.background}
    style:border-color={style?.color ?? style?.background}
    onclick={(e) => {
      e.stopPropagation();
      write(true, true);
      // A button state is momentary: release it again, so adapters that expect
      // a pulse do not see a stuck "on".
      setTimeout(() => write(false), 300);
    }}
  >
    {label || "Press"}
  </button>
{:else if showValue}
  <span class="mono" class:modal={home === "modal"}
    >{@render reading(control.liveValue)}</span
  >
{/if}

<style>
  .btn {
    padding: 2px 10px;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-pill);
    background-color: var(--surface-container);
    color: var(--text-color);
    font-size: var(--body-sm);
    cursor: pointer;
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .level {
    display: block;
    min-width: 0;
    width: 100%;
  }

  /* The track is the label's box: centring the value on it stays right even
     though the bottom gap is larger. The native range's 8px vertical padding
     and 2px margin are the gap that made the slider look detached from its
     icon; the top is pulled in more than the bottom. */
  .level-track {
    position: relative;
    width: 100%;
    margin: -2px 0 5px;
  }

  .level-track input {
    display: block;
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: 0;
  }

  /* The reading sits over the track, out of the drag's way. */
  .level-value {
    position: absolute;
    top: 50%;
    pointer-events: none;
    font-family: var(--ui-font-value, var(--font-family));
    font-size: var(--body-lg);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--text-color);
    background-color: var(--surface-container-high-translucent);
    border-radius: var(--border-radius-pill);
    padding: 0 0.25rem;
    text-shadow:
      0 0 3px var(--surface-color),
      0 0 1px var(--surface-color);
  }

  .level-value .num {
    font-weight: 600;
  }

  .level-value.left {
    left: 0;
    transform: translateY(-50%);
  }

  .level-value.right {
    right: 0;
    transform: translateY(-50%);
  }

  .level-value.center {
    left: 50%;
    transform: translate(-50%, -50%);
  }

  .color {
    width: 100%;
    min-width: 2rem;
    height: 22px;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
  }

  select {
    max-width: 100%;
    font-size: var(--body-sm);
  }

  .mono {
    font-family: var(--ui-font-value, var(--font-family));
    font-size: var(--body-sm);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* The detail page is the enlargement of the tile: its numbers carry the row,
     so they are bold there while the tile keeps its quiet readings. The unit
     stays light either way. */
  .level-value.modal .num,
  .mono.modal .num {
    font-weight: 700;
  }

  .unit {
    font-weight: 400;
    margin-left: 0.15em;
  }
</style>
