<script lang="ts">
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import { patchView, readView } from "#lib/stores/page-view.ts";

  type Tab = "interface" | "server";

  const tabs = [
    {
      id: "interface",
      label: "Interface",
      hint: "Theme, colours, tile text and tile size.",
    },
    {
      id: "server",
      label: "Server & Security",
      hint: "Connection, access, PIN, phone and history.",
    },
  ];

  function requestedTab(): Tab | undefined {
    const hash = globalThis.location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const value = new URLSearchParams(query).get("tab");
    return value === "interface" || value === "server" ? value : undefined;
  }

  const saved = readView("/setup");
  const initial: Tab =
    requestedTab() ??
    (saved?.tab === "server" || saved?.tab === "interface"
      ? saved.tab
      : "interface");
  let tabValue = $state<Tab | null>(initial);
  const tab = $derived(tabValue ?? "interface");

  $effect(() => {
    patchView("/setup", { tab });
  });
</script>

<svelte:head>
  <title>Setup - iHome</title>
</svelte:head>

<div class="setup-page">
  <div class="item">
    <div class="item-line title-line">
      <div class="tabs-line">
        <OptionTabs
          bind:value={tabValue}
          label="Setup section"
          {tabs}
          collapsible={false}
          showHint={false}
        />
      </div>
    </div>
  </div>

  {#if tab === "interface"}
    <InterfaceSettings />
  {:else}
    <ServerSettings />
  {/if}
</div>

<style>
  .setup-page {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .title-line {
    cursor: default;
  }

  .tabs-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
</style>
