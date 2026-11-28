<script lang="ts">
  import { newId } from "#lib/utils/ids.ts";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { nextAfterRemoval } from "#lib/utils/list-selection.ts";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import { BUILTIN_FUNCTIONS } from "#lib/config/function-presets.ts";
  import { BUILTIN_FORMULAS } from "#lib/config/formulas.ts";
  import {
    codeEntries,
    filterCodeEntries,
    type CodeEntry,
  } from "#lib/config/code-entries.ts";
  import {
    deleteFormula,
    formulaSaveFailed,
    getFormulas,
    isFormulasWritable,
    upsertFormula,
  } from "#lib/stores/formulas.svelte.ts";
  import { saveFormulas } from "#lib/formulas.svelte.js";
  import {
    deleteFunction,
    functionSaveFailed,
    getFunctions,
    isFunctionsWritable,
    upsertFunction,
  } from "#lib/stores/functions.svelte.ts";
  import { saveFunctions } from "#lib/functions.svelte.js";
  import {
    ensurePluginContributions,
    getPluginContribution,
    getPluginContributions,
  } from "#lib/stores/plugin-contributions.svelte.ts";
  import { getPluginsVersion } from "#lib/stores/plugins.svelte.ts";
  import FormulaEditor from "./FormulaEditor.svelte";
  import FunctionEditor from "./FunctionEditor.svelte";
  import { exportTemplate } from "#lib/template-export.ts";
  import type { FormulaTemplate, FunctionTemplate } from "#lib/types/device.ts";

  let {
    formulaOnly = false,
    embedded = false,
    dirty = $bindable(false),
    search = $bindable(""),
    sortDir = $bindable<"asc" | "desc">("asc"),
    focus = null,
    onFocusApplied,
    onselect,
  }: {
    formulaOnly?: boolean;
    embedded?: boolean;
    dirty?: boolean;
    search?: string;
    sortDir?: "asc" | "desc";
    focus?: { kind: "formula" | "function"; id: string } | null;
    onFocusApplied?: () => void;
    /** Reports the unfolded row (or null) so the page can remember it. */
    onselect?: (entry: { kind: string; id: string } | null) => void;
  } = $props();
  let lastFocus = "";

  let selected = $state<CodeEntry | null>(null);
  let draftKind = $state<"formula" | "function">("formula");
  let draft = $state<FormulaTemplate | FunctionTemplate | null>(null);
  let editorDirty = $state(false);
  let editorProblem = $state<string | null>(null);
  let editorRef = $state<{ save: () => void } | null>(null);
  let pendingAction: (() => void) | null = null;
  let askClose = $state(false);
  let pendingDelete = $state<CodeEntry | null>(null);
  let error = $state("");

  const formulas = $derived(getFormulas());
  const functions = $derived(getFunctions());
  const saveFailed = $derived(functionSaveFailed() || formulaSaveFailed());
  const writable = $derived(
    draftKind === "formula" ? isFormulasWritable() : isFunctionsWritable(),
  );

  $effect(() => {
    getPluginsVersion();
    void ensurePluginContributions();
  });

  const pluginSet = $derived(getPluginContributions());
  const entries = $derived(
    codeEntries(
      formulas,
      formulaOnly ? [] : functions,
      formulaOnly ? [] : BUILTIN_FUNCTIONS,
      pluginSet.formulas,
      formulaOnly ? [] : pluginSet.functions,
      BUILTIN_FORMULAS,
    ),
  );
  const shown = $derived(filterCodeEntries(entries, search, sortDir));
  function entryKey(entry: CodeEntry): string {
    return entry.key ?? `${entry.kind}:${entry.id}`;
  }

  const rows = $derived.by(() => {
    const current = selected;
    if (!current) return shown;
    const exists = shown.some((entry) => entryKey(entry) === entryKey(current));
    // Use the current entry (a save may have renamed it); the snapshot is only
    // needed to keep a draft or filtered-out row visible.
    return exists ? shown : [current, ...shown];
  });

  function isOpen(entry: CodeEntry) {
    return !!selected && entryKey(selected) === entryKey(entry);
  }

  function typeIcon(entry: CodeEntry): string {
    return entry.kind === "formula" ? "functions" : "code";
  }

  function definitionFor(entry: CodeEntry): any {
    if (entry.plugin) {
      return getPluginContribution(entry.key ?? entry.id)?.value;
    }
    return entry.kind === "formula"
      ? (formulas.find((template) => template.id === entry.id) ??
          BUILTIN_FORMULAS.find((template) => template.id === entry.id))
      : (functions.find((template) => template.id === entry.id) ??
          BUILTIN_FUNCTIONS.find((template) => template.id === entry.id));
  }

  function exportEntry(entry: CodeEntry) {
    const definition = definitionFor(entry);
    if (!definition) return;
    exportTemplate(
      entry.kind === "formula" ? "formula" : "snippet",
      $state.snapshot(definition),
    );
  }

  function onLineClick(event: MouseEvent, entry: CodeEntry) {
    const target = event.target as HTMLElement;
    if (target.closest("button, input, select, textarea, a, label")) return;
    open(entry);
  }

  $effect(() => {
    dirty = editorDirty;
  });

  function guard(action: () => void) {
    if (editorDirty) {
      pendingAction = action;
      askClose = true;
      return;
    }
    action();
  }

  function closeNow() {
    selected = null;
    draft = null;
    editorDirty = false;
    editorProblem = null;
    onselect?.(null);
  }

  function start(entry: CodeEntry) {
    if (entry.plugin) {
      selected = entry;
      draft = null;
      editorDirty = false;
      editorProblem = null;
      onselect?.({ kind: entry.kind, id: entry.key ?? entry.id });
      return;
    }
    if (entry.kind === "formula") {
      const builtin = BUILTIN_FORMULAS.find((item) => item.id === entry.id);
      const user = formulas.find((item) => item.id === entry.id);
      const template = user ?? builtin;
      if (!template) return;
      draftKind = "formula";
      draft = builtin
        ? { ...builtin, id: newId(), name: `${builtin.name} copy` }
        : { ...template };
    } else {
      const builtin = BUILTIN_FUNCTIONS.find((item) => item.id === entry.id);
      const user = functions.find((item) => item.id === entry.id);
      const template = user ?? builtin;
      if (!template) return;
      draftKind = "function";
      draft = builtin
        ? { ...builtin, id: newId(), name: `${builtin.name} copy` }
        : { ...template };
    }
    selected = entry;
    editorDirty = false;
    editorProblem = null;
    onselect?.({ kind: entry.kind, id: entry.key ?? entry.id });
  }

  function open(entry: CodeEntry) {
    if (selected && entryKey(selected) === entryKey(entry)) {
      guard(closeNow);
      return;
    }
    guard(() => start(entry));
  }

  $effect(() => {
    if (!focus) {
      lastFocus = "";
      return;
    }
    const key = `${focus.kind}:${focus.id}`;
    if (key === lastFocus) return;
    const entry = entries.find(
      (item) =>
        item.kind === focus.kind &&
        (item.key === focus.id || item.id === focus.id),
    );
    if (!entry) return;
    lastFocus = key;
    start(entry);
    onFocusApplied?.();
  });

  export function startNew(kind: "formula" | "function") {
    guard(() => beginNew(kind));
  }

  function beginNew(kind: "formula" | "function") {
    if (kind === "formula") {
      draftKind = "formula";
      const template = { id: newId(), name: "", expr: "" };
      draft = template;
      selected = {
        kind: "formula",
        id: template.id,
        name: "New formula",
        description: "",
        preview: "",
        builtin: false,
        search: "",
      };
    } else {
      draftKind = "function";
      const template: FunctionTemplate = {
        id: newId(),
        name: "",
        mode: "expression",
        code: "",
      };
      draft = template;
      selected = {
        kind: "function",
        id: template.id,
        name: "New snippet",
        description: "",
        preview: "",
        builtin: false,
        search: "",
      };
    }
    editorDirty = false;
    editorProblem = null;
    onselect?.(null);
  }

  function save(template: FormulaTemplate | FunctionTemplate) {
    error = "";
    if (draftKind === "formula") {
      if (!isFormulasWritable()) {
        error =
          "Formula templates could not be loaded — the change was not saved.";
        return;
      }
      upsertFormula(template as FormulaTemplate);
      saveFormulas();
    } else {
      if (!isFunctionsWritable()) {
        error =
          "Function templates could not be loaded — the change was not saved.";
        return;
      }
      upsertFunction(template as FunctionTemplate);
      saveFunctions();
    }
    closeNow();
  }

  function savePluginEntry(entry: CodeEntry): void {
    const raw = definitionFor(entry);
    if (!raw) return;
    if (entry.kind === "formula") {
      if (!isFormulasWritable()) {
        error =
          "Formula templates could not be loaded — the copy was not saved.";
        return;
      }
      const copy: FormulaTemplate = {
        ...structuredClone($state.snapshot(raw)),
        id: newId(),
        name: `${raw.name} copy`,
      };
      upsertFormula(copy);
      saveFormulas();
      draftKind = "formula";
      draft = copy;
      selected = {
        kind: "formula",
        id: copy.id,
        name: copy.name,
        description: copy.notes ?? "",
        preview: copy.expr,
        builtin: false,
        search: "",
      };
    } else {
      if (!isFunctionsWritable()) {
        error =
          "Function templates could not be loaded — the copy was not saved.";
        return;
      }
      const copy: FunctionTemplate = {
        ...structuredClone($state.snapshot(raw)),
        id: newId(),
        name: `${raw.name} copy`,
      };
      upsertFunction(copy);
      saveFunctions();
      draftKind = "function";
      draft = copy;
      selected = {
        kind: "function",
        id: copy.id,
        name: copy.name,
        description: copy.description ?? "",
        preview: copy.code,
        builtin: false,
        search: "",
      };
    }
    editorDirty = false;
    editorProblem = null;
    onselect?.({ kind: selected.kind, id: selected.id });
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const removed = pendingDelete;
    const neighbor = nextAfterRemoval(
      rows,
      `${removed.kind}:${removed.id}`,
      (entry) => `${entry.kind}:${entry.id}`,
    );
    error = "";
    if (removed.kind === "formula") {
      if (!isFormulasWritable()) {
        error =
          "Formula templates could not be loaded — the delete was not saved.";
        pendingDelete = null;
        return;
      }
      deleteFormula(removed.id);
      saveFormulas();
    } else {
      if (!isFunctionsWritable()) {
        error =
          "Function templates could not be loaded — the delete was not saved.";
        pendingDelete = null;
        return;
      }
      deleteFunction(removed.id);
      saveFunctions();
    }
    if (selected?.id === removed.id && selected?.kind === removed.kind) {
      if (neighbor) start(neighbor);
      else closeNow();
    }
    pendingDelete = null;
  }
</script>

<div class="code-templates">
  {#if !embedded}
    <div class="page-header">
      <div class="page-heading">
        <h1>{formulaOnly ? "Formula Templates" : "Code templates"}</h1>
        {#if !formulaOnly}
          <p class="text-muted hint">
            Formula and Function snippets used from formula, action and function
            fields.
          </p>
        {/if}
      </div>
      <div class="page-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => startNew("formula")}
        >
          <span class="material-symbols-outlined">add</span> Formula
        </button>
        {#if !formulaOnly}
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => startNew("function")}
          >
            <span class="material-symbols-outlined">add</span> Function
          </button>
        {/if}
      </div>
    </div>
  {/if}

  {#if error}
    <p class="text-danger hint">{error}</p>
  {/if}
  {#if saveFailed}
    <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
  {/if}

  {#if entries.length === 0 && !selected}
    <div class="card empty-state">
      <p class="text-muted">No templates yet — add one to get started.</p>
    </div>
  {:else}
    {#if !embedded && entries.length > 0}
      <div class="filter-bar">
        <input
          type="search"
          placeholder="Search name, description or code…"
          bind:value={search}
        />
        <button
          type="button"
          class="sort-dir"
          title="Toggle sort direction"
          aria-label="Toggle sort direction"
          onclick={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
        >
          <span class="material-symbols-outlined"
            >{sortDir === "asc" ? "arrow_upward" : "arrow_downward"}</span
          >
        </button>
      </div>
    {/if}

    {#if rows.length === 0}
      <div class="card empty-state">
        <p class="text-muted">No templates match the search.</p>
      </div>
    {:else}
      <div class="code-list">
        {#each rows as entry (entryKey(entry))}
          <div class="item" class:open={isOpen(entry)}>
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="item-line"
              onclick={(event) => onLineClick(event, entry)}
            >
              <span
                class="type"
                title={entry.kind === "formula" ? "Formula" : "Function"}
              >
                <Icon value={typeIcon(entry)} size={18} />
              </span>
              <button
                type="button"
                class="name"
                title={entry.kind === "formula" ? "Formula" : "Function"}
                onclick={() => open(entry)}
              >
                {entry.name}
              </button>
              {#if entry.description}
                <span class="preview description">{entry.description}</span>
              {:else}
                <code class="preview">{entry.preview}</code>
              {/if}
              <span class="item-actions">
                {#if isOpen(entry)}
                  <IconButton
                    icon="download"
                    label={`Export ${entry.name}`}
                    disabled={!definitionFor(entry)}
                    onclick={() => exportEntry(entry)}
                  />
                  {#if !entry.plugin}
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      disabled={!editorDirty || !!editorProblem || !writable}
                      onclick={() => editorRef?.save()}
                    >
                      <span class="material-symbols-outlined">check</span> Save
                    </button>
                  {/if}
                {/if}
                {#if entry.plugin}
                  <span class="badge">{entry.plugin.name}</span>
                  <IconButton
                    icon="content_copy"
                    label={`Save ${entry.name} to my templates`}
                    onclick={() => savePluginEntry(entry)}
                  />
                {:else if entry.builtin}
                  <span class="badge">built-in</span>
                {:else}
                  <IconButton
                    icon="delete"
                    danger
                    label={`Delete ${entry.name}`}
                    onclick={() => (pendingDelete = entry)}
                  />
                {/if}
              </span>
            </div>
            {#if isOpen(entry)}
              <div class="item-editor">
                {#if entry.plugin}
                  <p class="hint text-muted">
                    Provided by plugin <strong>{entry.plugin.name}</strong>.
                    Selecting it in a code field inserts its code; save a copy
                    here to edit it.
                  </p>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => savePluginEntry(entry)}
                  >
                    <span class="material-symbols-outlined">content_copy</span>
                    Save to my {entry.kind === "formula"
                      ? "formulas"
                      : "functions"}
                  </button>
                {:else if draftKind === "formula"}
                  <FormulaEditor
                    template={draft as FormulaTemplate}
                    bind:this={editorRef}
                    bind:dirty={editorDirty}
                    bind:problem={editorProblem}
                    onSave={save}
                  />
                {:else}
                  <FunctionEditor
                    template={draft as FunctionTemplate}
                    bind:this={editorRef}
                    bind:dirty={editorDirty}
                    bind:problem={editorProblem}
                    onSave={save}
                  />
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}

  {#if askClose}
    <ConfirmModal
      title="Discard unsaved changes?"
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      onConfirm={() => {
        askClose = false;
        editorDirty = false;
        const action = pendingAction;
        pendingAction = null;
        action?.();
      }}
      onCancel={() => {
        askClose = false;
        pendingAction = null;
      }}
    />
  {/if}

  {#if pendingDelete}
    <ConfirmModal
      title={deleteTitle("template", pendingDelete.name)}
      confirmLabel="Delete"
      onConfirm={confirmDelete}
      onCancel={() => (pendingDelete = null)}
    >
      <p>Controls keep their inserted code.</p>
    </ConfirmModal>
  {/if}
</div>

<style>
  .code-templates {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    max-width: 720px;
    margin: 0 auto;
    width: 100%;
  }

  .page-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-heading {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    flex: 1 1 14rem;
    min-width: 0;
  }

  .page-heading h1 {
    margin: 0;
  }

  .page-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .hint {
    margin: 0;
    font-size: var(--body-sm);
  }

  .filter-bar {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
  }

  .filter-bar input {
    min-width: 0;
    padding: 0.35rem;
  }

  .sort-dir {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
    color: var(--text-color);
    cursor: pointer;
  }

  .sort-dir:hover {
    background: var(--surface-container);
  }

  .sort-dir .material-symbols-outlined {
    font-size: 18px;
  }

  .code-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .name {
    border: 0;
    background: transparent;
    color: var(--text-color);
    font-weight: 500;
    cursor: pointer;
    padding: 0;
    text-align: left;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge {
    font-size: var(--body-sm);
    color: var(--text-muted);
    border: 1px solid var(--border-color);
    border-radius: 999px;
    padding: 0 0.4rem;
    white-space: nowrap;
  }

  .preview {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-code);
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .preview.description {
    font-family: var(--font-family);
  }

  .type {
    display: inline-flex;
  }

  .item-actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
  }

  .empty-state {
    padding: 2rem;
    text-align: center;
  }
</style>
