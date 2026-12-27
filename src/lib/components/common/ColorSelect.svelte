<script lang="ts">
  import { isHexColor } from "#lib/config/appearance.ts";
  import { BADGE_COLORS, resolveColorToken } from "#lib/config/rule-ops.ts";

  /** One colour control for every editor: a default/none entry, the theme
   *  palette with a swatch per entry, and a custom value (colour input plus a
   *  free-text field for any CSS colour). Stored values are palette tokens
   *  (`var(--danger-color)`) or raw CSS; older names ("danger") still resolve. */
  let {
    value = undefined,
    onChange,
    label,
    defaultLabel = "default",
    customDefault = "#494bd6",
  }: {
    value?: string;
    onChange: (value: string | undefined) => void;
    /** Accessible name of the control, e.g. "Badge colour". */
    label: string;
    defaultLabel?: string;
    customDefault?: string;
  } = $props();

  let open = $state(false);
  /** The custom inputs stay open only while the user is working on them: a
   *  custom value in the trigger is enough to show the choice. */
  let editing = $state(false);
  let root = $state<HTMLElement>();

  const entries = $derived(Object.entries(BADGE_COLORS));
  const token = $derived(resolveColorToken(value));
  const name = $derived(
    token ? (entries.find(([, entry]) => entry === token)?.[0] ?? token) : "",
  );
  const custom = $derived(Boolean(value) && !token);
  const display = $derived(value ? name || value : defaultLabel);

  function pick(next: string | undefined): void {
    open = false;
    editing = false;
    onChange(next);
  }

  function pickCustom(): void {
    open = false;
    if (!custom) onChange(customDefault);
    editing = true;
  }

  /** Done with the custom inputs; an empty field clears the colour. */
  function commitCustom(): void {
    editing = false;
    if (!value?.trim()) onChange(undefined);
  }

  let pressInside = false;

  function isInside(event: MouseEvent): boolean {
    if (!root) return false;
    const path =
      typeof event.composedPath === "function" ? event.composedPath() : [];
    return path.includes(root) || root.contains(event.target as Node);
  }

  function onPointerDown(event: MouseEvent): void {
    if (!root) return;
    if (isInside(event)) {
      pressInside = true;
      return;
    }
    pressInside = false;
    open = false;
    if (editing) commitCustom();
    editing = false;
  }

  function onPointerUp(): void {
    if (!pressInside) return;
    // The click event follows pointerup in the same task; clear the guard if
    // no click fires (e.g. after a drag selection).
    setTimeout(() => {
      pressInside = false;
    }, 0);
  }

  /** A drag selection that starts in the field and ends outside must not
   *  click whatever sits under the pointer. */
  function onClickCapture(event: MouseEvent): void {
    if (!pressInside) return;
    pressInside = false;
    if (isInside(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window
  onpointerdown={onPointerDown}
  onpointerup={onPointerUp}
  onclickcapture={onClickCapture}
  onkeydown={(e) => {
    if (e.key === "Escape") {
      open = false;
      editing = false;
    }
  }}
/>

<div class="color-select" bind:this={root}>
  <button
    type="button"
    class="trigger"
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => {
      open = !open;
      editing = false;
    }}
  >
    <span class="swatch" class:empty={!value} style:background={value ?? ""}
    ></span>
    <span class="text" title={display}>{display}</span>
  </button>

  {#if open}
    <div class="list" role="listbox" aria-label={label}>
      <button
        type="button"
        role="option"
        aria-selected={!value}
        class="option"
        onclick={() => pick(undefined)}
      >
        <span class="name">{defaultLabel}</span>
        <span class="swatch empty"></span>
      </button>
      {#each entries as [entryName, entryToken] (entryName)}
        <button
          type="button"
          role="option"
          aria-selected={entryToken === token}
          class="option"
          onclick={() => pick(entryToken)}
        >
          <span class="name">{entryName}</span>
          <span class="swatch" style:background={entryToken}></span>
        </button>
      {/each}
      <button
        type="button"
        role="option"
        aria-selected={custom}
        class="option"
        onclick={pickCustom}
      >
        <span class="name">custom…</span>
        <span class="swatch" style:background={custom ? value : ""}></span>
      </button>
    </div>
  {/if}

  {#if editing}
    <div class="custom">
      <input
        type="color"
        aria-label={`${label} picker`}
        value={isHexColor(value) ? value : customDefault}
        oninput={(e) => onChange(e.currentTarget.value)}
      />
      <input
        type="text"
        aria-label={`${label} value`}
        value={value ?? ""}
        placeholder={customDefault}
        oninput={(e) => onChange(e.currentTarget.value.trim())}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitCustom();
          }
        }}
      />
    </div>
  {/if}
</div>

<style>
  .color-select {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .trigger {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    min-width: 0;
    padding: 0.2rem 0.35rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-color);
    color: var(--text-color);
    font: inherit;
    font-size: var(--body-sm);
    text-align: left;
    cursor: pointer;
  }

  .trigger:hover {
    background: var(--surface-container-low);
  }

  .text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .swatch {
    flex: 0 0 auto;
    width: 16px;
    height: 16px;
    border: 1px solid var(--border-color);
    border-radius: 3px;
  }

  .swatch.empty {
    background: repeating-linear-gradient(
      45deg,
      transparent 0 3px,
      var(--border-color) 3px 4px
    );
  }

  .list {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    min-width: 100%;
    max-height: 16rem;
    overflow: auto;
    padding: 2px;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-color);
    box-shadow: var(--shadow-normal);
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.4rem;
    border: 0;
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
    color: var(--text-color);
    font: inherit;
    font-size: var(--body-sm);
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
  }

  .option:hover,
  .option[aria-selected="true"] {
    background: var(--surface-container);
  }

  .name {
    flex: 1 1 auto;
  }

  .custom {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .custom input[type="color"] {
    flex: 0 0 auto;
    width: 34px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
  }

  .custom input[type="text"] {
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
