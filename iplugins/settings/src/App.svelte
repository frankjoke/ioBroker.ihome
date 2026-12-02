<script lang="ts">
  import { onMount } from "svelte";
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import SettingsHead from "#lib/components/settings/SettingsHead.svelte";
  import PluginPagesList from "#lib/components/plugins/PluginPagesList.svelte";
  import IconPoolManager from "#lib/components/icons/IconPoolManager.svelte";
  import PluginManagerPanel from "#lib/components/plugins/PluginManagerPanel.svelte";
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
  import { initVariables } from "#lib/variables.svelte.js";
  import { initTemplates } from "#lib/stores/templates.svelte.ts";
  import { initLogics } from "#lib/stores/logics.svelte.ts";
  import { initTemplateBundles } from "#lib/template-bundles.svelte.js";
  import { initIconPool } from "#lib/stores/icon-pool.svelte.ts";
  import { initFormulas } from "#lib/formulas.svelte.js";
  import { initFunctions } from "#lib/functions.svelte.js";
  import { initPages } from "#lib/stores/pages.svelte.ts";
  import { initOverrides } from "#lib/stores/overrides.svelte.ts";
  import ioPackage from "../../../io-package.json";

  let { context }: { context: IPluginContext } = $props();

  // The SPA layout initialized these stores; standalone, the tool must do it
  // itself or every editor fed by them (templates, icons, pages, code) reads
  // an empty registry and disables saving.
  onMount(() => {
    initVariables();
    initTemplates();
    initLogics();
    initTemplateBundles();
    initIconPool();
    initFormulas();
    initFunctions();
    initOverrides();
    void initPages();
  });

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
  let pagesRef = $state<{ startCreate: () => void } | null>(null);
  let pagesCanCreate = $state(false);
  let codeSection = $state<{
    startFormula: () => void;
    startFunction: () => void;
    openImport: () => void;
  } | null>(null);
  let templateSection = $state<{
    startTemplate: (kind: "logic" | "api" | "both") => void;
    openImport: () => void;
  } | null>(null);

  const connected = $derived(ioBroker.connected === 1);
  const instance = $derived(
    ioBroker.namespace || context.namespace || "ihome.0",
  );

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
    <div class="settings-body">
      {#if tab === "interface"}
        <SettingsHead
          icon="palette"
          title="Interface"
          description={`iHome v${ioPackage.common.version} — Visual interface for ioBroker smart home control\n\nThese are the iHome visual settings, which can be changed.`}
        />
        <InterfaceSettings />
      {:else if tab === "plugins"}
        <SettingsHead
          icon="extension"
          title="Plugins"
          help={PLUGIN_GUIDE}
          bind:open={pluginsAboutOpen}
        >
          {#snippet actions()}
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
          {/snippet}
        </SettingsHead>
        <PluginManagerPanel
          bind:this={pluginPanel}
          showActions={false}
          onNavigate={navigate}
        />
      {:else if tab === "pages"}
        <SettingsHead
          icon="web"
          title="Pages"
          description="Admin and plugin pages installed on this iHome. Plugin pages are managed in the plugin manager under Plugins."
        >
          {#snippet actions()}
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={!pagesCanCreate}
              onclick={() => pagesRef?.startCreate()}
            >
              <span class="material-symbols-outlined">add</span> Page
            </button>
          {/snippet}
        </SettingsHead>
        <PluginPagesList
          bind:this={pagesRef}
          bind:canCreate={pagesCanCreate}
          onNavigate={navigate}
        />
      {:else if tab === "code"}
        <SettingsHead
          icon="code"
          title="Code"
          description="Reusable formulas and functions for device-control and logic fields. Create one here or import a JSON template."
        >
          {#snippet actions()}
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onclick={() => codeSection?.startFormula()}
            >
              <span class="material-symbols-outlined">add</span> Formula
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => codeSection?.startFunction()}
            >
              <span class="material-symbols-outlined">add</span> Function
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => codeSection?.openImport()}
            >
              <span class="material-symbols-outlined">upload</span> Import
            </button>
          {/snippet}
        </SettingsHead>
        <TemplateSection
          headless
          group="code"
          bind:this={codeSection}
          focus={templateFocus}
          {onImported}
          onNavigate={navigate}
        />
      {:else if tab === "templates"}
        <SettingsHead
          icon="dashboard_customize"
          title="Templates"
          description="Device, logic, both and API templates. Create one with the buttons or import a JSON file; export from an open template."
        >
          {#snippet actions()}
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onclick={() => templateSection?.startTemplate("logic")}
            >
              <span class="material-symbols-outlined">add</span> Logic
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => templateSection?.startTemplate("api")}
            >
              <span class="material-symbols-outlined">add</span> API
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => templateSection?.startTemplate("both")}
            >
              <span class="material-symbols-outlined">add</span> Both
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              onclick={() => templateSection?.openImport()}
            >
              <span class="material-symbols-outlined">upload</span> Import
            </button>
          {/snippet}
        </SettingsHead>
        <TemplateSection
          headless
          group="templates"
          bind:this={templateSection}
          focus={templateFocus}
          {onImported}
          onNavigate={navigate}
        />
      {:else if tab === "icons"}
        <SettingsHead
          icon="emoji_emotions"
          title="Icons"
          description="Manage the shared icon and image library, then set the default icons for roles and templates. Defaults apply where an item has no icon of its own."
        />
        <div class="icons-library">
          <IconPoolManager embedded mode="library" />
        </div>
        <p class="label-mono icons-subhead">Default icons</p>
        <TemplateSection
          headless
          group="icons"
          focus={templateFocus}
          {onImported}
          onNavigate={navigate}
        />
      {:else if tab === "connection"}
        <SettingsHead
          icon="lan"
          title="Connection"
          alwaysOpen
          description="ioBroker host connections are defined here: broker host and port, admin page, namespace and the cloud fallback."
        />
        <ServerSettings section={tab} />
      {:else if tab === "security"}
        <SettingsHead
          icon="shield"
          title="Security"
          help={SECURITY_GUIDE}
          bind:open={securityHelpOpen}
        />
        <ServerSettings section={tab} />
      {:else}
        <ServerSettings section={tab} />
      {/if}
    </div>
  </div>
{/snippet}

{#if !context.embedded}
  <header class="tool-bar">
    <div class="bar-tabs">
      <OptionTabs
        bind:value={tabValue}
        tabs={SETTINGS_TABS}
        label="Settings section"
        collapsible={false}
        showHint={false}
      />
    </div>
    <span class="tool-status hint text-muted">{instance}</span>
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
      class:status-ok={connected}
      class:status-error={!connected}
      href={`${context.appBase}#/tool/settings?tab=${tab}`}
      title={connected
        ? `Connected to ${instance} — open Settings in iHome`
        : `Not connected to ${instance} — open Settings in iHome`}
      aria-label={connected
        ? `Connected to ${instance}; open Settings in iHome`
        : `Not connected to ${instance}; open Settings in iHome`}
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
  .icons-library {
    margin-bottom: 1rem;
  }

  .icons-subhead {
    margin: 0 0 0.4rem;
  }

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

  .bar-tabs {
    flex: 1 1 auto;
    min-width: 0;
  }

  .tool-status {
    font-size: var(--body-sm);
  }

  .icon-btn.status-ok {
    color: var(--primary-color);
  }

  .icon-btn.status-error {
    color: var(--danger-color);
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

  .settings-tool :global(.ui-page),
  .settings-tool :global(.server-page) {
    width: 100%;
    max-width: 100%;
    margin: 0;
  }
</style>
