<script lang="ts">
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import { patchView, readView } from "#lib/stores/page-view.ts";

  type Tab = "interface" | "connection" | "security" | "push" | "about";

  const tabs = [
    {
      id: "interface",
      label: "Interface",
      hint: "Theme, colours, tile text and tile size.",
    },
    {
      id: "connection",
      label: "Connection",
      hint: "Broker address, admin page and namespace.",
    },
    {
      id: "security",
      label: "Security",
      hint: "PIN, external sessions and Caddy services.",
    },
    {
      id: "push",
      label: "Phone",
      hint: "Push notification keys and devices.",
    },
    {
      id: "about",
      label: "About",
      hint: "Version and build information.",
    },
  ];

  function requestedTab(): Tab | undefined {
    const hash = globalThis.location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const value = new URLSearchParams(query).get("tab");
    if (value === "server") return "connection";
    return value === "interface" ||
      value === "connection" ||
      value === "security" ||
      value === "push" ||
      value === "about"
      ? value
      : undefined;
  }

  const saved = readView("/setup");
  const initial: Tab =
    requestedTab() ??
    (saved?.tab === "server"
      ? "connection"
      : saved?.tab === "connection" ||
          saved?.tab === "security" ||
          saved?.tab === "push" ||
          saved?.tab === "about" ||
          saved?.tab === "interface"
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
  <div class="item sticky-page-head">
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
    <ServerSettings section={tab} />
  {/if}
</div>

<style>
  .setup-page {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
  }

  /* The settings panels keep their own readable cap when used standalone; in
     Setup they fill the shell so the tab strip and content share one width. */
  .setup-page :global(.ui-page),
  .setup-page :global(.server-page) {
    width: 100%;
    max-width: 100%;
    margin: 0;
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
