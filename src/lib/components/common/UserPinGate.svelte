<script lang="ts">
  import PinModal from "#lib/components/common/PinModal.svelte";
  import { derivePin, type PinDef } from "#lib/config/pin-pattern.ts";

  let {
    pin,
    title,
    hint,
    onSubmit,
    onCancel,
  }: {
    pin: PinDef;
    title: string;
    hint?: string;
    onSubmit: (entry: string) => void;
    onCancel?: () => void;
  } = $props();

  let now = $state(new Date());
  $effect(() => {
    const timer = setInterval(() => (now = new Date()), 15_000);
    return () => clearInterval(timer);
  });
  const expected = $derived(derivePin(pin, now));
</script>

{#if expected}
  <PinModal
    {title}
    {hint}
    {expected}
    onSubmit={(entry) => onSubmit(entry)}
    onCancel={() => onCancel?.()}
  />
{:else}
  <p class="text-danger hint">The PIN is not valid at the current time.</p>
{/if}
