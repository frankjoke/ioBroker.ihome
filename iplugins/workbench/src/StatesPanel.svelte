<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import {
    getOverrideRegistry,
    initOverrides,
  } from "#lib/stores/overrides.svelte.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import { takeRequestedStateConfig } from "#lib/pages.js";
  import ContextMenu from "#lib/components/common/ContextMenu.svelte";
  import SettingsHead from "#lib/components/settings/SettingsHead.svelte";
  import LogSheet from "#lib/components/logic/LogSheet.svelte";
  import StateList from "#lib/components/states/StateList.svelte";
  import StateDetail from "#lib/components/states/StateDetail.svelte";
  import StateCreateModal from "#lib/components/states/StateCreateModal.svelte";
  import {
    isIhomeConfigState,
    isSystemInstance,
    keptInstance,
    restoreSelection,
    stateEntries,
    stateMatches,
    stateRoles,
    type StateEntry,
    type StateFilters,
  } from "#lib/config/state-settings.ts";
  import { enumShortId, functionList, roomList } from "#lib/config/rooms.ts";
  import { STATES_GUIDE } from "#lib/config/page-guides.ts";
  import { copyText } from "#lib/utils/clipboard.ts";
  import { ownerOf } from "#lib/utils/icon-url.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";

  let {
    target = "",
    embedded = false,
    onopenlogic,
  }: {
    target?: string;
    embedded?: boolean;
    onopenlogic?: (logic: {
      id: string;
      kind: "machine" | "function";
    }) => void;
  } = $props();

  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);
  const variables = $derived(getVariables());
  const saved = readView("/states");
  const requestedId = takeRequestedStateConfig();
  const restoreId = requestedId || saved?.openId || "";
  let restored = false;
  let query = $state(saved?.query ?? "");
  const savedFilters = saved?.filters ?? {};
  let filters = $state<StateFilters>({
    override: savedFilters.override === true,
    history: savedFilters.history === true,
    role: typeof savedFilters.role === "string" ? savedFilters.role : "",
    room: typeof savedFilters.room === "string" ? savedFilters.room : "",
    function:
      typeof savedFilters.function === "string" ? savedFilters.function : "",
  });
  let instance = $state(saved?.instance ?? "");
  let selectedId = $state("");
  let creating = $state(false);
  let creatingFolder = $state(false);
  let detailRef = $state<{
    addHistory: () => void | Promise<void>;
    addOverride: () => void;
    requestDelete: () => void;
  } | null>(null);
  let stateMenu = $state<{
    x: number;
    y: number;
    entry: StateEntry;
  } | null>(null);
  let pendingAction = $state<{
    id: string;
    action: "history" | "override" | "delete";
  } | null>(null);
  /** The adapter log drawer, shared across States, Actions and Logic. */
  let showLog = $state(readView("/iplugins/workbench")?.logOpen ?? false);

  $effect(() => {
    patchView("/iplugins/workbench", { logOpen: showLog });
    document.body.classList.toggle("log-open", showLog);
    return () => document.body.classList.remove("log-open");
  });

  const entries = $derived(
    stateEntries(
      objects,
      getOverrideRegistry().overrides,
      variables,
      ioBroker.enums,
    ).filter(
      (entry) =>
        !isSystemInstance(entry.instance) && !isIhomeConfigState(entry.id),
    ),
  );
  const instances = $derived(
    [...new Set(entries.map((entry) => entry.instance))].sort((left, right) =>
      left.localeCompare(right),
    ),
  );
  const shown = $derived(
    entries.filter((entry) =>
      stateMatches(entry, query, { ...filters, instance }),
    ),
  );
  const selected = $derived(objects.get(selectedId));

  const roleOptions = $derived([
    { value: "", label: "All roles" },
    ...stateRoles(objects, filters.role ?? "").map((role) => ({
      value: role,
      label: role,
    })),
  ]);
  const roomOptions = $derived(
    withCurrent(
      [
        { value: "", label: "All rooms" },
        ...roomList(ioBroker.enums).map((room) => ({
          value: room.id,
          label: room.label,
        })),
      ],
      filters.room ?? "",
      "Room",
    ),
  );
  const functionOptions = $derived(
    withCurrent(
      [
        { value: "", label: "All functions" },
        ...functionList(ioBroker.enums).map((fn) => ({
          value: fn.id,
          label: fn.label,
        })),
      ],
      filters.function ?? "",
      "Function",
    ),
  );

  function withCurrent(
    options: { value: string; label: string }[],
    value: string,
    label: string,
  ) {
    if (value && !options.some((option) => option.value === value)) {
      options.push({ value, label: `${label} ${enumShortId(value)}` });
    }
    return options;
  }

  function select(id: string): void {
    selectedId = id;
    patchView("/states", { openId: id });
  }

  function openState(id: string): void {
    select(id);
  }

  // "Open this state" from outside (a tile, the Variables list): select it even
  // if the Workbench is already mounted on this tab.
  let handledTarget = "";
  $effect(() => {
    if (!target || target === handledTarget) return;
    // Wait for the list (the object cache fills asynchronously).
    if (entries.length === 0 || !objects.has(target)) return;
    handledTarget = target;
    if (!shown.some((entry) => entry.id === target)) {
      query = "";
      filters = {};
      instance = "";
    }
    openState(target);
  });

  function deletedState(id: string): void {
    const next = shown.find((entry) => entry.id !== id);
    selectedId = next?.id ?? "";
    patchView("/states", { openId: next?.id ?? null });
  }

  function openStateMenu(entry: StateEntry, event: MouseEvent): void {
    stateMenu = { x: event.clientX, y: event.clientY, entry };
  }

  async function copyStateField(value: string, label: string): Promise<void> {
    if (await copyText(value)) {
      toast.success(`Copied ${label}`, { key: "state-copy" });
    } else {
      toast.error(`Could not copy the ${label}`);
    }
  }

  function runStateAction(
    entry: StateEntry,
    action: "history" | "override" | "delete",
  ): void {
    select(entry.id);
    pendingAction = { id: entry.id, action };
  }

  $effect(() => {
    const pending = pendingAction;
    if (!pending || selectedId !== pending.id || !detailRef) return;
    pendingAction = null;
    void tick().then(() => {
      if (selectedId !== pending.id) return;
      if (pending.action === "history") void detailRef?.addHistory();
      else if (pending.action === "override") detailRef?.addOverride();
      else detailRef?.requestDelete();
    });
  });

  function setInstance(value: string): void {
    instance = value;
    const next = entries.filter((entry) =>
      stateMatches(entry, query, { ...filters, instance: value }),
    );
    if (next.length && !next.some((entry) => entry.id === selectedId)) {
      select(next[0].id);
    }
  }

  function folderCreated(folderId: string): void {
    creatingFolder = false;
    toast.success(`Folder “${folderId}” created.`);
  }

  function created(id: string): void {
    creating = false;
    instance = "";
    query = "";
    filters = {};
    select(id);
    void ioBroker.getObject(id, true).catch(() => undefined);
  }

  // A view remembered in the previous run can name an instance that is gone;
  // the select would show --all-- while the filter still hid every state.
  $effect(() => {
    const next = keptInstance(instance, instances);
    if (next !== instance) instance = next;
  });

  $effect(() => {
    if (restored || entries.length === 0) return;
    restored = true;
    // An explicit "open this state" target beats the remembered selection.
    if (target) return;
    const id = restoreSelection(entries, restoreId);
    if (!id) return;
    if (requestedId && !shown.some((entry) => entry.id === id)) {
      query = "";
      filters = {};
      instance = "";
    }
    select(id);
  });

  // The object cache starts with states; fetch a row's meta/device/folder
  // ancestors and adapter instance only when the row is actually in view.
  // Walking every state up front floods the socket on a full broker.
  const iconRequests = new SvelteSet<string>();
  const iconQueue: string[] = [];
  let pumpingIcons = false;
  let iconObserver: IntersectionObserver | null = null;
  let rowsObserver: MutationObserver | null = null;

  function watchRowIcons(root: HTMLElement): void {
    root
      .querySelectorAll<HTMLElement>(".state-row[data-state-id]")
      .forEach((row) => iconObserver?.observe(row));
  }

  function queueRowAncestors(stateId: string): void {
    const ids: string[] = [];
    let cur = stateId;
    while (cur) {
      ids.push(cur);
      const cut = cur.lastIndexOf(".");
      if (cut < 0) break;
      cur = cur.slice(0, cut);
    }
    const { adapter, instance: ownerInstance } = ownerOf(stateId);
    if (adapter) {
      if (ownerInstance) {
        ids.push(`system.adapter.${adapter}.${ownerInstance}`);
      }
      ids.push(`system.adapter.${adapter}`);
    }
    for (const id of ids) {
      if (ioBroker.objects.has(id) || iconRequests.has(id)) continue;
      iconRequests.add(id);
      iconQueue.push(id);
    }
    void pumpRowIcons();
  }

  async function pumpRowIcons(): Promise<void> {
    if (pumpingIcons) return;
    pumpingIcons = true;
    try {
      while (iconQueue.length) {
        const batch = iconQueue.splice(0, 8);
        await Promise.allSettled(
          batch.map((id) =>
            ioBroker.getObject(id, true).catch(() => undefined),
          ),
        );
      }
    } finally {
      pumpingIcons = false;
    }
  }

  $effect(() => {
    patchView("/states", {
      query,
      instance,
      filters: {
        override: filters.override === true,
        history: filters.history === true,
        role: filters.role ?? "",
        room: filters.room ?? "",
        function: filters.function ?? "",
      },
    });
  });

  onMount(() => {
    void initOverrides().catch(() => undefined);
    iconObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.stateId;
          if (id) queueRowAncestors(id);
        }
      },
      { rootMargin: "200px 0px" },
    );
    const rows = document.querySelector<HTMLElement>(".state-list .rows");
    if (rows) {
      watchRowIcons(rows);
      rowsObserver = new MutationObserver(() => {
        iconObserver?.disconnect();
        watchRowIcons(rows);
      });
      rowsObserver.observe(rows, { childList: true });
    }
    return () => {
      iconObserver?.disconnect();
      rowsObserver?.disconnect();
    };
  });
</script>

<div class="states-page">
  <SettingsHead icon="database" title="States" help={STATES_GUIDE}>
    {#snippet actions()}
      <label class="check" title="Show the adapter log">
        <input type="checkbox" bind:checked={showLog} />
        Show log
      </label>
      <button
        type="button"
        class="btn btn-primary btn-sm add-action"
        onclick={() => (creating = true)}
      >
        + State
      </button>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => (creatingFolder = true)}>+ Folder</button
      >
    {/snippet}
  </SettingsHead>

  <div class="tab-panel states">
    <div class="states-grid">
      <StateList
        entries={shown}
        {selectedId}
        {instances}
        {instance}
        {query}
        {filters}
        {roleOptions}
        {roomOptions}
        {functionOptions}
        enums={ioBroker.enums}
        onselect={select}
        oninstance={setInstance}
        onquery={(value) => (query = value)}
        onfilters={(value) => (filters = value)}
        oncontext={openStateMenu}
      />

      <section class="detail card">
        {#if selected}
          <StateDetail
            bind:this={detailRef}
            id={selectedId}
            object={selected}
            {variables}
            ondelete={deletedState}
            onalias={select}
            {onopenlogic}
          />
        {:else}
          <p class="hint text-muted">Select a state on the left.</p>
        {/if}
      </section>
    </div>
  </div>
</div>

{#if showLog}
  <LogSheet {embedded} onClose={() => (showLog = false)} />
{/if}

{#if creating}
  <StateCreateModal oncreated={created} onclose={() => (creating = false)} />
{/if}

{#if creatingFolder}
  <StateCreateModal
    mode="folder"
    oncreated={folderCreated}
    onclose={() => (creatingFolder = false)}
  />
{/if}

{#if stateMenu}
  {@const menu = stateMenu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    heading={menu.entry.id}
    label="State"
    items={[
      {
        id: "copy-id",
        label: "Copy state ID",
        icon: "content_copy",
        run: () => {
          void copyStateField(menu.entry.id, "state ID");
        },
      },
      {
        id: "copy-name",
        label: "Copy state name",
        icon: "label",
        run: () => {
          void copyStateField(menu.entry.name, "state name");
        },
      },
      {
        id: "history",
        label: "Add history",
        icon: "history",
        run: () => runStateAction(menu.entry, "history"),
      },
      {
        id: "override",
        label: "Add override",
        icon: "tune",
        run: () => runStateAction(menu.entry, "override"),
      },
      {
        id: "delete",
        label: "Delete state",
        icon: "delete",
        danger: true,
        run: () => runStateAction(menu.entry, "delete"),
      },
    ]}
    onclose={() => (stateMenu = null)}
  />
{/if}

<style>
  .states-page {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 1200px;
    margin: 0 auto;
    height: calc(100vh - 4.5rem);
    height: calc(100dvh - 4.5rem);
    min-height: 0;
  }

  .tab-panel {
    min-height: 0;
  }

  .tab-panel.states {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
  }

  .tab-panel:not(.states):not([hidden]) {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  .states-grid {
    display: grid;
    grid-template-columns: minmax(16rem, 20rem) minmax(0, 1fr);
    gap: 1rem;
    align-items: stretch;
    flex: 1 1 auto;
    min-height: 0;
    height: 100%;
  }

  .detail {
    padding: 1rem;
    min-height: 0;
    min-width: 0;
    max-height: 100%;
    overflow-y: auto;
  }

  /* App.svelte flattens tool pages to auto height. On a phone that makes the
     page grow with the list and pushes the detail pane thousands of rows down,
     so bound it to the tool viewport. The repeated class outranks that rule. */
  @media (max-width: 820px), (max-height: 560px) {
    :global(.workbench) .states-page.states-page {
      height: 100dvh;
      gap: 0.5rem;
    }
  }

  /* Portrait: filters and list on top, the selected state's panel below. */
  @media (max-width: 820px) and (orientation: portrait) {
    .tab-panel.states {
      overflow: hidden;
    }

    .states-grid {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      gap: 0.5rem;
    }

    .states-grid > :global(.state-list) {
      flex: 0 0 42%;
      height: auto;
      min-height: 0;
      overflow-y: auto;
    }

    .states-grid > :global(.state-list) :global(.rows) {
      overflow: visible;
    }

    .detail {
      flex: 1 1 auto;
      min-height: 0;
      max-height: none;
      overflow-y: auto;
    }
  }
</style>
