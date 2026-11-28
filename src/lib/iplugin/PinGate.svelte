<script lang="ts">
  import type { Snippet } from "svelte";
  import PinModal from "#lib/components/common/PinModal.svelte";
  import {
    configNeedsPin,
    effectivePin,
    isUnlocked,
    unlock,
  } from "#lib/config/pin.svelte.ts";
  import { getSettings } from "#lib/stores/settings.svelte.ts";

  let {
    children,
    onClose,
  }: {
    children?: Snippet;
    onClose?: () => void;
  } = $props();

  const settings = $derived(getSettings());
  const locked = $derived(
    configNeedsPin(false, isUnlocked(), settings.pinDisabled === true),
  );
</script>

{#if locked}
  <PinModal
    title="iPlugin locked"
    hint="Enter the iHome PIN to open this configuration."
    expected={effectivePin(settings.pin)}
    onSubmit={() => unlock()}
    onCancel={() => onClose?.()}
  />
{:else}
  {@render children?.()}
{/if}
