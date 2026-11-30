<script lang="ts">
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import PluginPagesList from "#lib/components/plugins/PluginPagesList.svelte";
  import TemplateSection from "#lib/components/templates/TemplateSection.svelte";
  import {
    templateGroup,
    type TemplateKind,
  } from "#lib/config/template-file.ts";
  import {
    SETTINGS_TABS,
    resolveSettingsTab,
    type SettingsTab,
  } from "#lib/config/settings-tabs.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import PinGate from "#lib/iplugin/PinGate.svelte";
  import type { IPluginContext } from "#lib/iplugin/context.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import ioPackage from "../../../io-package.json";

  let { context }: { context: IPluginContext } = $props();

  function queryParam(name: string): string {
    const fromSearch = new URLSearchParams(globalThis.location.search).get(name);
    if (fromSearch) return fromSearch;
    const hash = globalThis.location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    return new URLSearchParams(query).get(name) ?? "";
  }

  const saved = readView("/iplugins/settings");
  const initial = resolveSettingsTab(queryParam("tab"), saved?.tab);
  let tabValue = $state<SettingsTab | null>(initial);
  const tab = $derived(tabValue ?? "interface");
  let templateFocus = $state<{ kind: TemplateKind; id: string } | null>(null);

  const connected = $derived(ioBroker.connected === 1);

  $effect(() => {
    patchView("/iplugins/settings", { tab });
  });

  $effect(() => {
    if (!context.embedded) return;
    globalThis.parent.postMessage(
      { type: "query", query: { tab } },
      globalThis.location.origin,
    );
  });

  function navigate(path: string): void {
    if (context.embedded) {
      globalThis.parent.postMessage(
        { type: "navigate", path },
        globalThis.location.origin,
      );
      return;
    }
    globalThis.location.href = `${context.appBase}#${path}`;
  }

  function onImported(kind: TemplateKind, id: string): void {
    templateFocus = { kind, id };
    tabValue = templateGroup(kind);
  }
</script>

<svelte:head>
  <title>Settings - iHome</title>
</svelte:head>

{#snippet settingsBody()}
  <div class="settings-tool" class:wide={tab === "plugins" || tab === "pages"}>
    <div class="items">
      <OptionTabs
        bind:value={tabValue}
        tabs={SETTINGS_TABS}
        label="Settings section"
        collapsible={false}
        showHint={false}
      />
    </div>

    {#if tab === "interface"}
      <p class="about-line text-muted">
        iHome v{ioPackage.common.version} — Visual interface for ioBroker smart
        home control
      </p>
      <InterfaceSettings />
    {:else if tab === "plugins"}
      <div class="card empty-state">
        <p class="text-muted">
          Plugin management will live here. Until then, use the plugin manager.
        </p>
        <a
          class="btn btn-primary btn-sm"
          href={`${context.appBase}iplugins/plugins.html`}
          target="_blank"
          rel="noreferrer">Open plugin manager</a
        >
      </div>
    {:else if tab === "pages"}
      <PluginPagesList onNavigate={navigate} />
    {:else if tab === "code"}
      <TemplateSection
        group="code"
        focus={templateFocus}
        {onImported}
        onNavigate={navigate}
      />
    {:else if tab === "templates"}
      <TemplateSection
        group="templates"
        focus={templateFocus}
        {onImported}
        onNavigate={navigate}
      />
    {:else if tab === "icons"}
      <TemplateSection
        group="icons"
        focus={templateFocus}
        {onImported}
        onNavigate={navigate}
      />
    {:else}
      <ServerSettings section={tab} />
    {/if}
  </div>
{/snippet}

{#if !context.embedded}
  <header class="tool-bar">
    <span class="tool-title">Settings</span>
    <span class="hint text-muted"
      >{connected ? "Connected" : "Connecting…"}</span
    >
    <button type="button" class="btn btn-sm" onclick={() => navigate("/")}>
      iHome
    </button>
  </header>
  <PinGate onClose={() => navigate("/")}>
    {@render settingsBody()}
  </PinGate>
{:else}
  {@render settingsBody()}
{/if}

<style>
  :global(body) {
    margin: 0;
    background: var(--surface-color);
    color: var(--text-color);
    font-family: var(--font-body, Inter, sans-serif);
  }

  .tool-bar {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.6rem 1rem;
    border-bottom: 1px solid var(--border-color);
    background: var(--surface-container-low);
  }

  .tool-title {
    font-weight: 700;
    font-size: 1rem;
    margin-right: auto;
  }

  .settings-tool {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding: 0.75rem;
  }

  .settings-tool.wide {
    max-width: 1200px;
  }

  .about-line {
    margin: 0;
    font-size: var(--body-sm);
  }

  .empty-state {
    padding: 2rem;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
  }

  .settings-tool :global(.ui-page),
  .settings-tool :global(.server-page) {
    width: 100%;
    max-width: 100%;
    margin: 0;
  }
</style>
