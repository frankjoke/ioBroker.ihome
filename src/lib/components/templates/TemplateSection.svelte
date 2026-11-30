<script lang="ts">
  import IconButton from "#lib/components/common/IconButton.svelte";
  import CodeTemplates from "#lib/components/templates/CodeTemplates.svelte";
  import TemplateBrowser from "#lib/components/templates/TemplateBrowser.svelte";
  import ImportTemplateModal from "#lib/components/templates/ImportTemplateModal.svelte";
  import IconPoolManager from "#lib/components/icons/IconPoolManager.svelte";
  import {
    templateGroup,
    type TemplateFile,
    type TemplateKind,
  } from "#lib/config/template-file.ts";
  import type { TemplateSource } from "#lib/config/template-entries.ts";
  import { installTemplateFile } from "#lib/template-import.ts";
  import { patchView } from "#lib/stores/page-view.ts";

  type Group = "code" | "templates" | "icons";
  type Focus = { kind: TemplateKind; id: string } | null;

  let {
    group,
    focus = null,
    onImported,
    onNavigate,
    headless = false,
    dirty = $bindable(false),
    search = $bindable(""),
    sortDir = $bindable<"asc" | "desc">("asc"),
  }: {
    group: Group;
    /** A template to open after an import or a deep link. */
    focus?: Focus;
    /** Imported a template that belongs to another section. */
    onImported?: (kind: TemplateKind, id: string) => void;
    /** Opens a main-UI route path; the host owns routing. */
    onNavigate?: (path: string) => void;
    /** The host renders the description/actions row itself. */
    headless?: boolean;
    dirty?: boolean;
    search?: string;
    sortDir?: "asc" | "desc";
  } = $props();
  let codeRef = $state<{
    startNew: (kind: "formula" | "function") => void;
  } | null>(null);
  let templateRef = $state<{
    startNew: (kind: "logic" | "api" | "both") => void;
  } | null>(null);
  let localFocus = $state<Focus>(null);
  let importOpen = $state(false);
  let importError = $state("");
  let sourceFilter = $state<TemplateSource>("all");

  $effect(() => {
    if (focus) localFocus = focus;
  });

  const description = $derived(
    group === "code"
      ? "Reusable formulas and functions for device-control and logic fields. Create one here or import a JSON template."
      : group === "templates"
        ? "Device, logic, both and API templates. Create one with the buttons or import a JSON file; export from an open template."
        : "Default icons for roles and templates. Changes apply where an item has no icon of its own.",
  );

  const codeFocus = $derived(
    localFocus &&
      (localFocus.kind === "formula" || localFocus.kind === "snippet")
      ? {
          kind:
            localFocus.kind === "formula"
              ? ("formula" as const)
              : ("function" as const),
          id: localFocus.id,
        }
      : null,
  );
  const templateFocus = $derived(
    localFocus && localFocus.kind !== "formula" && localFocus.kind !== "snippet"
      ? { kind: localFocus.kind, id: localFocus.id }
      : null,
  );

  function rememberEntry(entry: { kind: string; id: string } | null): void {
    patchView("/templates", {
      openId: entry?.id ?? null,
      kind: entry
        ? entry.kind === "function"
          ? "snippet"
          : entry.kind
        : undefined,
    });
  }

  function onImport(file: TemplateFile, name: string): string | null {
    const result = installTemplateFile(file, name);
    if ("problem" in result) return result.problem;
    if (templateGroup(file.kind) === group) {
      localFocus = { kind: file.kind, id: result.id };
    } else {
      onImported?.(file.kind, result.id);
    }
    importOpen = false;
    return null;
  }

  function clearFocus(): void {
    localFocus = null;
  }

  // The settings header row owns the actions when this section is headless.
  export function startFormula(): void {
    codeRef?.startNew("formula");
  }

  export function startFunction(): void {
    codeRef?.startNew("function");
  }

  export function startTemplate(kind: "logic" | "api" | "both"): void {
    templateRef?.startNew(kind);
  }

  export function openImport(): void {
    importError = "";
    importOpen = true;
  }
</script>

<div class="template-section">
  {#if !headless}
    <div class="section-head">
      <p class="hint text-muted section-description">{description}</p>

      {#if group === "code"}
        <div class="section-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            onclick={() => codeRef?.startNew("formula")}
          >
            + Formula
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => codeRef?.startNew("function")}
          >
            + Function
          </button>
          <IconButton
            icon="upload"
            label="Import template"
            title="Import"
            onclick={() => {
              importError = "";
              importOpen = true;
            }}
          />
        </div>
      {:else if group === "templates"}
        <div class="section-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            onclick={() => templateRef?.startNew("logic")}
          >
            + Logic
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => templateRef?.startNew("api")}
          >
            + API
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            onclick={() => templateRef?.startNew("both")}
          >
            + Both
          </button>
          <IconButton
            icon="upload"
            label="Import template"
            title="Import"
            onclick={() => {
              importError = "";
              importOpen = true;
            }}
          />
        </div>
      {/if}
    </div>
  {/if}

  {#if importError}
    <p class="text-danger hint">{importError}</p>
  {/if}

  {#if group === "icons"}
    <IconPoolManager mode="defaults" embedded bind:dirty />
  {:else}
    <div class="list-toolbar">
      <div class="list-filter">
        <span class="label-mono filter-label">Filters</span>
        <input
          type="search"
          placeholder={group === "code"
            ? "Search name, description or code…"
            : "Search name or part…"}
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
        {#if group === "templates"}
          <label class="source-filter">
            <span class="label-mono">Source</span>
            <select bind:value={sourceFilter}>
              <option value="all">All</option>
              <option value="builtin">Built-in</option>
              <option value="mine">Mine</option>
              <option value="plugins">Plugins</option>
            </select>
          </label>
        {/if}
      </div>
    </div>

    {#if group === "code"}
      <CodeTemplates
        embedded
        bind:this={codeRef}
        bind:dirty
        bind:search
        bind:sortDir
        focus={codeFocus}
        onFocusApplied={clearFocus}
        onselect={rememberEntry}
      />
    {:else}
      <TemplateBrowser
        bind:this={templateRef}
        bind:dirty
        bind:search
        bind:sortDir
        bind:sourceFilter
        showSourceFilter={false}
        focus={templateFocus}
        onFocusApplied={clearFocus}
        onselect={rememberEntry}
        {onNavigate}
      />
    {/if}
  {/if}

  {#if importOpen}
    <ImportTemplateModal {onImport} onClose={() => (importOpen = false)} />
  {/if}
</div>

<style>
  .template-section {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .section-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .section-description {
    flex: 1 1 16rem;
    min-width: 0;
    margin: 0;
    font-size: var(--body-sm);
  }

  .section-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
    margin-left: auto;
  }

  .list-filter {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .list-filter input {
    flex: 1 1 10rem;
    min-width: 0;
    padding: 0.35rem;
  }

  .source-filter {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }
</style>
