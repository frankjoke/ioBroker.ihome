<script lang="ts">
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import PluginPagesList from "#lib/components/plugins/PluginPagesList.svelte";
  import PluginManagerPanel from "#lib/components/plugins/PluginManagerPanel.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import HelpSection from "#lib/components/templates/HelpSection.svelte";
  import { PLUGIN_GUIDE } from "#lib/config/plugin-guide.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import PinGate from "#lib/iplugin/PinGate.svelte";
  import ToastHost from "#lib/components/common/ToastHost.svelte";
  import type { IPluginContext } from "#lib/iplugin/context.ts";

  let { context }: { context: IPluginContext } = $props();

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

  function closeGate(): void {
    navigate(context.embedded ? "/iplugin" : "/");
  }

  type View = "plugins" | "pages" | "help";

  const tabs: Array<{ id: View; label: string; hint: string }> = [
    {
      id: "plugins",
      label: "Plugins",
      hint: "Installed plugins and their settings.",
    },
    {
      id: "pages",
      label: "Pages",
      hint: "Admin tabs and extra pages in the cog menu.",
    },
    {
      id: "help",
      label: "Help",
      hint: "About plugins and pages.",
    },
  ];

  const savedView = readView("/iplugins/plugins");
  const savedTab =
    savedView?.tab === "plugins" ||
    savedView?.tab === "pages" ||
    savedView?.tab === "help"
      ? savedView.tab
      : "plugins";
  let view = $state<View>(savedTab);
  let tabValue = $state<View | null>(savedTab);
  $effect(() => {
    patchView("/iplugins/plugins", { tab: view });
  });
  let pagesRef = $state<{ startCreate: () => void } | null>(null);
  let pagesCanCreate = $state(false);

  function onView(next: View | null) {
    view = next ?? "plugins";
    tabValue = view;
  }
</script>

<PinGate onClose={closeGate}>
  <div class="plugins-page">
    <div class="item">
      <div class="item-line title-line">
        <div class="tabs-line">
          <OptionTabs
            bind:value={tabValue}
            label="Plugins section"
            {tabs}
            collapsible={false}
            showHint={false}
            onchange={onView}
          />
        </div>
        {#if view === "pages"}
          <div class="page-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={!pagesCanCreate}
              title={pagesCanCreate ? "Add a page" : "Save the open page first"}
              onclick={() => pagesRef?.startCreate()}
            >
              <span class="material-symbols-outlined">add</span> Page
            </button>
          </div>
        {/if}
      </div>
    </div>

    <div class="tab-panel" hidden={view !== "plugins"}>
      <PluginManagerPanel onNavigate={navigate} />
    </div>

    <div class="tab-panel" hidden={view !== "pages"}>
      <PluginPagesList
        bind:this={pagesRef}
        bind:canCreate={pagesCanCreate}
        onNavigate={navigate}
      />
    </div>

    {#if view === "help"}
      <div class="card help-panel">
        <HelpSection help={PLUGIN_GUIDE} static plain />
      </div>
    {/if}
  </div>
</PinGate>

<ToastHost />

<style>
  .plugins-page {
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

  .page-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    flex-wrap: wrap;
  }
</style>
