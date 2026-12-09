<script lang="ts">
  import { onMount } from "svelte";
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import SettingsHead from "#lib/components/settings/SettingsHead.svelte";
  import VariablesPanel from "#lib/components/variables/VariablesPanel.svelte";
  import PinGate from "#lib/iplugin/PinGate.svelte";
  import ToastHost from "#lib/components/common/ToastHost.svelte";
  import MessageToasts from "#lib/components/common/MessageToasts.svelte";
  import StateIdMenuHost from "#lib/components/common/StateIdMenuHost.svelte";
  import {
    WORKBENCH_TABS,
    isWorkbenchTab,
    resolveWorkbenchTab,
    type WorkbenchTab,
  } from "#lib/config/workbench-tabs.ts";
  import { VARIABLES_GUIDE } from "#lib/config/page-guides.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import { isHostMessage } from "#lib/iplugin/messages.ts";
  import type { IPluginContext } from "#lib/iplugin/context.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { initVariables } from "#lib/variables.svelte.js";
  import { initLogics } from "#lib/stores/logics.svelte.ts";
  import { initTemplates } from "#lib/stores/templates.svelte.ts";
  import { initIconPool } from "#lib/stores/icon-pool.svelte.ts";
  import { initFunctions } from "#lib/functions.svelte.js";
  import { initTemplateBundles } from "#lib/template-bundles.svelte.js";
  import { initHistoryDerived } from "#lib/stores/history-derived.svelte.ts";
  import {
    applyOverrideValue,
    initOverrides,
  } from "#lib/stores/overrides.svelte.ts";
  import { overrideListId } from "#lib/config/source-overrides.ts";
  import {
    applySparklinesValue,
    initSparklines,
    sparkListId,
  } from "#lib/stores/sparklines.svelte.ts";
  import StatesPanel from "./StatesPanel.svelte";
  import OptionsPanel from "./OptionsPanel.svelte";
  import FunctionsPanel from "./FunctionsPanel.svelte";
  import LogicPanel from "./LogicPanel.svelte";
  import CodeMirrorEditor from "./CodeMirrorEditor.svelte";
  import { setCodeEditorBackend } from "#lib/components/logic/code-editor-backend.svelte.ts";

  let { context }: { context: IPluginContext } = $props();

  onMount(() => {
    // The Workbench gets CodeMirror; the rest of the app keeps the plain field.
    setCodeEditorBackend(CodeMirrorEditor);
    initVariables();
    initTemplates();
    initLogics();
    initIconPool();
    initFunctions();
    initTemplateBundles();
    // The tool booted without the SPA layout, so its stores start here.
    void initHistoryDerived();
    void initSparklines();
    initOverrides();
    return () => setCodeEditorBackend(null);
  });

  $effect(() => {
    const value = (ioBroker.states as Map<string, any>)?.get?.(
      overrideListId(ioBroker.namespace),
    )?.val;
    if (value !== undefined) applyOverrideValue(value);
  });
  $effect(() => {
    const value = (ioBroker.states as Map<string, any>)?.get?.(
      sparkListId(),
    )?.val;
    if (value !== undefined) applySparklinesValue(value);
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

  const saved = readView("/iplugins/workbench");
  const initial = resolveWorkbenchTab(queryParam("tab"), saved?.tab);
  let tabValue = $state<WorkbenchTab | null>(initial);
  const tab = $derived(tabValue ?? "states");
  const connected = $derived(ioBroker.connected === 1);
  const instance = $derived(
    ioBroker.namespace || context.namespace || "ihome.0",
  );

  let sortDir = $state<"asc" | "desc">("asc");
  let variablesOpen = $state(false);
  let constantsOpen = $state(false);
  let variablesRef = $state<{
    startAdd: (kind: "state") => void;
  } | null>(null);
  let constantsRef = $state<{
    startAdd: (kind: "constant") => void;
  } | null>(null);

  $effect(() => {
    patchView("/iplugins/workbench", { tab });
  });

  $effect(() => {
    if (!context.embedded) return;
    globalThis.parent.postMessage(
      { type: "query", query: { tab } },
      globalThis.location.origin,
    );
  });

  $effect(() => {
    if (!context.embedded) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== globalThis.location.origin) return;
      const data = event.data;
      if (
        isHostMessage(data) &&
        data.type === "selectTab" &&
        isWorkbenchTab(data.tab)
      ) {
        tabValue = data.tab;
      }
    };
    globalThis.window.addEventListener("message", onMessage);
    return () => globalThis.window.removeEventListener("message", onMessage);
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

  let stateTarget = $state(queryParam("state"));
  const logicTarget = queryParam("logic");

  function openState(id: string): void {
    stateTarget = id;
    tabValue = "states";
  }
</script>

<svelte:head>
  <title>States &amp; Logic - iHome</title>
</svelte:head>

{#snippet workbenchBody()}
  <div class="workbench">
    {#if tab === "states"}
      <StatesPanel target={stateTarget} />
    {:else if tab === "variables"}
      <SettingsHead icon="label" title="Variables" help={VARIABLES_GUIDE}>
        {#snippet actions()}
          <button
            type="button"
            class="btn btn-outline btn-sm"
            title="Sort by name"
            aria-label={`Sort by name ${sortDir === "asc" ? "descending" : "ascending"}`}
            onclick={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
          >
            Sort {sortDir === "asc" ? "↑" : "↓"}
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={variablesOpen}
            onclick={() => variablesRef?.startAdd("state")}
          >
            + Variable
          </button>
        {/snippet}
      </SettingsHead>
      <VariablesPanel
        bind:this={variablesRef}
        bind:hasOpenEditor={variablesOpen}
        kind="state"
        {sortDir}
        onopenstate={openState}
      />
    {:else if tab === "constants"}
      <SettingsHead icon="functions" title="Constants" help={VARIABLES_GUIDE}>
        {#snippet actions()}
          <button
            type="button"
            class="btn btn-outline btn-sm"
            title="Sort by name"
            aria-label={`Sort by name ${sortDir === "asc" ? "descending" : "ascending"}`}
            onclick={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
          >
            Sort {sortDir === "asc" ? "↑" : "↓"}
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={constantsOpen}
            onclick={() => constantsRef?.startAdd("constant")}
          >
            + Constant
          </button>
        {/snippet}
      </SettingsHead>
      <VariablesPanel
        bind:this={constantsRef}
        bind:hasOpenEditor={constantsOpen}
        kind="constant"
        {sortDir}
        onopenstate={openState}
      />
    {:else if tab === "options"}
      <OptionsPanel />
    {:else if tab === "functions"}
      <FunctionsPanel />
    {:else if tab === "logic"}
      <LogicPanel
        kind="machine"
        target={logicTarget}
        embedded={context.embedded}
      />
    {:else if tab === "actions"}
      <LogicPanel
        kind="function"
        target={logicTarget}
        embedded={context.embedded}
      />
    {/if}
  </div>
{/snippet}

{#if !context.embedded}
  <header class="tool-bar">
    <div class="bar-tabs">
      <OptionTabs
        bind:value={tabValue}
        tabs={WORKBENCH_TABS}
        label="Workbench section"
        collapsible={false}
        showHint={false}
        mobileMenu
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
      href={`${context.appBase}#/tool/workbench?tab=${tab}`}
      title={connected
        ? `Connected to ${instance} — open the Workbench in iHome`
        : `Not connected to ${instance} — open the Workbench in iHome`}
      aria-label={connected
        ? `Connected to ${instance}; open the Workbench in iHome`
        : `Not connected to ${instance}; open the Workbench in iHome`}
    >
      <span class="material-symbols-outlined">settings</span>
    </a>
  </header>
  <PinGate onClose={() => navigate("/")}>
    {@render workbenchBody()}
  </PinGate>
{:else}
  {@render workbenchBody()}
{/if}

<ToastHost />
{#if !context.embedded}
  <MessageToasts />
{/if}
<StateIdMenuHost />

<style>
  :global(html),
  :global(body) {
    height: 100%;
  }

  :global(body) {
    display: flex;
    flex-direction: column;
    margin: 0;
    background: transparent;
    color: var(--text-color);
    font-family: var(--font-body, Inter, sans-serif);
  }

  :global(#app) {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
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

  .workbench {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 0.75rem;
    box-sizing: border-box;
  }

  /* Desktop: the tool fills the viewport and each tab scrolls its own list
     instead of the page. On narrow screens the page still scrolls. */
  @media (min-width: 821px) {
    .workbench {
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }

    .workbench :global(.states-page),
    .workbench :global(.logic-page),
    .workbench :global(.functions-panel),
    .workbench :global(.variables-panel),
    .workbench :global(.options-panel) {
      flex: 1 1 auto;
      min-height: 0;
    }

    .workbench :global(.tab-panel.states) {
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }

    .workbench :global(.states-grid) {
      height: 100%;
      min-height: 0;
    }

    .workbench :global(.var-list) {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
    }
  }

  .workbench :global(.states-page),
  .workbench :global(.logic-page),
  .workbench :global(.functions-panel),
  .workbench :global(.options-panel) {
    width: 100%;
    max-width: 100%;
    margin: 0;
    /* The old pages were full-viewport SPA routes; inside the tool the page
       flows and only its list scrolls. */
    height: auto;
    min-height: 0;
  }

  /* The logic/actions log is a split view on wide screens, like the old app:
     the page keeps the space left of the drawer instead of running under it. */
  @media (min-width: 1180px) {
    :global(body.log-open) .workbench {
      max-width: none;
      margin: 0;
      padding-right: 560px;
    }
  }
</style>
