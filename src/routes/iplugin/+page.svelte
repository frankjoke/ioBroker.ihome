<script lang="ts">
  import { onMount } from "svelte";
  import {
    loadIPluginIndex,
    type IPluginIndex,
  } from "#lib/iplugin/manifest.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { effectiveTheme, themeStorage } from "#lib/theme.svelte.js";
  import IPluginHost from "#lib/components/iplugins/IPluginHost.svelte";

  let index = $state<IPluginIndex | null>(null);
  let error = $state("");
  let loading = $state(true);
  const base = new URL("./", globalThis.location.href).href;
  const namespace = $derived(ioBroker.namespace || "ihome.0");
  const theme = $derived(
    effectiveTheme(themeStorage.theme) as "light" | "dark",
  );

  onMount(() => {
    void loadIPluginIndex(base)
      .then((value) => {
        index = value;
        if (!value) error = "No iPlugins index is available.";
      })
      .catch((failure) => {
        error = failure instanceof Error ? failure.message : String(failure);
      })
      .finally(() => {
        loading = false;
      });
  });
</script>

<svelte:head>
  <title>iPlugins - iHome</title>
</svelte:head>

<div class="iplugins-page">
  {#if loading}
    <p class="hint text-muted">Loading iPlugins…</p>
  {:else}
    <IPluginHost {index} {error} {base} {namespace} {theme} />
  {/if}
</div>

<style>
  .iplugins-page {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1rem;
  }
</style>
