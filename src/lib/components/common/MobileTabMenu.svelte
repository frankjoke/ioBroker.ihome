<script lang="ts">
  import { tick } from "svelte";

  let {
    tabs,
    current,
    label,
    variant = "option",
    onselect,
  }: {
    tabs: readonly {
      id: string;
      label: string;
      hint?: string;
      icon?: string;
      disabled?: boolean;
    }[];
    current: string | null;
    label: string;
    variant?: "option" | "bar";
    onselect: (id: string) => void;
  } = $props();

  const panelId = $props.id();
  let open = $state(false);
  let root = $state<HTMLElement>();
  let button = $state<HTMLButtonElement>();

  const active = $derived(
    tabs.find((tab) => tab.id === current) ?? tabs[0],
  );

  function close(): void {
    if (!open) return;
    open = false;
    void tick().then(() => button?.focus());
  }

  function select(id: string): void {
    onselect(id);
    close();
  }

  // A selection or another tab change closes the disclosure.
  $effect(() => {
    current;
    open = false;
  });
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape") close();
  }}
  onclick={(event) => {
    if (!open) return;
    const target = event.target as Node | null;
    if (target && root?.contains(target)) return;
    close();
  }}
  onblur={() => (open = false)}
/>

<div class="mobile-tab-menu" class:bar={variant === "bar"} bind:this={root}>
  <button
    type="button"
    class="mobile-tab-button"
    bind:this={button}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={panelId}
    aria-label={`${label}: ${active?.label ?? ""}`}
    title={label}
    onclick={() => (open = !open)}
  >
    <span class="material-symbols-outlined" aria-hidden="true">menu</span>
    <span class="mobile-tab-label">{active?.label ?? label}</span>
  </button>

  {#if open}
    <div id={panelId} class="mobile-tab-panel" role="menu" aria-label={label}>
      {#each tabs as tab (tab.id)}
        <button
          type="button"
          class="mobile-tab-item"
          class:active={tab.id === current}
          role="menuitem"
          aria-current={tab.id === current ? "true" : undefined}
          title={tab.hint ?? tab.label}
          disabled={tab.disabled === true}
          onclick={() => select(tab.id)}
        >
          {#if tab.icon}
            <span class="material-symbols-outlined" aria-hidden="true"
              >{tab.icon}</span
            >
          {/if}
          <span>{tab.label}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .mobile-tab-menu {
    display: none;
    position: relative;
    align-items: center;
    min-width: 0;
  }

  @media (max-width: 640px) {
    .mobile-tab-menu {
      display: inline-flex;
    }
  }

  .mobile-tab-button {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2rem;
    padding: 0.3rem 0.65rem;
    border: 1px solid var(--border-color);
    border-bottom: none;
    border-radius: 6px 6px 0 0;
    margin-bottom: -1px;
    background: var(--surface-color);
    color: var(--primary-color);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }

  .mobile-tab-menu.bar .mobile-tab-button {
    padding: 7px 14px 5px;
    border-radius: 11px 11px 0 0;
    margin-bottom: 0;
    background: transparent;
    color: var(--text-color);
  }

  .mobile-tab-button .material-symbols-outlined {
    font-size: 18px;
  }

  .mobile-tab-label {
    max-width: 45vw;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mobile-tab-panel {
    position: absolute;
    top: calc(100% + 0.35rem);
    left: 0;
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 15rem;
    max-width: min(20rem, calc(100vw - 1.5rem));
    max-height: min(70vh, 32rem);
    overflow-y: auto;
    padding: 0.3rem;
    background: var(--surface-container-lowest);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-md, 12px);
    box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
  }

  .mobile-tab-item {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    padding: 0.55rem 0.6rem;
    border: 0;
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
    color: var(--text-color);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .mobile-tab-item:hover:not(:disabled) {
    background: var(--surface-container);
  }

  .mobile-tab-item.active {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .mobile-tab-item:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .mobile-tab-item .material-symbols-outlined {
    font-size: 18px;
  }
</style>
