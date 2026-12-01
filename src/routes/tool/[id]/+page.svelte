<script lang="ts">
  import { onMount } from "svelte";
  import { page as route } from "$app/state";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { effectiveTheme, themeStorage } from "#lib/theme.svelte.js";
  import {
    ensureIPluginIndex,
    getIPluginIndex,
    ipluginIndexLoading,
  } from "#lib/stores/iplugin-index.svelte.ts";
  import {
    toolAppBase,
    toolQuery,
    toolStartQuery,
  } from "#lib/iplugin/tool-links.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import {
    clearActiveTool,
    setActiveTool,
    setActiveToolTab,
  } from "#lib/stores/tool-view.svelte.ts";
  import { toolTabs } from "#lib/config/tool-tabs.ts";
  import ToolHost from "#lib/components/iplugins/ToolHost.svelte";

  const id = $derived(route.params?.id ?? "");
  const index = $derived(getIPluginIndex());
  const entry = $derived(
    (index?.plugins ?? []).find((plugin) => plugin.id === id),
  );
  const loading = $derived(ipluginIndexLoading());
  const namespace = $derived(ioBroker.namespace || "ihome.0");
  const theme = $derived(
    effectiveTheme(themeStorage.theme) as "light" | "dark",
  );

  let base = $state("");
  let initialQuery = $state<Record<string, string>>({});
  let loadedId = "";
  let host = $state<{ selectTab: (tab: string) => void } | null>(null);

  // The tool advertises its tabs; the main bar replaces its entries with them
  // while the tool is open. A bar click is forwarded into the iframe.
  $effect(() => {
    const tabs = toolTabs(id);
    if (!tabs.length || !entry) return;
    setActiveTool({
      id,
      title: entry.title,
      tabs,
      current: initialQuery.tab ?? tabs[0].id,
      select: (tab) => {
        setActiveToolTab(id, tab);
        host?.selectTab(tab);
      },
    });
    return () => clearActiveTool(id);
  });

  function hashQuery(hash: string): string {
    const at = hash.indexOf("?");
    return at === -1 ? "" : hash.slice(at + 1);
  }

  /** The start query: the hash router keeps `#/tool/x?tab=…` in the hash on a
   *  full load but moves it to the real search on an in-app goto. */
  function startQueryFor(toolId: string): Record<string, string> {
    return toolStartQuery(
      {
        ...toolQuery(globalThis.location.search),
        ...toolQuery(hashQuery(globalThis.location.hash)),
      },
      readView(`/tool/${toolId}`)?.tab,
    );
  }

  onMount(() => {
    base = toolAppBase(globalThis.location.href);
    void ensureIPluginIndex(base);
  });

  // One route component serves every tool; switching tools reuses it, so the
  // query is read per id instead of once on mount.
  $effect(() => {
    if (!base || !entry || id === loadedId) return;
    loadedId = id;
    initialQuery = startQueryFor(id);
    if (initialQuery.tab) {
      patchView(`/tool/${id}`, { tab: initialQuery.tab });
    }
  });

  /** Keep the SPA URL and its own view memory on the tool's internal tab. */
  function onQuery(query: Record<string, string>): void {
    if (query.tab) {
      patchView(`/tool/${id}`, { tab: query.tab });
      setActiveToolTab(id, query.tab);
    }
    const parts: string[] = [];
    for (const [key, value] of Object.entries(query)) {
      if (value) {
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
      }
    }
    const suffix = parts.length ? `?${parts.join("&")}` : "";
    const hash = `#/tool/${encodeURIComponent(id)}${suffix}`;
    history.replaceState(
      history.state,
      "",
      `${globalThis.location.pathname}${globalThis.location.search}${hash}`,
    );
  }
</script>

<svelte:head>
  <title>{entry?.title ?? "Tool"} - iHome</title>
</svelte:head>

<div class="tool-page">
  {#if !base || loading}
    <p class="hint text-muted">Loading tool…</p>
  {:else if !entry}
    <div class="card empty-state">
      <p class="text-muted">This tool is not installed.</p>
      <a class="btn btn-sm" href={`${base}#/`}>Back to iHome</a>
    </div>
  {:else}
    <ToolHost
      bind:this={host}
      {entry}
      builtAt={index?.builtAt ?? 0}
      {base}
      {namespace}
      {theme}
      query={initialQuery}
      {onQuery}
    />
  {/if}
</div>

<style>
  .tool-page {
    width: 100%;
    height: 100%;
  }
</style>
