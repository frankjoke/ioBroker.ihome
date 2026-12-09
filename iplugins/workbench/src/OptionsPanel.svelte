<script lang="ts">
  import { onMount } from "svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    availabilityProblems,
    ensureOptionsRoot,
    mergedCommon,
    optionGroups,
    optionsRootId,
    optionSubtree,
    type OptionItem,
  } from "#lib/config/options.ts";
  import {
    deleteOptionSubtree,
    type OptionRenameScope,
  } from "#lib/config/option-rename.ts";
  import {
    findOptionReferences,
    type OptionReference,
  } from "#lib/config/option-references.ts";
  import {
    browserOptionReferenceIO,
    browserOptionStoreIO,
  } from "#lib/config/options-io.ts";
  import { localizeName } from "#lib/config/format.ts";
  import OptionsHeader from "#lib/components/options/OptionsHeader.svelte";
  import OptionsGroupRow from "#lib/components/options/OptionsGroupRow.svelte";
  import OptionCreateModal from "#lib/components/options/OptionCreateModal.svelte";
  import OptionStateRow from "#lib/components/options/OptionStateRow.svelte";
  import OptionRenameModal from "#lib/components/options/OptionRenameModal.svelte";
  import OptionReferences from "#lib/components/options/OptionReferences.svelte";
  import StateCreateModal from "#lib/components/states/StateCreateModal.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";

  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);
  let rootId = $state<string | null>(null);
  let loading = $state(true);
  let error = $state("");

  const rootObject = $derived(rootId ? objects.get(rootId) : undefined);
  const groups = $derived.by(() =>
    rootId ? optionGroups(objects, rootId) : [],
  );
  const optionCount = $derived(
    groups.reduce((count, group) => count + group.options.length, 0),
  );
  const rootName = $derived(
    localizeName(rootObject?.common?.name) || "iHome.Options",
  );

  let search = $state("");
  let sortDir = $state<"asc" | "desc">("asc");
  let openGroup = $state<string | null>(null);
  let openOption = $state<string | null>(null);
  let groupDirty = $state(false);
  let optionDirty = $state(false);
  let headerDirty = $state(false);
  let createGroupOpen = $state(false);
  let createOptionGroup = $state<string | null>(null);
  let pendingOptionDelete = $state<OptionItem | null>(null);
  let deletingOption = $state(false);
  let optionDeleteError = $state("");
  let renameScope = $state<OptionRenameScope | null>(null);
  let deleteRefs = $state<OptionReference[]>([]);
  let deleteRefErrors = $state<string[]>([]);
  let deleteRefsBusy = $state(false);
  const requestedValues = new Set<string>();
  let pendingDelete = $state<{
    kind: "group" | "root";
    id: string;
    name: string;
    count: number;
  } | null>(null);
  let deleting = $state(false);
  let deleteError = $state("");
  let pendingAction = $state<(() => void) | null>(null);
  let askDiscard = $state(false);
  let headerRef = $state<{ reset(): void } | null>(null);

  const deleteBlocked = $derived(
    deleteRefsBusy || deleteRefErrors.length > 0,
  );

  const shownGroups = $derived.by(() => {
    const query = search.trim().toLowerCase();
    const matches = (text: string) => text.toLowerCase().includes(query);
    const dir = sortDir === "asc" ? 1 : -1;
    const rows = groups
      .map((group) => {
        const groupMatch =
          !query || matches(group.name) || matches(group.id);
        const options = groupMatch
          ? group.options
          : group.options.filter(
              (option) => matches(option.name) || matches(option.id),
            );
        return { ...group, options };
      })
      .filter((group) => !query || group.options.length > 0)
      .sort((a, b) => dir * a.name.localeCompare(b.name));
    for (const group of rows) {
      group.options.sort((a, b) => dir * a.name.localeCompare(b.name));
    }
    return rows;
  });

  // A rename changes the root id; the copied marker makes it discoverable.
  $effect(() => {
    const found = optionsRootId(objects);
    if (found && found !== rootId) rootId = found;
  });

  /** Re-read the options subtree and drop cache rows that no longer exist. */
  async function refreshOptionsTree(root: string): Promise<void> {
    const range = { startkey: `${root}.`, endkey: `${root}.\u9999` };
    const results = await Promise.all([
      ioBroker.emitAsync("getObjectView", "object", "channel", range),
      ioBroker.emitAsync("getObjectView", "object", "state", range),
    ]);
    const live = new Set<string>();
    for (const result of results as {
      rows?: { id?: string; value?: Record<string, any> }[];
    }[]) {
      for (const row of result?.rows ?? []) {
        if (!row.id || !row.value) continue;
        live.add(row.id);
        (ioBroker.objects as any)?.update?.(row.id, row.value);
      }
    }
    for (const id of [...objects.keys()]) {
      if (id.startsWith(`${root}.`) && !live.has(id)) {
        (ioBroker.objects as any)?.delete?.(id);
      }
    }
  }

  async function loadRoot(): Promise<void> {
    loading = true;
    error = "";
    try {
      const ready = await ensureOptionsRoot(objects, browserOptionStoreIO);
      rootId = ready.id;
      await refreshOptionsTree(ready.id).catch(() => undefined);
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      loading = false;
    }
  }

  async function saveRootName(name: string): Promise<void> {
    if (!rootId || !rootObject) throw new Error("The options store is missing.");
    await browserOptionStoreIO.setObject(
      rootId,
      mergedCommon(rootObject, { name }),
    );
  }

  async function saveGroupName(
    groupId: string,
    object: Record<string, any>,
    name: string,
  ): Promise<void> {
    await browserOptionStoreIO.setObject(
      groupId,
      mergedCommon(object, { name }),
    );
  }

  function groupProblem(id: string): string | undefined {
    if (!rootId) return "The options store is missing.";
    if (id.split(".").slice(0, -1).join(".") !== rootId) {
      return `The group must be directly under ${rootId}.`;
    }
    return availabilityProblems(objects, [id], new Set())[0];
  }

  function onGroupCreated(id: string): void {
    createGroupOpen = false;
    openGroup = id;
    void ioBroker.getObject(id, true);
  }

  function groupCount(id: string): number {
    return optionSubtree(objects, id).filter(
      (entry) => entry.object.type === "state",
    ).length;
  }

  function parentOf(id: string): string {
    return id.split(".").slice(0, -1).join(".");
  }

  function createOption(groupId: string): void {
    createOptionGroup = groupId;
  }

  function onOptionCreated(id: string): void {
    createOptionGroup = null;
    openGroup = parentOf(id);
    openOption = id;
    optionDirty = false;
    void ioBroker.getObject(id, true);
    void ioBroker.getState(id, true);
  }

  function toggleOption(option: OptionItem): void {
    if (openOption === option.id) {
      runOrDiscard(() => {
        optionDirty = false;
        openOption = null;
      });
      return;
    }
    runOrDiscard(() => {
      optionDirty = false;
      openGroup = parentOf(option.id);
      openOption = option.id;
    });
  }

  function requestOptionDelete(option: OptionItem): void {
    pendingOptionDelete = option;
    optionDeleteError = "";
    void loadDeleteReferences(option.id);
  }

  async function confirmOptionDelete(): Promise<void> {
    if (!pendingOptionDelete || deletingOption || deleteBlocked) return;
    const target = pendingOptionDelete;
    deletingOption = true;
    optionDeleteError = "";
    try {
      const result = await deleteOptionSubtree(
        optionSubtree(objects, target.id),
        browserOptionStoreIO,
      );
      if (!result.ok) {
        optionDeleteError = `${result.error}${
          result.leftovers.length
            ? ` Remaining: ${result.leftovers.join(", ")}`
            : ""
        }`;
        return;
      }
      if (openOption === target.id) {
        openOption = null;
        optionDirty = false;
      }
      pendingOptionDelete = null;
      toast.success(`Option “${target.name}” deleted.`);
    } catch (failure) {
      optionDeleteError =
        failure instanceof Error ? failure.message : String(failure);
    } finally {
      deletingOption = false;
    }
  }

  // Fetch a value once per visible option; the state editor subscribes on open.
  $effect(() => {
    for (const group of groups) {
      for (const option of group.options) {
        if (requestedValues.has(option.id)) continue;
        requestedValues.add(option.id);
        void ioBroker.getState(option.id, true);
      }
    }
  });

  function closeEditorsFor(id: string): void {
    if (
      openOption &&
      (openOption === id || openOption.startsWith(`${id}.`))
    ) {
      openOption = null;
      optionDirty = false;
    }
    if (
      openGroup &&
      (id === rootId ||
        openGroup === id ||
        openGroup.startsWith(`${id}.`))
    ) {
      openGroup = null;
      groupDirty = false;
    }
  }

  function requestRename(scope: OptionRenameScope): void {
    runOrDiscard(() => {
      closeEditorsFor(scope.id);
      renameScope = scope;
    });
  }

  function onRenamed(newRootId: string): void {
    renameScope = null;
    rootId = newRootId;
    openGroup = null;
    openOption = null;
    groupDirty = false;
    optionDirty = false;
    headerDirty = false;
    void ioBroker.getObject(newRootId, true);
  }

  async function loadDeleteReferences(id: string): Promise<void> {
    deleteRefs = [];
    deleteRefErrors = [];
    deleteRefsBusy = true;
    try {
      const found = await findOptionReferences(
        optionSubtree(objects, id).map((entry) => entry.id),
        browserOptionReferenceIO(),
      );
      deleteRefs = found.references;
      deleteRefErrors = found.errors;
    } catch (failure) {
      deleteRefErrors = [
        failure instanceof Error ? failure.message : String(failure),
      ];
    } finally {
      deleteRefsBusy = false;
    }
  }

  function requestRootDelete(): void {
    if (!rootId) return;
    pendingDelete = {
      kind: "root",
      id: rootId,
      name: rootName,
      count: groupCount(rootId),
    };
    void loadDeleteReferences(rootId);
  }

  function requestGroupDelete(group: { id: string; name: string }): void {
    pendingDelete = {
      kind: "group",
      id: group.id,
      name: group.name,
      count: groupCount(group.id),
    };
    void loadDeleteReferences(group.id);
  }

  function retryDeleteReferences(): void {
    const id = pendingDelete?.id ?? pendingOptionDelete?.id;
    if (id) void loadDeleteReferences(id);
  }

  async function confirmDelete(): Promise<void> {
    if (!pendingDelete || deleting || deleteBlocked) return;
    const target = pendingDelete;
    deleting = true;
    deleteError = "";
    try {
      const result = await deleteOptionSubtree(
        optionSubtree(objects, target.id),
        browserOptionStoreIO,
      );
      if (!result.ok) {
        deleteError = `${result.error}${
          result.leftovers.length
            ? ` Remaining: ${result.leftovers.join(", ")}`
            : ""
        }`;
        return;
      }
      if (target.kind === "root") {
        rootId = null;
        openGroup = null;
        openOption = null;
        groupDirty = false;
        optionDirty = false;
      } else if (openGroup === target.id) {
        openGroup = null;
        openOption = null;
        groupDirty = false;
        optionDirty = false;
      }
      pendingDelete = null;
      toast.success(
        `${target.kind === "root" ? "Options store" : `Group “${target.name}”`} deleted.`,
      );
    } catch (failure) {
      deleteError =
        failure instanceof Error ? failure.message : String(failure);
    } finally {
      deleting = false;
    }
  }

  function runOrDiscard(action: () => void): void {
    if (groupDirty || optionDirty || headerDirty) {
      pendingAction = action;
      askDiscard = true;
      return;
    }
    headerRef?.reset();
    headerDirty = false;
    action();
  }

  function toggleGroup(id: string): void {
    if (openGroup === id) {
      runOrDiscard(() => {
        groupDirty = false;
        optionDirty = false;
        openOption = null;
        openGroup = null;
      });
    } else {
      runOrDiscard(() => {
        groupDirty = false;
        optionDirty = false;
        openOption = null;
        openGroup = id;
      });
    }
  }

  onMount(() => {
    void loadRoot();
  });
</script>

<div class="options-panel">
  {#if loading}
    <div class="card empty-state">
      <p class="text-muted">Loading options…</p>
    </div>
  {:else if error}
    <div class="card empty-state">
      <p class="text-danger">{error}</p>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        onclick={() => void loadRoot()}>Retry</button
      >
    </div>
  {:else if rootId && rootObject}
    <OptionsHeader
      bind:this={headerRef}
      {rootId}
      name={rootName}
      groupCount={groups.length}
      {optionCount}
      onsave={saveRootName}
      onaddgroup={() => (createGroupOpen = true)}
      onrenameid={() => requestRename({ kind: "root", id: rootId })}
      ondelete={requestRootDelete}
      ondirty={(dirty) => (headerDirty = dirty)}
    />

    {#if groups.length > 0}
      <div class="filter-block">
        <span class="label-mono">Filters</span>
        <div class="filter-bar">
          <input
            type="search"
            placeholder="Search groups and options…"
            bind:value={search}
          />
          <button
            type="button"
            class="btn btn-outline btn-sm"
            title="Sort by name"
            aria-label={`Sort by name ${sortDir === "asc" ? "descending" : "ascending"}`}
            onclick={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
          >
            Sort {sortDir === "asc" ? "↑" : "↓"}
          </button>
        </div>
      </div>
    {/if}

    {#if groups.length === 0}
      <div class="card empty-state">
        <p class="text-muted">No groups yet — add one.</p>
      </div>
    {:else if shownGroups.length === 0}
      <div class="card empty-state">
        <p class="text-muted">No options match the search.</p>
      </div>
    {:else}
      <div class="options-list">
        {#each shownGroups as group (group.id)}
          <OptionsGroupRow
            {group}
            open={openGroup === group.id}
            onopen={() => toggleGroup(group.id)}
            onclose={() => toggleGroup(group.id)}
            onrename={(name) => saveGroupName(group.id, group.object, name)}
            onadd={() => createOption(group.id)}
            onrenameid={() =>
              requestRename({ kind: "group", id: group.id })}
            ondelete={() => requestGroupDelete(group)}
            ondirty={(dirty) => {
              if (openGroup === group.id) groupDirty = dirty;
            }}
          >
            <div class="section-panel options">
              {#if group.options.length === 0}
                <p class="hint text-muted">
                  No options yet — use + Option.
                </p>
              {/if}
              {#each group.options as option (option.id)}
                <OptionStateRow
                  {option}
                  live={ioBroker.states.get(option.id)}
                  open={openOption === option.id}
                  onopen={() => toggleOption(option)}
                  onclose={() => toggleOption(option)}
                  onrenameid={() =>
                    requestRename({ kind: "option", id: option.id })}
                  ondelete={() => requestOptionDelete(option)}
                  onchanged={(name) =>
                    toast.success(
                      `Option “${name || option.name}” saved.`,
                    )}
                  ondirty={(dirty) => {
                    if (openOption === option.id) optionDirty = dirty;
                  }}
                />
              {/each}
              <div class="add-option">
                <button
                  type="button"
                  class="btn btn-outline btn-sm"
                  onclick={() => createOption(group.id)}
                >
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >add</span
                  >
                  Option
                </button>
              </div>
            </div>
          </OptionsGroupRow>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="card empty-state">
      <p class="text-muted">
        No options store yet. Create it to share settings across iHome
        instances.
      </p>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        onclick={() => void loadRoot()}>Create options store</button
      >
    </div>
  {/if}
</div>

{#if createGroupOpen && rootId}
  <StateCreateModal
    mode="folder"
    initialId={`${rootId}.`}
    initialObjectType="channel"
    lockObjectType
    validate={groupProblem}
    oncreated={onGroupCreated}
    onclose={() => (createGroupOpen = false)}
  />
{/if}

{#if createOptionGroup && rootId}
  <OptionCreateModal
    {rootId}
    groups={groups}
    initialGroupId={createOptionGroup}
    oncreated={onOptionCreated}
    onclose={() => (createOptionGroup = null)}
  />
{/if}

{#if pendingOptionDelete}
  <ConfirmModal
    title={deleteTitle("option", pendingOptionDelete.name)}
    confirmLabel="Delete"
    confirmDisabled={deleteBlocked}
    onConfirm={() => void confirmOptionDelete()}
    onCancel={() => {
      pendingOptionDelete = null;
      optionDeleteError = "";
      deleteRefs = [];
      deleteRefErrors = [];
    }}
  >
    <p class="text-muted">
      <span class="mono">{pendingOptionDelete.id}</span> is removed from the
      broker; its history stays with the old id.
    </p>
    <OptionReferences
      references={deleteRefs}
      errors={deleteRefErrors}
      busy={deleteRefsBusy}
    />
    {#if deleteRefErrors.length}
      <button
        type="button"
        class="btn btn-sm"
        onclick={retryDeleteReferences}>Retry reference check</button
      >
    {/if}
    {#if optionDeleteError}<p class="text-danger">{optionDeleteError}</p>{/if}
  </ConfirmModal>
{/if}

{#if pendingDelete}
  <ConfirmModal
    title={deleteTitle(
      pendingDelete.kind === "root" ? "options store" : "group",
      pendingDelete.name,
    )}
    confirmLabel="Delete"
    confirmDisabled={deleteBlocked}
    onConfirm={() => void confirmDelete()}
    onCancel={() => {
      pendingDelete = null;
      deleteError = "";
      deleteRefs = [];
      deleteRefErrors = [];
    }}
  >
    <p class="text-muted">
      {#if pendingDelete.kind === "root"}
        This removes {pendingDelete.count}
        {pendingDelete.count === 1 ? " option" : " options"} and every group
        below it.
      {:else}
        This removes {pendingDelete.count}
        {pendingDelete.count === 1 ? " option" : " options"} in this group.
      {/if}
      Broker history stays with the old ids.
    </p>
    <OptionReferences
      references={deleteRefs}
      errors={deleteRefErrors}
      busy={deleteRefsBusy}
    />
    {#if deleteRefErrors.length}
      <button
        type="button"
        class="btn btn-sm"
        onclick={retryDeleteReferences}>Retry reference check</button
      >
    {/if}
    {#if deleteError}<p class="text-danger">{deleteError}</p>{/if}
  </ConfirmModal>
{/if}

{#if renameScope}
  {#key `${renameScope.kind}:${renameScope.id}`}
    <OptionRenameModal
      {objects}
      scope={renameScope}
      onrenamed={onRenamed}
      onclose={() => (renameScope = null)}
    />
  {/key}
{/if}

{#if askDiscard}
  <ConfirmModal
    title="Discard unsaved changes?"
    confirmLabel="Discard"
    cancelLabel="Keep editing"
    onConfirm={() => {
      askDiscard = false;
      headerRef?.reset();
      headerDirty = false;
      const action = pendingAction;
      pendingAction = null;
      action?.();
    }}
    onCancel={() => {
      askDiscard = false;
      pendingAction = null;
    }}
  />
{/if}

<style>
  .options-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    min-height: 0;
  }

  .options-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-height: 0;
  }

  .section-panel.options {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .add-option {
    display: flex;
    padding-top: 0.25rem;
  }

  @media (min-width: 821px) {
    .options-list {
      flex: 1 1 auto;
      overflow-y: auto;
    }
  }
</style>
