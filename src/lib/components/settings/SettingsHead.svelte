<script lang="ts">
  import type { Snippet } from "svelte";
  import HelpSection from "#lib/components/templates/HelpSection.svelte";

  /** The first row of a settings tab: icon + title, optional actions, and a
   *  fold-out description/help. It keeps the dimmed open surface even closed. */
  let {
    icon,
    title,
    open = $bindable(false),
    alwaysOpen = false,
    help,
    description = "",
    actions,
  }: {
    icon: string;
    title: string;
    open?: boolean;
    /** A single-section page: show the description permanently, no fold. */
    alwaysOpen?: boolean;
    /** Markdown help, rendered with the shared help component. */
    help?: string;
    /** Plain description; blank lines separate paragraphs. */
    description?: string;
    /** Buttons on the right of the row (rendered inside `.item-actions`). */
    actions?: Snippet;
  } = $props();

  function toggle(): void {
    open = !open;
  }

  /** A click on the row toggles it; buttons and links do not. */
  function onLine(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, .item-actions")) return;
    toggle();
  }
</script>

<div class="item page-head" class:open={alwaysOpen || open}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="item-line"
    class:static-line={alwaysOpen}
    onclick={alwaysOpen ? undefined : onLine}
  >
    <span class="material-symbols-outlined page-icon" aria-hidden="true"
      >{icon}</span
    >
    {#if alwaysOpen}
      <span class="name">{title}</span>
    {:else}
      <button type="button" class="name" aria-expanded={open} onclick={toggle}
        >{title}</button
      >
    {/if}
    {#if actions}
      <span class="item-actions">
        {@render actions()}
      </span>
    {/if}
  </div>
  {#if alwaysOpen || open}
    <div class="item-editor">
      {#if help}
        <HelpSection {help} static plain />
      {:else if description}
        {#each description.split("\n\n") as paragraph (paragraph)}
          <p class="hint text-muted">{paragraph}</p>
        {/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .page-icon {
    font-size: 20px;
    color: var(--primary-color);
    font-variation-settings:
      "FILL" 1,
      "wght" 700;
  }

  .item.page-head {
    background: var(--row-hover);
  }

  .static-line {
    cursor: default;
  }

  .item-editor p:last-child {
    margin-bottom: 0;
  }
</style>
