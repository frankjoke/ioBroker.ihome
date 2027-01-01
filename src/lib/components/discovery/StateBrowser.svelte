<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    collectStates,
    applyFilters,
    buildStateTree,
    buildVariableNode,
    collectVisibleLeaves,
    clipboardSearchCandidate,
    adapterOf,
    firstState,
  } from "#lib/config/state-tree.ts";
  import { readClipboardText } from "#lib/utils/clipboard.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { fetchPickerValues } from "#lib/picker-values.svelte.js";
  import {
    pickerFilters,
    pickerExpanded,
    rememberPickedState,
    takePickedState,
  } from "#lib/picker-state.svelte.js";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import StateTree from "./StateTree.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import MultiSelect from "#lib/components/common/MultiSelect.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import SourceOverrideModal from "#lib/components/overrides/SourceOverrideModal.svelte";
  import HistoryEditor from "#lib/components/config/HistoryEditor.svelte";
  import {
    removeSparkline,
    saveSparkline,
    sparklineFor,
  } from "#lib/stores/sparklines.svelte.ts";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { enumsOfState, enumLabelFromObject } from "#lib/config/rooms.ts";
  import { variableMatches, stateIdFor } from "#lib/config/variables.ts";
  import { optionGroups, optionsRootId } from "#lib/config/options.ts";
  import {
    removeOverride,
    upsertOverride,
  } from "#lib/config/source-overrides.ts";
  import {
    commitOverrides,
    getOverrideRegistry,
    isOverridesWritable,
  } from "#lib/stores/overrides.svelte.ts";
  import type { SourceOverride } from "#lib/types/overrides.ts";
  import type { LogicDef } from "#logic/types.ts";

  type Tab = "states" | "options" | "variables" | "logic";

  let {
    objects,
    roomsOf,
    rooms,
    enums = undefined,
    selection = new SvelteSet<string>(),
    onToggle = () => {},
    onPick = undefined,
    currentState = "",
    currentOverride = "",
    logics = [],
    logicPick = undefined,
    /** Offer the per-state override list and editor (a tile's sources). */
    manageOverrides = false,
    /** Open a state in the state editor (another tab). */
    onOpenState = undefined,
  }: {
    objects: Map<string, any>;
    roomsOf: (id: string) => string[];
    rooms: { id: string; label: string; icon?: string }[];
    enums?: any;
    selection?: Set<string>;
    onToggle?: (id: string) => void;
    /** When set, a state is picked with one click instead of ticked. */
    onPick?: (id: string, overrideId?: string) => void;
    /** The state this item already uses: the tree opens at it. */
    currentState?: string;
    /** The override of that state the item already uses. */
    currentOverride?: string;
    /** The document's logics, for the Logic tab. */
    logics?: LogicDef[];
    /** What a logic selection means: an event trigger or its output state. */
    logicPick?: "trigger" | "state";
    /** The state rows manage their overrides (add, edit, pick a sub-entry). */
    manageOverrides?: boolean;
    /** Open a state in the state editor (another tab). */
    onOpenState?: (id: string) => void;
  } = $props();

  // Every open starts from the whole tree: a search from the previous open (or
  // a prefilled state id / device name) must not keep the states hidden. The
  // adapter/room/function filters stay remembered — only the text is cleared.
  pickerFilters.search = "";

  let tab = $state<Tab>("states");
  /** The states results box, so a searched/picked line can be scrolled to. */
  let resultsEl = $state<HTMLElement>();
  let searchInput = $state<HTMLInputElement>();
  /** The override sub-lists the user unfolded (keyed by real state id). */
  const expandedOverrides = new SvelteSet<string>();
  /** The override being added (`override` absent) or edited. */
  let overrideForm = $state<{
    stateId: string;
    object: any;
    override?: SourceOverride;
  } | null>(null);
  /** The state whose sparkline is being configured (inline editor). */
  let historyForm = $state<{ id: string } | null>(null);

  /** The override whose row trash was clicked; the confirm modal is open. */
  let pendingOverrideDelete = $state<SourceOverride | null>(null);
  let deleteError = $state("");
  const canManageOverrides = $derived(manageOverrides && !!onPick);

  const allStates = $derived(collectStates(objects));
  const optionsRoot = $derived(optionsRootId(objects));
  const optionStates = $derived.by(() => {
    if (!optionsRoot) return [];
    return optionGroups(objects, optionsRoot).flatMap((group) =>
      group.options.map((option) => ({ id: option.id, obj: option.object })),
    );
  });
  const adapters = $derived(
    [...new SvelteSet(allStates.map((s) => adapterOf(s.id)))].sort(),
  );
  const roomOptions = $derived(
    rooms.map((r) => ({ value: r.id, label: r.label, icon: r.icon })),
  );
  const functionOptions = $derived(
    (enums?.getList?.("functions") ?? []).map((e: any) => ({
      value: e._id,
      label: enumLabelFromObject(e),
    })),
  );

  const functionsOf = (id: string) => enumsOfState(enums, id, "functions");
  /** Every override, grouped by the real state id it belongs to. */
  const overridesById = $derived.by(() => {
    const map = new SvelteMap<string, SourceOverride[]>();
    for (const override of getOverrideRegistry().overrides) {
      const id = stateIdFor(override.stateId, getVariables());
      const list = map.get(id) ?? [];
      list.push(override);
      map.set(id, list);
    }
    return map;
  });
  /** Override names/labels per real state id, so a search finds a repair. */
  const overrideNamesById = $derived.by(() => {
    const map = new SvelteMap<string, string[]>();
    for (const [id, list] of overridesById) {
      map.set(
        id,
        list.flatMap((override) => [override.name, override.label ?? ""]),
      );
    }
    return map;
  });
  const filtered = $derived(
    applyFilters(
      allStates,
      pickerFilters,
      roomsOf,
      functionsOf,
      (id) => overrideNamesById.get(id) ?? [],
    ),
  );
  // Global state variables, as the pickable aliases they are: the search box
  // filters them by name, id, the broker state's name and unit, the other
  // filters stay for the broker tree (a variable's adapter is not its own).
  const searchText = $derived((pickerFilters.search ?? "").toLowerCase());
  const variableNode = $derived(
    buildVariableNode(
      getVariables()
        .filter((v) => v.stateId)
        .filter((v) =>
          variableMatches(
            v,
            objects.get(v.stateId!),
            pickerFilters.search ?? "",
          ),
        ),
      objects,
    ),
  );
  const tree = $derived(buildStateTree(filtered, objects));
  const filteredOptions = $derived(
    applyFilters(
      optionStates,
      pickerFilters,
      roomsOf,
      functionsOf,
      (id) => overrideNamesById.get(id) ?? [],
    ),
  );
  const optionTree = $derived.by(() => {
    if (!optionsRoot) return [];
    const query = (pickerFilters.search ?? "").trim().toLowerCase();
    const matched = new SvelteSet(filteredOptions.map((state) => state.id));
    return optionGroups(objects, optionsRoot)
      .map((group) => {
        const groupMatch =
          !!query &&
          (group.name.toLowerCase().includes(query) ||
            group.id.toLowerCase().includes(query));
        const children = group.options
          .filter((option) => groupMatch || matched.has(option.id))
          .map((option) => ({
            id: option.id,
            label: option.name,
            kind: "state" as const,
            obj: option.object,
          }));
        return {
          id: group.id,
          label: group.name,
          kind: "folder" as const,
          children,
        };
      })
      .filter((group) => group.children.length > 0);
  });

  /** Logic outputs: a trigger for events, the output state for a value. */
  const logicRows = $derived.by(() => {
    if (!logicPick) return [];
    return logics
      .filter(
        (logic) => !searchText || logic.id.toLowerCase().includes(searchText),
      )
      .map((logic) => {
        let targetRef: string | undefined;
        if (logic.output?.scope === "state") targetRef = logic.output.ref;
        else if (logic.output?.scope === "logic" && ioBroker.namespace) {
          targetRef = `${ioBroker.namespace}.Logic.${logic.id}`;
        }
        const ref = logicPick === "trigger" ? `$logic.${logic.id}` : targetRef;
        return ref
          ? { id: logic.id, name: logic.id, ref, targetRef }
          : null;
      })
      .filter((row) => row !== null)
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          }) || a.id.localeCompare(b.id),
      );
  });

  function pick(id: string, overrideId?: string) {
    if (onPick) onPick(id, overrideId);
    else onToggle(id);
  }

  /** Clipboard text finds a state by its id/name (or variable/logic name). */
  function clipboardMatches(text: string): boolean {
    if (tab === "logic") {
      return logics.some((logic) =>
        logic.id.toLowerCase().includes(text.toLowerCase()),
      );
    }
    if (tab === "variables") {
      return getVariables().some(
        (v) =>
          !!v.stateId &&
          variableMatches(v, objects.get(v.stateId), text),
      );
    }
    const needle = text.toLowerCase().replace(/\s+/g, "");
    const pool = tab === "options" ? optionStates : allStates;
    return pool.some((state) =>
      `${state.id} ${state.obj?.common?.name ?? ""}`
        .toLowerCase()
        .replace(/\s+/g, "")
        .includes(needle),
    );
  }

  async function useClipboardSearch(): Promise<void> {
    const text = clipboardSearchCandidate(await readClipboardText());
    if (text && clipboardMatches(text)) pickerFilters.search = text;
    searchInput?.focus();
  }

  /** A one-click tree pick: remember its folder for the next open. A variable
   *  leaf stores the real state so the next open lands in the broker tree. */
  function pickFromTree(id: string, overrideId?: string) {
    const variable = getVariables().find((v) => v.name === id);
    const target = variable?.stateId ? String(variable.stateId) : id;
    rememberPickedState(target);
    pick(target, overrideId);
  }

  function overridesFor(stateId: string): SourceOverride[] {
    return overridesById.get(stateId) ?? [];
  }

  function toggleOverrides(id: string) {
    if (expandedOverrides.has(id)) expandedOverrides.delete(id);
    else expandedOverrides.add(id);
  }

  function openHistory(stateId: string): void {
    historyForm = { id: stateId };
  }

  /** The synthetic control the history editor writes back. */
  const historyControl = $derived(
    historyForm
      ? {
          id: historyForm.id,
          feature: "history",
          stateId: historyForm.id,
          writable: false,
          history: sparklineFor(historyForm.id) ?? {
            duration: 2,
            durationUnit: "days" as const,
          },
        }
      : undefined,
  );

  function addOverride(stateId: string, object: any) {
    overrideForm = { stateId, object };
  }

  function editOverride(
    stateId: string,
    object: any,
    override: SourceOverride,
  ) {
    overrideForm = { stateId, object, override };
  }

  /** The picker owns the document write, so the modal stays a form. A failed
   *  save throws: the modal shows the reason and keeps the draft. */
  async function saveOverride(next: SourceOverride): Promise<void> {
    if (!isOverridesWritable()) {
      throw new Error("The override list is not readable — nothing was saved.");
    }
    const registry = getOverrideRegistry();
    const result = await commitOverrides(
      upsertOverride(registry, next),
      registry.updatedAt,
    );
    if (result !== "saved") {
      throw new Error(
        result === "conflict"
          ? "The override list changed elsewhere — review and save again."
          : "The override could not be saved (not connected?).",
      );
    }
    overrideForm = null;
    expandedOverrides.add(stateIdFor(next.stateId, getVariables()));
  }

  async function deleteOverride(id: string): Promise<void> {
    if (!isOverridesWritable()) {
      throw new Error(
        "The override list is not readable — nothing was deleted.",
      );
    }
    const registry = getOverrideRegistry();
    const result = await commitOverrides(
      removeOverride(registry, id),
      registry.updatedAt,
    );
    if (result !== "saved") {
      throw new Error(
        result === "conflict"
          ? "The override list changed elsewhere — review and delete again."
          : "The override could not be deleted (not connected?).",
      );
    }
    overrideForm = null;
  }

  async function confirmOverrideDelete(): Promise<void> {
    if (!pendingOverrideDelete) return;
    deleteError = "";
    try {
      await deleteOverride(pendingOverrideDelete.id);
      pendingOverrideDelete = null;
    } catch (error) {
      deleteError = error instanceof Error ? error.message : String(error);
    }
  }

  /** Alias link: reveal the original state whatever filters were set. */
  function goToAlias(base: string) {
    pickerFilters.adapter = "";
    pickerFilters.room = [];
    pickerFilters.functions = [];
    tab = "states";
    pickerFilters.search = base;
  }

  /** Branch ids of a state id, adapter first down to its parent folder. */
  function parentIds(id: string): string[] {
    const parts = id.split(".");
    const out: string[] = [];
    for (let n = 2; n < parts.length; n++)
      out.push(parts.slice(0, n).join("."));
    return out;
  }

  async function scrollTo(selector: string): Promise<boolean> {
    await tick();
    const el = resultsEl?.querySelector(selector);
    el?.scrollIntoView({ block: "center" });
    return !!el;
  }

  // The item's own state wins over the last pick: expand its folder chain and
  // bring its line into view, clearing remembered filters only if they hide it.
  // Otherwise the next pick opens at the last picked state's line.
  onMount(async () => {
    let focus = currentState;
    if (focus) {
      // A variable or logic ref is not a broker state: leave the tree alone.
      if (!allStates.some((s) => s.id === focus)) return;
      if (!filtered.some((s) => s.id === focus)) {
        pickerFilters.adapter = "";
        pickerFilters.room = [];
        pickerFilters.functions = [];
      }
    } else {
      focus = takePickedState();
    }
    if (!focus) return;
    if (optionsRoot && focus.startsWith(`${optionsRoot}.`)) {
      tab = "options";
    }
    const parents = parentIds(focus);
    for (const id of parents) pickerExpanded.add(id);
    // The item's own state: show its overrides too, not just its line.
    if (overridesFor(focus).length) expandedOverrides.add(focus);
    const found = await scrollTo(`[data-node="state:${focus}"]`);
    const parent = parents[parents.length - 1];
    if (!found && parent) await scrollTo(`[data-branch="${parent}"]`);
  });

  // A search unfolds the chain to its first match and scrolls that line in.
  $effect(() => {
    if (tab !== "states" && tab !== "options") return;
    if (!(pickerFilters.search ?? "").trim()) return;
    const found = firstState(tab === "options" ? optionTree : tree);
    if (!found) return;
    for (const id of found.branches) pickerExpanded.add(id);
    void scrollTo(`[data-node="state:${found.leaf}"]`);
  });

  // Fetch values for the visible (expanded) leaves plus every derived
  // override's inputs: the alias target a formula reads is usually not a row
  // in this tree, and an unloaded input turns the value into NaN.
  $effect(() => {
    if (tab !== "states" && tab !== "options") return;
    const ids = collectVisibleLeaves(
      tab === "options" ? optionTree : tree,
      pickerExpanded,
      200,
    );
    for (const override of getOverrideRegistry().overrides) {
      if (override.kind === "derived") ids.push(...(override.inputs ?? []));
    }
    if (!ids.length) return;
    const t = setTimeout(() => void fetchPickerValues(ids), 150);
    return () => clearTimeout(t);
  });
</script>

<div class="tabs" role="tablist" aria-label="Pick from">
  <button
    type="button"
    role="tab"
    class="tab"
    class:active={tab === "states"}
    aria-selected={tab === "states"}
    onclick={() => (tab = "states")}>States</button
  >
  {#if optionsRoot}
    <button
      type="button"
      role="tab"
      class="tab"
      class:active={tab === "options"}
      aria-selected={tab === "options"}
      onclick={() => (tab = "options")}>Options</button
    >
  {/if}
  <button
    type="button"
    role="tab"
    class="tab"
    class:active={tab === "variables"}
    aria-selected={tab === "variables"}
    onclick={() => (tab = "variables")}>Variables</button
  >
  {#if logicPick}
    <button
      type="button"
      role="tab"
      class="tab"
      class:active={tab === "logic"}
      aria-selected={tab === "logic"}
      onclick={() => (tab = "logic")}>Logic</button
    >
  {/if}
</div>

{#if tab === "states"}
  <div class="filters">
    <div class="search-row">
      <input
        type="search"
        placeholder="Search id or name…"
        bind:value={pickerFilters.search}
        bind:this={searchInput}
      />
      <IconButton
        icon="content_paste"
        label="Use clipboard text as search"
        title="Use clipboard text as search"
        onclick={() => void useClipboardSearch()}
      />
    </div>
    <select bind:value={pickerFilters.adapter}>
      <option value="">All adapters</option>
      {#each adapters as a (a)}
        <option value={a}>{a}</option>
      {/each}
    </select>
    <MultiSelect
      options={roomOptions}
      selected={pickerFilters.room}
      {enums}
      placeholder="All rooms"
      onChange={(v) => (pickerFilters.room = v)}
    />
    <MultiSelect
      options={functionOptions}
      selected={pickerFilters.functions}
      {enums}
      placeholder="All functions"
      onChange={(v) => (pickerFilters.functions = v)}
    />
  </div>

  <div class="results" bind:this={resultsEl}>
    {#if filtered.length === 0}
      <p class="empty text-muted">No matching states.</p>
    {:else}
      <StateTree
        nodes={tree}
        {selection}
        currentId={currentState}
        {currentOverride}
        {onToggle}
        onPick={onPick ? pickFromTree : undefined}
        {enums}
        {objects}
        onAlias={goToAlias}
        {onOpenState}
        onHistory={canManageOverrides ? openHistory : undefined}
        overridesOf={canManageOverrides ? overridesFor : undefined}
        expandedOverrides={canManageOverrides ? expandedOverrides : undefined}
        onToggleOverrides={canManageOverrides ? toggleOverrides : undefined}
        onAddOverride={canManageOverrides ? addOverride : undefined}
        onEditOverride={canManageOverrides ? editOverride : undefined}
        onDeleteOverride={canManageOverrides
          ? (_stateId, _object, override) => (pendingOverrideDelete = override)
          : undefined}
      />
    {/if}
  </div>
{:else if tab === "options"}
  <div class="filters">
    <div class="search-row">
      <input
        type="search"
        placeholder="Search id or name…"
        bind:value={pickerFilters.search}
        bind:this={searchInput}
      />
      <IconButton
        icon="content_paste"
        label="Use clipboard text as search"
        title="Use clipboard text as search"
        onclick={() => void useClipboardSearch()}
      />
    </div>
    <select bind:value={pickerFilters.adapter}>
      <option value="">All adapters</option>
      {#each adapters as a (a)}
        <option value={a}>{a}</option>
      {/each}
    </select>
    <MultiSelect
      options={roomOptions}
      selected={pickerFilters.room}
      {enums}
      placeholder="All rooms"
      onChange={(v) => (pickerFilters.room = v)}
    />
    <MultiSelect
      options={functionOptions}
      selected={pickerFilters.functions}
      {enums}
      placeholder="All functions"
      onChange={(v) => (pickerFilters.functions = v)}
    />
  </div>

  <div class="results" bind:this={resultsEl}>
    {#if optionTree.length === 0}
      <p class="empty text-muted">No matching options.</p>
    {:else}
      <StateTree
        nodes={optionTree}
        {selection}
        currentId={currentState}
        {currentOverride}
        {onToggle}
        onPick={onPick ? pickFromTree : undefined}
        {enums}
        {objects}
        onAlias={goToAlias}
        {onOpenState}
        onHistory={canManageOverrides ? openHistory : undefined}
        overridesOf={canManageOverrides ? overridesFor : undefined}
        expandedOverrides={canManageOverrides ? expandedOverrides : undefined}
        onToggleOverrides={canManageOverrides ? toggleOverrides : undefined}
        onAddOverride={canManageOverrides ? addOverride : undefined}
        onEditOverride={canManageOverrides ? editOverride : undefined}
        onDeleteOverride={canManageOverrides
          ? (_stateId, _object, override) => (pendingOverrideDelete = override)
          : undefined}
      />
    {/if}
  </div>
{:else if tab === "variables"}
  <div class="filters simple">
    <div class="search-row">
      <input
        type="search"
        placeholder="Search variables…"
        bind:value={pickerFilters.search}
        bind:this={searchInput}
      />
      <IconButton
        icon="content_paste"
        label="Use clipboard text as search"
        title="Use clipboard text as search"
        onclick={() => void useClipboardSearch()}
      />
    </div>
  </div>
  <div class="results">
    {#if !variableNode}
      <p class="empty text-muted">No state variables.</p>
    {:else}
      <StateTree
        nodes={variableNode.children ?? []}
        {selection}
        currentId={currentState}
        {currentOverride}
        {onToggle}
        onPick={onPick ? pickFromTree : undefined}
        {enums}
        {objects}
        onAlias={goToAlias}
        {onOpenState}
        onHistory={canManageOverrides ? openHistory : undefined}
        overridesOf={canManageOverrides ? overridesFor : undefined}
        expandedOverrides={canManageOverrides ? expandedOverrides : undefined}
        onToggleOverrides={canManageOverrides ? toggleOverrides : undefined}
        onAddOverride={canManageOverrides ? addOverride : undefined}
        onEditOverride={canManageOverrides ? editOverride : undefined}
        onDeleteOverride={canManageOverrides
          ? (_stateId, _object, override) => (pendingOverrideDelete = override)
          : undefined}
      />
    {/if}
  </div>
{:else}
  <div class="filters simple">
    <div class="search-row">
      <input
        type="search"
        placeholder="Search logics…"
        bind:value={pickerFilters.search}
        bind:this={searchInput}
      />
      <IconButton
        icon="content_paste"
        label="Use clipboard text as search"
        title="Use clipboard text as search"
        onclick={() => void useClipboardSearch()}
      />
    </div>
  </div>
  <div class="results">
    {#if logicRows.length === 0}
      <p class="empty text-muted">No logic output to pick.</p>
    {:else}
      <ul class="logic-list">
        {#each logicRows as row (row.id)}
          <li class="logic-item">
            <button
              type="button"
              class="logic-row"
              title={row.ref}
              onclick={() => pick(row.ref)}
            >
              <span class="logic-name">{row.name}</span>
              <span class="logic-ref">{row.ref}</span>
            </button>
            {#if row.targetRef && row.targetRef !== row.ref}
              <IconButton
                icon="arrow_outward"
                label={`Select target state ${row.targetRef}`}
                title={`Target state: ${row.targetRef}`}
                onclick={() => pick(row.targetRef!)}
              />
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}

{#if historyForm && historyControl}
  <div class="history-form">
    <div class="history-form-head">
      <span class="label-mono">Sparkline — {historyForm.id}</span>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => (historyForm = null)}
      >
        Close
      </button>
    </div>
    <HistoryEditor
      inline
      control={historyControl}
      onChange={(c) => {
        if (c.history) void saveSparkline(historyForm!.id, c.history);
        else void removeSparkline(historyForm!.id);
      }}
      onClose={() => (historyForm = null)}
    />
  </div>
{/if}

{#if overrideForm}
  <SourceOverrideModal
    stateId={overrideForm.stateId}
    object={overrideForm.object}
    override={overrideForm.override}
    existingNames={overridesFor(overrideForm.stateId).map((o) => o.name)}
    onSave={saveOverride}
    onDelete={deleteOverride}
    onClose={() => (overrideForm = null)}
  />
{/if}

{#if pendingOverrideDelete}
  <ConfirmModal
    title={deleteTitle("override", pendingOverrideDelete.name)}
    confirmLabel="Delete"
    onConfirm={confirmOverrideDelete}
    onCancel={() => {
      pendingOverrideDelete = null;
      deleteError = "";
    }}
  >
    <p class="text-muted">
      Slots bound to it fall back to the raw state; rules naming it lose the
      local.
    </p>
    {#if deleteError}
      <p class="error">{deleteError}</p>
    {/if}
  </ConfirmModal>
{/if}

<style>
  .history-form {
    margin-top: 0.75rem;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-container-low);
  }

  .history-form-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.4rem;
  }

  .tabs {
    display: flex;
    gap: 0.25rem;
    border-bottom: 1px solid var(--border-color);
  }

  .tab {
    padding: 0.3rem 0.7rem;
    border: none;
    border-radius: 0 0 0 0;
    background: transparent;
    color: var(--text-muted);
    font-size: var(--body-sm);
    cursor: pointer;
  }

  .tab:hover {
    color: var(--text-color);
  }

  .tab.active {
    color: var(--primary-color);
    box-shadow: inset 0 -2px 0 var(--primary-color);
  }

  .filters {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr 1fr;
    gap: 0.5rem;
  }

  .filters.simple {
    grid-template-columns: 1fr;
  }

  .search-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    min-width: 0;
  }

  .search-row input {
    flex: 1 1 auto;
  }

  .filters input,
  .filters select {
    min-width: 0;
    padding: 0.35rem;
  }

  .results {
    flex: 1 1 auto;
    overflow: auto;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    padding: 0.35rem;
    min-height: 12rem;
  }

  .empty {
    padding: 0.5rem;
    font-size: var(--body-sm);
  }

  .logic-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .logic-item {
    display: flex;
    align-items: center;
    gap: 0.2rem;
  }

  .logic-row {
    display: flex;
    align-items: baseline;
    flex: 1 1 auto;
    min-width: 0;
    gap: 0.5rem;
    padding: 0.2rem 0.35rem;
    border: none;
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .logic-row:hover {
    background: var(--surface-container);
  }

  .logic-name {
    font-weight: 600;
  }

  .logic-ref {
    margin-left: auto;
    font-family: var(--font-family);
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  @media (max-width: 640px) {
    .filters {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
