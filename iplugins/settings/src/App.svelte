<script lang="ts">
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import PluginPagesList from "#lib/components/plugins/PluginPagesList.svelte";
  import PluginManagerPanel from "#lib/components/plugins/PluginManagerPanel.svelte";
  import HelpSection from "#lib/components/templates/HelpSection.svelte";
  import { PLUGIN_GUIDE } from "#lib/config/plugin-guide.ts";
  import { SECURITY_GUIDE } from "#lib/config/page-guides.ts";
  import ToastHost from "#lib/components/common/ToastHost.svelte";
  import TemplateSection from "#lib/components/templates/TemplateSection.svelte";
  import {
    templateGroup,
    type TemplateKind,
  } from "#lib/config/template-file.ts";
  import {
    SETTINGS_TABS,
    isSettingsTab,
    resolveSettingsTab,
    type SettingsTab,
  } from "#lib/config/settings-tabs.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import { isHostMessage } from "#lib/iplugin/messages.ts";
  import PinGate from "#lib/iplugin/PinGate.svelte";
  import type { IPluginContext } from "#lib/iplugin/context.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import ioPackage from "../../../io-package.json";

  let { context }: { context: IPluginContext } = $props();

  function queryParam(name: string): string {
    const fromSearch = new URLSearchParams(globalThis.location.search).get(
      name,
    );
    if (fromSearch) return fromSearch;
    const hash = globalThis.location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    return new URLSearchParams(query).get(name) ?? "";
  }

  const saved = readView("/iplugins/settings");
  const legacy = readView("/setup");
  const initial = resolveSettingsTab(
    queryParam("tab"),
    saved?.tab,
    legacy?.tab,
  );
  let tabValue = $state<SettingsTab | null>(initial);
  const tab = $derived(tabValue ?? "interface");
  let templateFocus = $state<{ kind: TemplateKind; id: string } | null>(null);
  let pluginsAboutOpen = $state(false);
  let securityHelpOpen = $state(false);
  let pluginPanel = $state<{
    canAct: () => boolean;
    openCreate: () => void;
    openImport: () => void;
    refresh: () => Promise<void>;
  } | null>(null);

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

  // Embedded, the main bar owns the tab list; it asks the tool to switch.
  $effect(() => {
    if (!context.embedded) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== globalThis.location.origin) return;
      const data = event.data;
      if (
        isHostMessage(data) &&
        data.type === "selectTab" &&
        isSettingsTab(data.tab)
      ) {
        tabValue = data.tab;
      }
    };
    globalThis.window.addEventListener("message", onMessage);
    return () => globalThis.window.removeEventListener("message", onMessage);
  });

  /** A click on the row toggles the help; the action buttons do not. */
  function onPluginsLine(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, .item-actions")) return;
    pluginsAboutOpen = !pluginsAboutOpen;
  }

  function onSecurityLine(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, .item-actions")) return;
    securityHelpOpen = !securityHelpOpen;
  }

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
  <div class="settings-tool" class:wide={tab === "plugins"}>
    {#if !context.embedded}
      <div class="items">
        <OptionTabs
          bind:value={tabValue}
          tabs={SETTINGS_TABS}
          label="Settings section"
          collapsible={false}
          showHint={false}
        />
      </div>
    {/if}

    <div class="settings-body">
      {#if tab === "interface"}
        <p class="about-line text-muted">
          iHome v{ioPackage.common.version} — Visual interface for ioBroker smart
          home control
        </p>
        <InterfaceSettings />
      {:else if tab === "plugins"}
        <div class="item page-head" class:open={pluginsAboutOpen}>
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={onPluginsLine}>
            <span class="material-symbols-outlined page-icon" aria-hidden="true"
              >extension</span
            >
            <button
              type="button"
              class="name"
              aria-expanded={pluginsAboutOpen}
              onclick={() => (pluginsAboutOpen = !pluginsAboutOpen)}
            >
              Plugins
            </button>
            <span class="item-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={!connected || !pluginPanel?.canAct()}
                onclick={() => pluginPanel?.openCreate()}
              >
                <span class="material-symbols-outlined">add</span> Plugin
              </button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                disabled={!connected || !pluginPanel?.canAct()}
                onclick={() => pluginPanel?.openImport()}
              >
                <span class="material-symbols-outlined">upload</span> Import
              </button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                disabled={!connected || !pluginPanel?.canAct()}
                onclick={() => void pluginPanel?.refresh()}
              >
                <span class="material-symbols-outlined">refresh</span> Refresh
              </button>
            </span>
          </div>
          {#if pluginsAboutOpen}
            <div class="item-editor">
              <HelpSection help={PLUGIN_GUIDE} static plain />
            </div>
          {/if}
        </div>
        <PluginManagerPanel
          bind:this={pluginPanel}
          showActions={false}
          onNavigate={navigate}
        />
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
      {:else if tab === "security"}
        <div class="item page-head" class:open={securityHelpOpen}>
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={onSecurityLine}>
            <span class="material-symbols-outlined page-icon" aria-hidden="true"
              >shield</span
            >
            <button
              type="button"
              class="name"
              aria-expanded={securityHelpOpen}
              onclick={() => (securityHelpOpen = !securityHelpOpen)}
            >
              Security
            </button>
          </div>
          {#if securityHelpOpen}
            <div class="item-editor">
              <HelpSection help={SECURITY_GUIDE} static plain />
            </div>
          {/if}
        </div>
        <ServerSettings section={tab} />
      {:else}
        <ServerSettings section={tab} />
      {/if}
    </div>
  </div>
{/snippet}

{#if !context.embedded}
  <header class="tool-bar">
    <span class="tool-title">Settings</span>
    <span class="tool-status hint text-muted"
      >{connected ? "Connected" : "Connecting…"}</span
    >
    <a
      class="icon-btn"
      href={`${context.appBase}#/`}
      title="Back to the display"
      aria-label="Back to the display"
    >
      <span class="material-symbols-outlined">visibility</span>
    </a>
    <a
      class="icon-btn"
      href={`${context.appBase}#/tool/settings?tab=${tab}`}
      title="Open Settings in iHome"
      aria-label="Open Settings in iHome"
    >
      <span class="material-symbols-outlined">settings</span>
    </a>
  </header>
  <PinGate onClose={() => navigate("/")}>
    {@render settingsBody()}
  </PinGate>
{:else}
  {@render settingsBody()}
{/if}

<ToastHost />

<style>
  :global(body) {
    margin: 0;
    background: transparent;
    color: var(--text-color);
    font-family: var(--font-body, Inter, sans-serif);
  }

  .tool-bar {
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 44px;
    padding: 0.3rem 12px;
    border-bottom: 1px solid var(--border-color);
    background-color: var(--config-bar);
  }

  @media (max-width: 640px), (max-height: 500px) {
    .tool-bar {
      position: static;
    }
  }

  .tool-title {
    font-weight: 700;
    font-size: 1rem;
    margin-right: auto;
  }

  .tool-status {
    font-size: var(--body-sm);
  }

  .settings-tool {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    /* The strip fits all eight tabs at this width; below it they wrap. */
    max-width: 900px;
    margin: 0 auto;
    padding: 0.75rem;
  }

  .settings-body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
  }

  /* Plugins get a little more room than a form, not the full shell width. */
  .settings-tool.wide .settings-body {
    max-width: 800px;
  }

  .about-line {
    margin: 0;
    font-size: var(--body-sm);
  }

  .page-icon {
    font-size: 20px;
    color: var(--primary-color);
    font-variation-settings:
      "FILL" 1,
      "wght" 700;
  }

  /* The page's own first row keeps the open (dimmed) surface even closed, so
     it reads as the page header above its content entries. */
  .item.page-head {
    background: var(--row-hover);
  }

  .settings-tool :global(.ui-page),
  .settings-tool :global(.server-page) {
    width: 100%;
    max-width: 100%;
    margin: 0;
  }
</style>
