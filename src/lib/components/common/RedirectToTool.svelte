<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { legacyToolTarget } from "#lib/iplugin/tool-links.ts";

  let {
    source = "",
  }: {
    /** Explicit route for real-path redirects; defaults to the current hash. */
    source?: string;
  } = $props();

  onMount(() => {
    const from =
      source || globalThis.location.hash || globalThis.location.pathname;
    const target = legacyToolTarget(from);
    if (target) void goto(`#${target}`, { replaceState: true });
  });
</script>

<svelte:head>
  <title>Settings - iHome</title>
</svelte:head>

<p class="hint text-muted">Opening Settings…</p>
