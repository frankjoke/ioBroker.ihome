<script lang="ts">
  import Icon from "#lib/components/common/Icon.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
  import {
    placeholderValue,
    subscribePlaceholders,
  } from "#lib/slot-placeholders.ts";
  import {
    linkEnvironment,
    linkStateId,
    linkTarget,
  } from "#lib/config/link-target.ts";
  import type { Slot } from "#lib/types/display.ts";

  /**
   * An icon/name pair that opens a URL. The URL comes from a state source or
   * the fixed `options.url`; a raw dotted state id, `{{Variable}}`, `{{base}}`
   * and `{{origin}}` are substituted like the frame slot, so a management page
   * address can live in the variables list.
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
    linkStateId(slot, (ref) => stateIdFor(ref, getVariables())),
  );
  const stateValue = $derived(
    stateId ? ioBroker.states.get(stateId)?.val : undefined,
  );
  const target = $derived(
    linkTarget(slot, stateValue, placeholderValue, linkEnvironment()),
  );
  $effect(() => {
    subscribePlaceholders(target.rawUrl);
    if (stateId) registerProgramStateId(stateId);
  });
  const shownIcon = $derived(icon?.glyph);
  const label = $derived(target.label);
</script>

{#if target.href}
  <a
    class="slot-link"
    href={target.href}
    target={target.newTab ? "_blank" : undefined}
    rel={target.newTab ? "noopener noreferrer" : undefined}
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
