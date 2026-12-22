<script lang="ts">
  import type { Snippet } from "svelte";
  import UserPinGate from "#lib/components/common/UserPinGate.svelte";
  import {
    configGateNeeded,
    getActiveUser,
    unlockConfig,
  } from "#lib/config/access.svelte.ts";

  let {
    children,
    onClose,
  }: {
    children?: Snippet;
    onClose?: () => void;
  } = $props();

  const activeUser = $derived(getActiveUser());
  const locked = $derived(configGateNeeded());
</script>

{#if locked && activeUser?.configPin}
  <UserPinGate
    pin={activeUser.configPin}
    title="iPlugin locked"
    hint="Enter the iHome PIN to open this configuration."
    onSubmit={(entry) => {
      unlockConfig(entry);
    }}
    onCancel={() => onClose?.()}
  />
{:else}
  {@render children?.()}
{/if}
