<script lang="ts">
  import IconButton from "#lib/components/common/IconButton.svelte";
  import PluginList from "#lib/components/plugins/PluginList.svelte";
  import PluginImportModal from "#lib/components/plugins/PluginImportModal.svelte";
  import CollectionWizard from "#lib/components/plugins/CollectionWizard.svelte";
  import AvailablePlugins from "#lib/components/plugins/AvailablePlugins.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { appBase } from "#lib/config/app-base.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import {
    getPlugins,
    loadPlugins,
    pluginsError,
    pluginsLoading,
    savePlugin,
  } from "#lib/stores/plugins.svelte.ts";
  import { readMetaText, META_ADAPTER } from "#lib/config/meta-files.ts";
  import { importCollectionVariables } from "#lib/config/collection-variables.ts";
  import { reloadLogics } from "#lib/stores/logics.svelte.ts";
  import type { PluginCollection } from "#adapter/plugin-collection-types.ts";
  import type { PluginView } from "#adapter/plugin-admin.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";

  let {
    onNavigate,
  }: {
    /** Opens a main-UI route path; the host owns routing. */
    onNavigate?: (path: string) => void;
  } = $props();

  const savedView = readView("/iplugins/plugins");
  let busy = $state(false);
  let importOpen = $state(false);
  let wizardOpen = $state(false);
  let wizardPlugin = $state<PluginView | undefined>(undefined);
  const plugins = $derived(withoutSecured(getPlugins(), isLocalUi()));
  const loading = $derived(pluginsLoading());
  const error = $derived(pluginsError());

  let wasConnected = false;
  $effect(() => {
    if (ioBroker.connected) {
      if (!wasConnected) {
        wasConnected = true;
        void loadPlugins().catch(() => {});
      }
    } else {
      wasConnected = false;
    }
  });

  async function refresh(): Promise<void> {
    busy = true;
    try {
      await loadPlugins();
    } catch {
      // The store exposes the message.
    } finally {
      busy = false;
    }
  }

  async function toggle(
    plugin: PluginView,
    field: "enabled" | "debug",
    value: boolean,
  ): Promise<void> {
    busy = true;
    try {
      await savePlugin({ id: plugin.id, [field]: value });
      if (field === "enabled" && value && !plugin.builtin) {
        // A plugin installed before its states had aliases: enabling adds the
        // missing variable entries, then the SPA sees the adapter's logics.
        const text = await readMetaText(
          META_ADAPTER,
          `plugins/${plugin.id}/plugin.json`,
        );
        if (!text) return;
        try {
          const { collection } = JSON.parse(text) as {
            collection?: PluginCollection;
          };
          if (collection) {
            importCollectionVariables(collection);
            await reloadLogics();
          }
        } catch {
          // A broken manifest is reported by the plugin list itself.
        }
      }
    } catch {
      // The store exposes the message.
    } finally {
      busy = false;
    }
  }
</script>

<div class="plugin-manager-panel">
  <div class="panel-actions">
    <IconButton
      icon="add"
      label="Create plugin"
      disabled={busy || !ioBroker.connected}
      onclick={() => {
        wizardPlugin = undefined;
        wizardOpen = true;
      }}
    />
    <IconButton
      icon="upload"
      label="Import plugin"
      disabled={busy || !ioBroker.connected}
      onclick={() => (importOpen = true)}
    />
    <IconButton
      icon="refresh"
      label="Refresh plugins"
      disabled={busy || !ioBroker.connected}
      onclick={refresh}
    />
  </div>

  <p class="warning-banner">
    Plugins add extra functions to iHome. They run inside the iHome adapter
    alongside ioBroker, so only import plugins you trust. Settings are visible
    in ioBroker — do not store passwords or tokens there.
  </p>

  {#if !ioBroker.connected}
    <p class="hint text-muted">Not connected to ioBroker.</p>
  {/if}
  {#if error}
    <p class="text-danger hint">{error}</p>
  {/if}
  {#if loading && plugins.length === 0}
    <p class="hint text-muted">Loading plugins…</p>
  {:else if plugins.length === 0}
    <p class="hint text-muted">No plugins found.</p>
  {:else}
    <PluginList
      {plugins}
      {busy}
      onToggle={toggle}
      initialOpenId={savedView?.openId ?? ""}
      onselect={(id) => patchView("/iplugins/plugins", { openId: id })}
      onEditCollection={(id) => {
        const entry = plugins.find((item) => item.id === id);
        if (!entry) return;
        wizardPlugin = entry;
        wizardOpen = true;
      }}
      {onNavigate}
    />
  {/if}

  <AvailablePlugins baseUrl={appBase()} />
</div>

{#if importOpen}
  <PluginImportModal
    onClose={() => (importOpen = false)}
    onImported={() => {
      importOpen = false;
      void refresh();
    }}
  />
{/if}

{#if wizardOpen}
  <CollectionWizard
    plugin={wizardPlugin}
    onClose={() => (wizardOpen = false)}
    onSaved={() => {
      wizardOpen = false;
      void refresh();
    }}
  />
{/if}

<style>
  .plugin-manager-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .panel-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  .warning-banner {
    margin: 0;
    padding: 0.6rem 0.75rem;
    border-left: 3px solid var(--warning-color);
    border-radius: var(--border-radius);
    background: var(--surface-container-low);
    font-size: var(--body-sm);
  }
</style>
