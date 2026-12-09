<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";
  import MobileTabMenu from "./MobileTabMenu.svelte";

  /** Tabbed options (UI-DESIGN §6): menu-bar tabs over a body, one group open at
   *  a time, and a hover hint on every tab. The caller supplies the groups and
   *  the open body, so the strip never repeats a group's name. */
  let {
    tabs,
    value = $bindable(null),
    label,
    collapsible = true,
    showHint = true,
    mobileMenu = false,
    children,
    actions,
    trailing,
    onchange,
  }: {
    tabs: readonly {
      id: T;
      label: string;
      hint: string;
      /** Optional Material symbol shown before the label. */
      icon?: string;
      disabled?: boolean;
    }[];
    /** The open tab; null = all closed. Bind it to keep the state. */
    value?: T | null;
    /** Accessible name of the strip. */
    label: string;
    /** True: clicking the open tab closes it. False: one tab is always open. */
    collapsible?: boolean;
    /** Print the open tab's hint under the strip on touch. Off when the host
     *  already explains the page (page headers). */
    showHint?: boolean;
    /** Collapse a tool's >3 page tabs into the phone pages menu. */
    mobileMenu?: boolean;
    /** The open group's body, called with the open id. */
    children?: Snippet<[T | null]>;
    /** Create actions on the right side of the tab line. */
    actions?: Snippet;
    /** A control that sits directly after the tabs, before the actions. */
    trailing?: Snippet;
    /** Called after a click with the new open id (null when closed). */
    onchange?: (value: T | null) => void;
  } = $props();

  /** The open tab's hint, also readable on touch where a tooltip cannot open. */
  const openHint = $derived(tabs.find((t) => t.id === value)?.hint);
  const mobile = $derived(mobileMenu && tabs.length > 3);
</script>

<div class="option-tabs-shell">
  <div class="option-tabs" class:mobile-tabs={mobile} aria-label={label}>
    {#if mobile}
      <MobileTabMenu
        {tabs}
        current={value}
        {label}
        onselect={(id) => {
          value = id as T;
          onchange?.(value);
        }}
      />
    {/if}
    {#each tabs as t (t.id)}
      <button
        type="button"
        class="option-tab"
        class:active={value === t.id}
        aria-expanded={value === t.id}
        aria-disabled={t.disabled === true}
        disabled={t.disabled === true}
        title={t.hint}
        onclick={() => {
          if (t.disabled) return;
          value = value === t.id ? (collapsible ? null : value) : t.id;
          onchange?.(value);
        }}
      >
        {#if t.icon}
          <span
            class="material-symbols-outlined option-tab-icon"
            aria-hidden="true">{t.icon}</span
          >
        {/if}
        {t.label}
      </button>
    {/each}
    {#if trailing}
      <div class="option-tabs-trailing">{@render trailing()}</div>
    {/if}
    {#if actions}
      <div class="option-tabs-actions">{@render actions()}</div>
    {/if}
  </div>
  {#if showHint && openHint}
    <p class="option-tab-hint touch-only">{openHint}</p>
  {/if}
  {@render children?.(value)}
</div>

<style>
  /* The strip and the body stay children of the host's own flex column, so the
     host's gap separates them like any other field. */
  .option-tabs-shell {
    display: contents;
  }

  .option-tab-hint {
    margin: 0;
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .option-tab-icon {
    font-size: 18px;
    line-height: 1;
    vertical-align: -3px;
    margin-right: 0.3rem;
  }

  .option-tabs-actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
    padding-bottom: 2px;
  }

  .option-tabs-trailing {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding-bottom: 2px;
  }

  @media (max-width: 640px) {
    .option-tabs.mobile-tabs .option-tab {
      display: none;
    }
  }
</style>
