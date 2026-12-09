<script lang="ts">
  import { onMount } from "svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    ensureOptionsRoot,
    mergedCommon,
    optionGroups,
    optionsRootId,
  } from "#lib/config/options.ts";
  import { browserOptionStoreIO } from "#lib/config/options-io.ts";
  import { localizeName } from "#lib/config/format.ts";
  import OptionsHeader from "#lib/components/options/OptionsHeader.svelte";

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

  // A rename changes the root id; the copied marker makes it discoverable.
  $effect(() => {
    const found = optionsRootId(objects);
    if (found && found !== rootId) rootId = found;
  });

  async function loadRoot(): Promise<void> {
    loading = true;
    error = "";
    try {
      const ready = await ensureOptionsRoot(objects, browserOptionStoreIO);
      rootId = ready.id;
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
      {rootId}
      name={rootName}
      groupCount={groups.length}
      {optionCount}
      onsave={saveRootName}
    />
    {#if groups.length === 0}
      <div class="card empty-state">
        <p class="text-muted">No groups yet — add one.</p>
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

<style>
  .options-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: 100%;
    min-height: 0;
  }
</style>
