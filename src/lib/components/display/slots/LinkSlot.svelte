<script lang="ts">
  import Icon from "#lib/components/common/Icon.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { frameUrl, safeFrameUrl } from "#lib/config/frame-url.ts";
  import { renderHtmlTemplate } from "#lib/config/html-template.ts";
  import {
    placeholderValue,
    subscribePlaceholders,
  } from "#lib/slot-placeholders.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
  import type { Slot } from "#lib/types/display.ts";

  /**
   * An icon/name pair that opens a URL. The URL comes from a state source or
   * the fixed `options.url`; `{{Constant}}`, `{{Variable}}`, `{{base}}` and
   * `{{origin}}` are substituted like the frame slot, so a management page
   * address can live in the variable library.
   */
  let {
    slot,
    icon,
    showLabel = true,
  }: {
    slot: Slot;
    icon?: { glyph: string; color?: string; disabled?: boolean; size?: number };
    /** The label's own home: the tile may show the link icon alone. */
    showLabel?: boolean;
  } = $props();

  const stateId = $derived(
    slot.source &&
      typeof slot.source === "object" &&
      slot.source.kind === "state"
      ? stateIdFor(slot.source.stateId, getVariables())
      : "",
  );
  const stateValue = $derived(
    stateId ? ioBroker.states.get(stateId)?.val : undefined,
  );
  const rawUrl = $derived(
    stateId && typeof stateValue === "string" && stateValue.trim()
      ? stateValue
      : typeof slot.options?.url === "string"
        ? slot.options.url
        : "",
  );
  $effect(() => {
    subscribePlaceholders(rawUrl);
    if (stateId) registerProgramStateId(stateId);
  });
  const href = $derived.by(() => {
    const text = renderHtmlTemplate(rawUrl, placeholderValue).trim();
    if (!text) return "";
    const checked = safeFrameUrl(text);
    if (!checked) return "";
    return frameUrl(checked, {
      dev: import.meta.env.DEV,
      origin: import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
      pageOrigin: location.origin,
    });
  });
  const newTab = $derived(slot.options?.newTab === true);
  const shownIcon = $derived(
    icon?.glyph ??
      (slot.icon?.enabled !== false ? slot.icon?.glyph : undefined),
  );
  const label = $derived(slot.label || "Link");
</script>

{#if href}
  <a
    class="slot-link"
    {href}
    target={newTab ? "_blank" : undefined}
    rel={newTab ? "noopener noreferrer" : undefined}
    title={label}
    aria-label={label}
    onclick={(event) => event.stopPropagation()}
  >
    {#if shownIcon}
      <Icon
        value={shownIcon}
        size={icon?.size ?? 18}
        dim={icon?.disabled}
        data={{ $color: icon?.color }}
      />
    {/if}
    {#if showLabel}<span>{label}</span>{/if}
  </a>
{:else}
  <span class="slot-link empty" title="No link URL set">
    {#if shownIcon}
      <Icon value={shownIcon} size={18} />
    {/if}
    {#if showLabel}<span>{label}</span>{/if}
  </span>
{/if}

<style>
  .slot-link {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 100%;
    color: var(--primary-color);
    text-decoration: none;
    font-size: var(--body-sm);
    font-weight: 600;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .slot-link:hover {
    text-decoration: underline;
  }

  .slot-link.empty {
    color: var(--text-muted);
    cursor: default;
  }

  .slot-link.empty:hover {
    text-decoration: none;
  }
</style>
