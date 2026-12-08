<script lang="ts">
  import IconButton from "#lib/components/common/IconButton.svelte";
  import SettingsHead from "#lib/components/settings/SettingsHead.svelte";
  import NameModal from "#lib/components/common/NameModal.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import FunctionEditor from "#lib/components/templates/FunctionEditor.svelte";
  import ImportTemplateModal from "#lib/components/templates/ImportTemplateModal.svelte";
  import { exportTemplate } from "#lib/template-export.ts";
  import { functionTemplateProblem } from "#lib/config/functions.ts";
  import {
    prepareTemplateImport,
    type TemplateFile,
  } from "#lib/config/template-file.ts";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { newId } from "#lib/utils/ids.ts";
  import { FUNCTIONS_GUIDE } from "#lib/config/page-guides.ts";
  import {
    deleteFunction,
    functionSaveFailed,
    functionsLoadKind,
    getFunctions,
    isFunctionsWritable,
    upsertFunction,
  } from "#lib/stores/functions.svelte.ts";
  import { saveFunctions } from "#lib/functions.svelte.js";
  import type { FormulaTemplate, FunctionTemplate } from "#lib/types/device.ts";

  let selectedId = $state<string | null>(null);
  let editorRef = $state<{ save: () => void } | null>(null);
  let editorDirty = $state(false);
  let editorProblem = $state<string | null>(null);
  let query = $state("");
  let sortDir = $state<"asc" | "desc">("asc");
  let pendingCreate = $state(false);
  let pendingDelete = $state<FunctionTemplate | null>(null);
  let importOpen = $state(false);
  let inlineForm = $state<HTMLElement>();
  let skipAutoScroll = false;

  const all = $derived(getFunctions());
  const writable = $derived(isFunctionsWritable());
  const saveFailed = $derived(functionSaveFailed());
  const rows = $derived.by(() => {
    const text = query.trim().toLowerCase();
    return all
      .filter(
        (fn) =>
          !text ||
          `${fn.name} ${fn.description ?? ""} ${fn.code}`
            .toLowerCase()
            .includes(text),
      )
      .sort((a, b) => {
        const order = a.name.localeCompare(b.name);
        return sortDir === "asc" ? order : -order;
      });
  });
  const selected = $derived(all.find((fn) => fn.id === selectedId) ?? null);

  $effect(() => {
    if (selectedId && !all.some((fn) => fn.id === selectedId)) {
      selectedId = null;
    }
  });

  $effect(() => {
    if (!selectedId || !inlineForm) return;
    if (skipAutoScroll) {
      skipAutoScroll = false;
      return;
    }
    const reduce = globalThis.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    inlineForm.scrollIntoView({
      block: "nearest",
      behavior: reduce ? "auto" : "smooth",
    });
  });

  function select(fn: FunctionTemplate): void {
    selectedId = fn.id;
  }

  function toggle(fn: FunctionTemplate): void {
    if (selectedId === fn.id) close();
    else select(fn);
  }

  function close(): void {
    selectedId = null;
  }

  function onLineClick(event: MouseEvent, fn: FunctionTemplate): void {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    if (selectedId === fn.id) close();
    else select(fn);
  }

  function nameProblem(name: string): string | null {
    const trimmed = name.trim();
    if (!trimmed) return "A name is required.";
    if (
      all.some((fn) => fn.name.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      return "Another function uses this name.";
    }
    return null;
  }

  /** A migrated/imported formula becomes an expression snippet. */
  function formulaCandidate(
    formula: FormulaTemplate,
    chosenName: string,
  ): FunctionTemplate {
    const meta = [
      formula.precision !== undefined
        ? `Precision ${formula.precision}.`
        : undefined,
      formula.unit ? `Unit ${formula.unit}.` : undefined,
    ]
      .filter(Boolean)
      .join(" ");
    const description = [formula.notes, meta, "Formula fields only."]
      .filter(Boolean)
      .join(" ");
    let id = `formula-${formula.id}`;
    if (all.some((fn) => fn.id === id)) id = newId();
    return {
      id,
      name: chosenName.trim() || formula.name,
      description,
      mode: "expression",
      code: formula.expr,
    };
  }

  function saveImported(candidate: FunctionTemplate): string | null {
    const problem = functionTemplateProblem(candidate);
    if (problem) return problem;
    if (nameProblem(candidate.name)) {
      return "Another function uses this name.";
    }
    upsertFunction(candidate);
    saveFunctions();
    query = "";
    selectedId = candidate.id;
    return null;
  }

  /** Import a snippet/function or a legacy formula file (never overwrite an id). */
  function importEntry(file: TemplateFile, name: string): string | null {
    if (!writable) {
      return "Function templates could not be loaded — the import was not saved.";
    }
    if (file.kind === "formula") {
      return saveImported(
        formulaCandidate(file.definition as FormulaTemplate, name),
      );
    }
    if (file.kind !== "snippet") {
      return "This is not a function, snippet or formula file.";
    }
    const prepared = prepareTemplateImport(
      "snippet",
      file.definition,
      all.map((fn) => fn.id),
      name,
    );
    const candidate = prepared.definition as unknown as FunctionTemplate;
    candidate.name = candidate.name.trim() || name.trim();
    return saveImported(candidate);
  }

  function startNew(name: string): void {
    pendingCreate = false;
    const fn: FunctionTemplate = {
      id: newId(),
      name: name.trim(),
      mode: "expression",
      code: "",
      callable: true,
      params: [],
    };
    upsertFunction(fn);
    saveFunctions();
    skipAutoScroll = false;
    selectedId = fn.id;
  }

  function save(next: FunctionTemplate): void {
    const saved = {
      ...next,
      id: next.id,
      name: next.name.trim() || "Untitled",
    };
    upsertFunction(saved);
    saveFunctions();
    selectedId = saved.id;
  }

  function uniqueCopyName(source: string): string {
    const base = source.trim() || "Function";
    let name = `${base} copy`;
    for (let n = 2; all.some((fn) => fn.name === name); n += 1) {
      name = `${base} copy ${n}`;
    }
    return name;
  }

  function duplicate(fn: FunctionTemplate): void {
    const copy: FunctionTemplate = {
      ...fn,
      id: newId(),
      name: uniqueCopyName(fn.name),
      params: fn.params ? [...fn.params] : undefined,
    };
    upsertFunction(copy);
    saveFunctions();
    skipAutoScroll = true;
    selectedId = copy.id;
  }

  /** Ctrl/Cmd+S mirrors the Save button; leave the browser's dialog alone
   *  when no editor is open. */
  function saveShortcut(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
      return;
    }
    if (event.key.toLowerCase() !== "s") return;
    if (!selectedId || document.querySelector('[role="dialog"]')) return;
    event.preventDefault();
    if (editorDirty && !editorProblem && writable) editorRef?.save();
  }

  function remove(): void {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    pendingDelete = null;
    deleteFunction(id);
    saveFunctions();
    if (selectedId === id) selectedId = null;
  }

  function signature(fn: FunctionTemplate): string {
    if (fn.callable !== true) return "snippet";
    const optional = new Set(fn.optional ?? []);
    const args = (fn.params ?? []).map(
      (param) => `${param || "…"}${optional.has(param) ? "?" : ""}`,
    );
    return `fn("${fn.name}"${args.length ? `, ${args.join(", ")}` : ""})`;
  }
</script>

<svelte:window onkeydown={saveShortcut} />

<div class="functions-panel">
  <SettingsHead
    icon="function"
    title="Functions"
    help={FUNCTIONS_GUIDE}
    alwaysOpen={false}
  >
    {#snippet actions()}
      <IconButton
        icon="upload"
        label="Import function or snippet"
        title="Import"
        onclick={() => (importOpen = true)}
      />
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={selectedId !== null}
        onclick={() => (pendingCreate = true)}
      >
        <span class="material-symbols-outlined">add</span> Function
      </button>
    {/snippet}
  </SettingsHead>

  {#if functionsLoadKind() === "unreadable"}
    <p class="text-danger hint">
      The stored function document is unreadable — nothing can be saved until it
      is repaired.
    </p>
  {:else if functionsLoadKind() === "pending"}
    <p class="text-muted hint">Loading the function document…</p>
  {/if}

  {#if rows.length > 0}
    <div class="filter-block">
      <span class="label-mono">Filters</span>
      <div class="filter-bar">
        <input
          type="search"
          placeholder="Search name, description or code…"
          bind:value={query}
        />
        <button
          type="button"
          class="btn btn-outline btn-sm"
          title="Sort by name"
          aria-label={`Sort by name ${sortDir === "asc" ? "descending" : "ascending"}`}
          onclick={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
        >
          <span class="material-symbols-outlined" aria-hidden="true"
            >{sortDir === "asc" ? "arrow_upward" : "arrow_downward"}</span
          >
        </button>
      </div>
    </div>
  {/if}

  {#if rows.length === 0}
    <div class="card empty-state">
      <p class="text-muted">
        {all.length === 0
          ? "No functions yet — add one to get started."
          : "No functions match the search."}
      </p>
    </div>
  {/if}

  <div class="function-list">
    {#each rows as fn (fn.id)}
      {@const open = selectedId === fn.id}
      <div class="item" class:open>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(event) => onLineClick(event, fn)}>
          <span
            class="kind text-muted"
            role="img"
            aria-label={fn.callable === true ? "Function" : "Snippet"}
            title={fn.callable === true ? "Function" : "Snippet"}
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >{fn.callable === true ? "function" : "code"}</span
            >
          </span>
          <button type="button" class="name" onclick={() => toggle(fn)}>
            {fn.name}
          </button>
          <span class="mode hint text-muted" title="Mode"
            >{fn.mode === "statements" ? "Statements" : "Expression"}</span
          >
          <span
            class="badge"
            class:badge-secondary={fn.callable === true}
            class:off={fn.callable !== true}
            title={fn.callable === true
              ? "Callable as fn(name, …args)"
              : "Snippet, inserted into a code field"}
          >
            {fn.callable === true ? "callable" : "snippet"}
          </span>
          {#if fn.callable === true}
            <span class="mono hint text-muted" title="Call signature"
              >{signature(fn)}</span
            >
          {/if}
          {#if fn.description}
            <span class="preview description">{fn.description}</span>
          {/if}
          <span class="item-actions">
            {#if open}
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={!editorDirty || !!editorProblem || !writable}
                title="Save (Ctrl+S)"
                onclick={() => editorRef?.save()}
              >
                <span class="material-symbols-outlined">check</span> Save
              </button>
            {/if}
            <IconButton
              icon="download"
              label={`Export ${fn.name}`}
              title="Export"
              onclick={() => exportTemplate("snippet", $state.snapshot(fn))}
            />
            <IconButton
              icon="content_copy"
              label={`Duplicate ${fn.name}`}
              title="Duplicate"
              onclick={() => duplicate(fn)}
            />
            <IconButton
              icon="delete"
              danger
              label={`Delete ${fn.name}`}
              onclick={() => (pendingDelete = fn)}
            />
          </span>
        </div>
        {#if open && selected}
          <div class="item-editor" bind:this={inlineForm}>
            <FunctionEditor
              template={selected}
              bind:this={editorRef}
              bind:dirty={editorDirty}
              bind:problem={editorProblem}
              onSave={save}
            />
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if saveFailed}
    <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
  {/if}
</div>

{#if pendingCreate}
  <NameModal
    title="New function"
    confirmLabel="Create"
    validate={(name) => nameProblem(name)}
    onSubmit={(name) => startNew(name)}
    onCancel={() => (pendingCreate = false)}
  />
{/if}

{#if pendingDelete}
  <ConfirmModal
    title={deleteTitle("function", pendingDelete.name)}
    confirmLabel="Delete"
    onConfirm={remove}
    onCancel={() => (pendingDelete = null)}
  />
{/if}

{#if importOpen}
  <ImportTemplateModal
    onImport={importEntry}
    onClose={() => (importOpen = false)}
  />
{/if}

<style>
  .functions-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    min-height: 0;
  }

  .functions-panel > :global(.page-head),
  .functions-panel > .filter-block {
    flex: 0 0 auto;
  }

  .filter-bar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem;
  }

  .filter-bar > input[type="search"] {
    min-width: 0;
    padding: 0.35rem;
  }

  .function-list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 3px;
    min-height: 0;
    overflow-y: auto;
  }

  .kind {
    display: inline-flex;
    flex: 0 0 auto;
  }

  .preview {
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .description {
    color: var(--text-muted);
  }

  .hint {
    margin: 0;
    font-size: var(--body-sm);
  }

  .mode {
    flex: 0 0 auto;
  }

  .badge.off {
    color: var(--text-muted);
    opacity: 0.6;
  }
</style>
