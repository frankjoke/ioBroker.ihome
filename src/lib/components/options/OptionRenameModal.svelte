<script lang="ts">
  import { untrack } from "svelte";
  import {
    buildOptionRenamePlan,
    executeOptionRename,
    type OptionRenamePlan,
    type OptionRenameScope,
  } from "#lib/config/option-rename.ts";
  import { optionSubtreeIds } from "#lib/config/options.ts";
  import {
    findOptionReferences,
    type OptionReference,
  } from "#lib/config/option-references.ts";
  import {
    browserOptionReferenceIO,
    browserOptionStoreIO,
  } from "#lib/config/options-io.ts";
  import OptionReferences from "./OptionReferences.svelte";

  let {
    objects,
    scope,
    onrenamed,
    onclose,
  }: {
    objects: Map<string, any>;
    scope: OptionRenameScope;
    onrenamed: (newRootId: string) => void;
    onclose: () => void;
  } = $props();

  const currentLeaf = untrack(() => scope.id.split(".").pop() ?? scope.id);
  const currentInput = untrack(() =>
    scope.kind === "root" ? scope.id : currentLeaf,
  );
  let input = $state(currentInput);
  let confirmed = $state(false);
  let busy = $state(false);
  let activePlan = $state<OptionRenamePlan | null>(null);
  let error = $state("");
  let leftovers = $state<string[]>([]);

  let references = $state<OptionReference[]>([]);
  let refErrors = $state<string[]>([]);
  let refsBusy = $state(true);

  const unchanged = $derived(input.trim() === currentInput);
  const result = $derived(
    buildOptionRenamePlan(objects, scope, input.trim()),
  );
  const plan = $derived(
    !unchanged && "plan" in result ? result.plan : null,
  );
  // Once the move starts, the live object map changes; keep showing the plan
  // the user confirmed instead of its reactive "destination exists" error.
  const previewPlan = $derived(activePlan ?? plan);
  const problem = $derived(
    unchanged || activePlan
      ? ""
      : "error" in result
        ? result.error
        : "",
  );
  const oldIds = $derived(optionSubtreeIds(objects, scope.id));
  const parentId = $derived(
    scope.id.split(".").slice(0, -1).join("."),
  );

  const optionsCount = $derived(
    previewPlan?.entries.filter((entry) => entry.object.type === "state")
      .length ?? 0,
  );
  const groupsCount = $derived(
    previewPlan?.entries.filter((entry) => entry.object.type === "channel")
      .length ?? 0,
  );
  const confirmLabel = $derived.by(() => {
    if (!previewPlan) return "Rename";
    if (scope.kind === "option") return "Rename 1 option";
    if (scope.kind === "group") {
      return `Rename group + ${optionsCount} ${optionsCount === 1 ? "option" : "options"}`;
    }
    return `Rename device + ${groupsCount} ${groupsCount === 1 ? "group" : "groups"} + ${optionsCount} ${optionsCount === 1 ? "option" : "options"}`;
  });
  const canConfirm = $derived(
    !!plan &&
      !busy &&
      !refsBusy &&
      refErrors.length === 0 &&
      (references.length === 0 || confirmed),
  );

  async function loadReferences(): Promise<void> {
    refsBusy = true;
    refErrors = [];
    try {
      const found = await findOptionReferences(
        oldIds,
        browserOptionReferenceIO(),
      );
      references = found.references;
      refErrors = found.errors;
    } catch (failure) {
      refErrors = [
        failure instanceof Error ? failure.message : String(failure),
      ];
    } finally {
      refsBusy = false;
    }
  }

  $effect(() => {
    oldIds;
    void loadReferences();
  });

  async function rename(): Promise<void> {
    // Capture the plan: the object map changes while the move runs, so the
    // reactive plan would become null before the success callback needs it.
    const target = plan;
    if (!target || !canConfirm) return;
    activePlan = target;
    busy = true;
    error = "";
    leftovers = [];
    try {
      const outcome = await executeOptionRename(target, browserOptionStoreIO);
      if ("error" in outcome) {
        error = outcome.error;
        leftovers = outcome.leftovers;
        return;
      }
      onrenamed(target.newRootId);
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      busy = false;
    }
  }

  function retryReferences(): void {
    void loadReferences();
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape" && !busy) onclose();
  }}
/>

<div class="modal" role="dialog" aria-modal="true" aria-label="Rename id">
  <div class="modal-card card">
    <h3>Rename id</h3>
    <p class="hint text-muted">
      Current: <span class="mono">{scope.id}</span>
    </p>

    <label class="field">
      <span class="label-mono"
        >{scope.kind === "root" ? "New root id" : "New id leaf"}</span
      >
      {#if scope.kind === "root"}
        <input
          class="mono"
          bind:value={input}
          placeholder={scope.id}
          autocomplete="off"
          oninput={() => {
            if (busy) return;
            activePlan = null;
            error = "";
            leftovers = [];
          }}
        />
      {:else}
        <span class="prefix-row">
          <code class="prefix">{parentId}.</code>
          <input
            class="mono"
            bind:value={input}
            placeholder={currentLeaf}
            autocomplete="off"
            oninput={() => {
              if (busy) return;
              activePlan = null;
              error = "";
              leftovers = [];
            }}
          />
        </span>
      {/if}
    </label>

    {#if unchanged}
      <p class="hint text-muted">Enter a different id to enable the rename.</p>
    {:else if problem}
      <p class="hint text-danger">{problem}</p>
    {/if}

    {#if previewPlan}
      <div class="preview">
        <p class="label-mono">Preview</p>
        <ul>
          {#each previewPlan.entries as entry (entry.oldId)}
            <li>
              <code>{entry.oldId}</code>
              <span aria-hidden="true">→</span>
              <code>{entry.newId}</code>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <div class="references section-panel">
      <div class="references-head">
        <span class="label-mono">References</span>
        {#if !refsBusy && refErrors.length > 0}
          <button type="button" class="btn btn-sm" onclick={retryReferences}
            >Retry</button
          >
        {/if}
      </div>
      <OptionReferences
        {references}
        busy={refsBusy}
        errors={refErrors}
      />
    </div>

    {#if references.length > 0}
      <label class="check">
        <input type="checkbox" bind:checked={confirmed} />
        <span>I understand the references are not rewritten.</span>
      </label>
    {/if}

    <p class="hint text-muted">
      History stays with the old IDs; references are not rewritten.
    </p>

    {#if error}<p class="hint text-danger">{error}</p>{/if}
    {#if leftovers.length}
      <p class="hint text-danger">
        Remaining old ids: {leftovers.join(", ")}
      </p>
    {/if}

    <div class="actions">
      <button type="button" class="btn" disabled={busy} onclick={onclose}
        >Cancel</button
      >
      <button
        type="button"
        class="btn btn-primary"
        disabled={!canConfirm}
        onclick={() => void rename()}>{busy ? "Renaming…" : confirmLabel}</button
      >
    </div>
  </div>
</div>

<style>
  .modal {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1100;
    padding: 1rem;
  }

  .modal-card {
    width: min(720px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .modal-card h3 {
    margin: 0;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .prefix-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .prefix {
    max-width: 20rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: var(--body-sm);
  }

  .prefix-row input {
    flex: 1 1 auto;
    min-width: 0;
  }

  .preview ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    max-height: 12rem;
    overflow-y: auto;
  }

  .preview li {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    flex-wrap: wrap;
    font-size: var(--body-sm);
  }

  .preview code {
    overflow-wrap: anywhere;
  }

  .references {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .references-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
