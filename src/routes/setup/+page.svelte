<script lang="ts">
  import { goto } from "$app/navigation";
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import InterfaceSettings from "#lib/components/settings/InterfaceSettings.svelte";
  import ServerSettings from "#lib/components/settings/ServerSettings.svelte";
  import PluginHub from "#lib/components/plugins/PluginHub.svelte";
  import PluginPagesList from "#lib/components/plugins/PluginPagesList.svelte";
  import TemplateSection from "#lib/components/templates/TemplateSection.svelte";
  import {
    templateGroup,
    type TemplateKind,
  } from "#lib/config/template-file.ts";
  import {
    SETTINGS_TABS,
    isSettingsTab,
    type SettingsTab,
  } from "#lib/config/settings-tabs.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import ioPackage from "../../../io-package.json";

  function normalizeTab(
    value: string | null | undefined,
  ): SettingsTab | undefined {
    if (value === "server") return "connection";
    if (value === "push") return "security";
    if (value === "about") return "interface";
    return isSettingsTab(value) ? value : undefined;
  }

  function requestedTab(): SettingsTab | undefined {
    const hash = globalThis.location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    return normalizeTab(new URLSearchParams(query).get("tab"));
  }

  const saved = readView("/setup");
  const initial: SettingsTab =
    requestedTab() ?? normalizeTab(saved?.tab) ?? "interface";
  let tabValue = $state<SettingsTab | null>(initial);
  const tab = $derived(tabValue ?? "interface");
  let templateFocus = $state<{ kind: TemplateKind; id: string } | null>(null);

  $effect(() => {
    patchView("/setup", { tab });
  });

  function onImported(kind: TemplateKind, id: string): void {
    templateFocus = { kind, id };
    tabValue = templateGroup(kind);
  }

  function navigate(path: string): void {
    void goto(`#${path}`);
  }
</script>

<svelte:head>
  <title>Setup - iHome</title>
</svelte:head>

<div class="setup-page" class:wide={tab === "plugins"}>
  <div class="item sticky-page-head">
    <div class="item-line title-line">
      <div class="tabs-line">
        <OptionTabs
          bind:value={tabValue}
          label="Setup section"
          tabs={SETTINGS_TABS}
          collapsible={false}
          showHint={false}
        />
      </div>
    </div>
  </div>

  {#if tab === "interface"}
    <p class="about-line text-muted">
      iHome v{ioPackage.common.version} — Visual interface for ioBroker smart home
      control
    </p>
    <InterfaceSettings />
  {:else if tab === "plugins"}
    <details class="help-fold">
      <summary>About plugins</summary>
      <p>
        Plugins add extra tools and pages to iHome. The manager below installs
        them, edits their settings and manages their pages.
      </p>
    </details>
    <PluginHub />
  {:else if tab === "pages"}
    <p class="pages-help text-muted">
      Admin and plugin pages installed on this iHome. Plugin pages are managed
      in the plugin manager under Plugins.
    </p>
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

<style>
  .setup-page {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
  }

  .setup-page.wide {
    max-width: 1200px;
  }

  .about-line,
  .pages-help {
    margin: 0;
    font-size: var(--body-sm);
  }

  .help-fold {
    padding: 0.55rem 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
    background: var(--surface-container-low);
    font-size: var(--body-sm);
  }

  .help-fold summary {
    cursor: pointer;
    font-weight: 600;
  }

  .help-fold p {
    margin: 0.45rem 0 0;
    color: var(--text-muted);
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
