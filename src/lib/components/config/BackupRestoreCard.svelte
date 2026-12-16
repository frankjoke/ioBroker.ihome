<script lang="ts">
  import {
    BACKUP_PARTS,
    type BackupPart,
    type BackupPreview,
  } from "#adapter/backup-model.ts";
  import {
    applyBackup,
    exportBackup,
    parseBackupFile,
    previewBackup,
    restoreWithSafetyBackup,
    type ApplyReply,
  } from "#lib/backup.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    addImportedPages,
    pagesFromBackup,
    planPageImport,
    type ImportedPageSummary,
  } from "#lib/config/page-import.ts";
  import {
    commitLayoutNow,
    getPageRegistry,
    initPages,
    isLayoutWritable,
  } from "#lib/stores/pages.svelte.ts";
  import { downloadJson } from "#lib/utils/download.ts";

  const PART_LABELS: Record<BackupPart, string> = {
    ui: "UI (pages, devices, overrides, icons, settings)",
    logic: "Logic",
    functions: "Functions & snippets",
    variables: "Variables",
    options: "Options",
    states: "States & history list",
    templates: "Templates",
    plugins: "Plugins & data",
    server: "Server, phone & push",
  };

  const SENSITIVE_NOTICE =
    "A backup contains secrets: plugin tokens and settings, Web Push VAPID keys, push subscriptions and external-access password hashes. It is not encrypted — store and transfer it securely.";

  function allChecked(value: boolean): Record<BackupPart, boolean> {
    return Object.fromEntries(
      BACKUP_PARTS.map((part) => [part, value]),
    ) as Record<BackupPart, boolean>;
  }

  function textOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  let exporting = $state(false);
  let reading = $state(false);
  let applying = $state(false);
  let applyStage = $state<"" | "safety" | "apply">("");
  let exportMessage = $state("");
  let error = $state("");
  let backup = $state<unknown>(null);
  let preview = $state<BackupPreview | null>(null);
  let checked = $state<Record<BackupPart, boolean>>(allChecked(true));
  let result = $state<ApplyReply | null>(null);
  let pageBusy = $state(false);
  let pagePlan = $state<ImportedPageSummary[] | null>(null);
  let pageMessage = $state("");
  let previewSeq = 0;

  const selectedParts = $derived(BACKUP_PARTS.filter((part) => checked[part]));
  const busy = $derived(exporting || reading || applying || pageBusy);
  const failed = $derived(result && result.ok === false ? result : null);

  async function doExport(): Promise<void> {
    if (exporting) return;
    exporting = true;
    error = "";
    exportMessage = "";
    try {
      const exported = await exportBackup();
      downloadJson(exported.fileName, JSON.stringify(exported.backup));
      exportMessage = `Backup downloaded: ${exported.fileName}`;
    } catch (failure) {
      error = textOf(failure);
    } finally {
      exporting = false;
    }
  }

  async function readFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error = "";
    exportMessage = "";
    result = null;
    pagePlan = null;
    pageMessage = "";
    preview = null;
    backup = null;
    reading = true;
    try {
      const text = await file.text();
      const parsed = parseBackupFile(text);
      if ("error" in parsed) {
        error = parsed.error;
        return;
      }
      backup = parsed.backup;
      checked = allChecked(true);
      preview = await previewBackup(backup);
    } catch (failure) {
      error = textOf(failure);
      preview = null;
      backup = null;
    } finally {
      reading = false;
    }
  }

  async function refreshPreview(): Promise<void> {
    if (!backup) return;
    const parts = selectedParts;
    if (parts.length === 0) return;
    const seq = ++previewSeq;
    try {
      const next = await previewBackup(backup, parts);
      if (seq === previewSeq) preview = next;
    } catch (failure) {
      if (seq === previewSeq) error = textOf(failure);
    }
  }

  function togglePart(part: BackupPart, value: boolean): void {
    checked = { ...checked, [part]: value };
    void refreshPreview();
  }

  function selectAll(value: boolean): void {
    checked = allChecked(value);
    if (value) void refreshPreview();
  }

  async function preparePageImport(): Promise<void> {
    if (!backup || pageBusy) return;
    pageBusy = true;
    error = "";
    pageMessage = "";
    pagePlan = null;
    try {
      await initPages();
      if (!isLayoutWritable()) {
        throw new Error(
          "Pages are not loaded yet — open the display once, then try again.",
        );
      }
      const extracted = pagesFromBackup(
        backup,
        ioBroker.namespace || "ihome.0",
      );
      if ("error" in extracted) throw new Error(extracted.error);
      if (extracted.pages.length === 0) {
        throw new Error("This backup contains no pages to import.");
      }
      pagePlan = planPageImport(getPageRegistry(), extracted.pages).added;
      if (pagePlan.length === 0) {
        throw new Error("This backup contains no pages to import.");
      }
    } catch (failure) {
      error = textOf(failure);
      pagePlan = null;
    } finally {
      pageBusy = false;
    }
  }

  async function applyPageImport(): Promise<void> {
    if (!backup || !pagePlan || pageBusy) return;
    pageBusy = true;
    error = "";
    pageMessage = "";
    try {
      await initPages();
      if (!isLayoutWritable()) {
        throw new Error(
          "Pages are not loaded yet — open the display once, then try again.",
        );
      }
      const extracted = pagesFromBackup(
        backup,
        ioBroker.namespace || "ihome.0",
      );
      if ("error" in extracted) throw new Error(extracted.error);
      const merged = addImportedPages(getPageRegistry(), extracted.pages);
      if (merged.added.length === 0) {
        throw new Error("This backup contains no pages to import.");
      }
      if (!(await commitLayoutNow(merged.registry))) {
        throw new Error("Could not save the page list — ioBroker unreachable.");
      }
      pagePlan = null;
      pageMessage = `Added pages: ${merged.added.map((page) => page.title).join(", ")}.`;
    } catch (failure) {
      error = textOf(failure);
    } finally {
      pageBusy = false;
    }
  }

  async function doApply(): Promise<void> {
    if (!backup || selectedParts.length === 0 || applying) return;
    applying = true;
    error = "";
    result = null;
    applyStage = "safety";
    try {
      const reply = await restoreWithSafetyBackup(backup, selectedParts, {
        export: async () => {
          applyStage = "safety";
          return await exportBackup();
        },
        download: (fileName, text) => {
          downloadJson(fileName, text);
          applyStage = "apply";
        },
        apply: (value, parts) => {
          applyStage = "apply";
          return applyBackup(value, parts);
        },
      });
      result = reply;
      if (reply.ok) {
        preview = null;
        backup = null;
      }
    } catch (failure) {
      error = textOf(failure);
    } finally {
      applying = false;
      applyStage = "";
    }
  }
</script>

<div class="backup-card">
  <p class="hint text-muted">{SENSITIVE_NOTICE}</p>

  <div class="backup-toolbar">
    <div class="backup-export">
      <span class="label-mono">Export</span>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={busy}
        onclick={() => void doExport()}
      >
        {exporting ? "Exporting…" : "Export backup"}
      </button>
    </div>
    <label class="field backup-file">
      <span class="label-mono">Restore backup</span>
      <input
        type="file"
        accept=".json,application/json"
        disabled={busy}
        onchange={(event) => void readFile(event)}
      />
    </label>
  </div>

  {#if exportMessage}
    <p class="hint text-muted">{exportMessage}</p>
  {/if}
  {#if reading}
    <p class="hint text-muted">Reading backup…</p>
  {/if}
  {#if error}
    <p class="hint text-danger">{error}</p>
  {/if}

  {#if preview}
    <div class="backup-preview">
      <p class="hint text-muted">
        Created {new Date(preview.createdAt).toLocaleString()} · {preview.sourceNamespace}
        → {preview.targetNamespace}
      </p>

      {#if preview.remap.changed}
        <div class="section-panel backup-panel">
          <p class="hint">
            Namespace remap: {preview.remap.references} reference(s),
            {preview.remap.objects} object(s), {preview.remap.files} file path(s)
            will be rewritten from {preview.remap.sourceNamespace} to
            {preview.remap.targetNamespace}.
          </p>
          {#if preview.remap.examples.length > 0}
            <ul class="backup-examples">
              {#each preview.remap.examples as example, index (index)}
                <li>
                  <span class="mono">{example.before}</span> →
                  <span class="mono">{example.after}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {:else}
        <p class="hint text-muted">
          Same namespace — ids and paths stay unchanged.
        </p>
      {/if}

      {#if preview.warnings.length > 0}
        <div class="section-panel backup-panel">
          <p class="hint">Warnings ({preview.warnings.length})</p>
          <ul class="backup-warnings">
            {#each preview.warnings as warning, index (index)}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}

      <div class="backup-parts-head">
        <span class="label-mono">Parts to restore</span>
        <span class="backup-select">
          <button
            type="button"
            class="btn btn-outline btn-sm"
            disabled={busy}
            onclick={() => selectAll(true)}>All</button
          >
          <button
            type="button"
            class="btn btn-outline btn-sm"
            disabled={busy}
            onclick={() => selectAll(false)}>None</button
          >
        </span>
      </div>

      <div class="backup-parts">
        {#each preview.parts as part (part.part)}
          <label class="check backup-part">
            <input
              type="checkbox"
              checked={checked[part.part]}
              disabled={busy}
              onchange={(event) =>
                togglePart(part.part, event.currentTarget.checked)}
            />
            <span class="backup-part-text">
              {part.part} — {PART_LABELS[part.part]}
              <span class="backup-part-meta">
                {part.documents} docs · {part.objects} objects · {part.states} states ·
                {part.files} files · {formatBytes(part.bytes)}
                {#if part.fileChanges.add || part.fileChanges.replace || part.fileChanges.delete}
                  · +{part.fileChanges.add} ~{part.fileChanges.replace} -{part.fileChanges.delete}
                {/if}
              </span>
            </span>
          </label>
        {/each}
      </div>

      {#if applying}
        <p class="hint text-muted">
          {applyStage === "safety"
            ? "Downloading safety backup…"
            : "Restoring selected parts…"}
        </p>
      {/if}

      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={busy || selectedParts.length === 0}
          onclick={() => void doApply()}
        >
          {applying ? "Restoring…" : "Apply selected"}
        </button>
      </div>

      <div class="section-panel backup-panel">
        <span class="label-mono">Add pages without overwriting</span>
        <p class="hint text-muted">
          Adds every page from this backup as a new page with a fresh id and an
          i# suffix. Existing pages, sections and tiles stay untouched. Icons,
          overrides, devices and settings are not imported.
        </p>
        {#if pagePlan}
          <ul class="backup-examples">
            {#each pagePlan as entry (entry.id)}
              <li>
                {entry.sourceTitle} → {entry.title} ({entry.sections} section{entry.sections === 1 ? "" : "s"}, {entry.tiles} tile{entry.tiles === 1 ? "" : "s"}, id
                <span class="mono">{entry.id}</span>)
              </li>
            {/each}
          </ul>
          <div class="backup-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={busy}
              onclick={() => void applyPageImport()}
            >
              {pageBusy
                ? "Adding…"
                : `Add ${pagePlan.length} page${pagePlan.length === 1 ? "" : "s"}`}
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              disabled={busy}
              onclick={() => (pagePlan = null)}
            >
              Cancel
            </button>
          </div>
        {:else}
          <button
            type="button"
            class="btn btn-outline btn-sm"
            disabled={busy}
            onclick={() => void preparePageImport()}
          >
            Add pages from backup…
          </button>
        {/if}
        {#if pageMessage}
          <p class="hint text-muted">{pageMessage}</p>
        {/if}
      </div>
    </div>
  {/if}

  {#if result}
    <div class="section-panel backup-panel backup-result">
      {#if result.ok}
        <p class="hint">
          Restored parts: {result.applied.join(", ") || "none"}.
        </p>
        {#if result.restartRequired}
          <p class="hint text-muted">
            Adapter restart required — it restarts in a moment.
          </p>
        {/if}
        {#if result.warnings.length > 0}
          <ul class="backup-warnings">
            {#each result.warnings as warning, index (index)}
              <li>{warning}</li>
            {/each}
          </ul>
        {/if}
        <p class="hint text-muted">
          Reload the app to see restored pages and templates.
        </p>
        <button
          type="button"
          class="btn btn-outline btn-sm"
          onclick={() => location.reload()}>Reload</button
        >
      {:else if failed}
        <p class="hint text-danger">{failed.error}</p>
        {#if failed.applied.length > 0}
          <p class="hint text-muted">
            Applied before the failure: {failed.applied.join(", ")}.
          </p>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .hint {
    font-size: var(--body-sm);
    margin: 0;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: 100%;
  }

  .backup-card {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    align-items: flex-start;
    width: 100%;
  }

  .backup-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1rem;
    align-items: flex-end;
    justify-content: space-between;
    width: 100%;
  }

  .backup-export {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .backup-file {
    width: auto;
    min-width: 0;
    max-width: 100%;
    margin-left: auto;
  }

  .backup-file input[type="file"] {
    width: min(22rem, 100%);
    padding: 0.25rem 0.5rem;
    font-size: var(--body-sm);
    color: var(--text-muted);
    cursor: pointer;
  }

  .backup-file input[type="file"]::file-selector-button {
    margin-right: 0.5rem;
    padding: 0.3rem 0.9rem;
    font-family: var(--font-family);
    font-size: var(--body-sm);
    font-weight: 500;
    color: var(--text-color);
    background-color: var(--surface-container-lowest);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-pill);
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast);
  }

  .backup-file input[type="file"]::file-selector-button:hover {
    background-color: var(--surface-container);
    border-color: var(--outline-variant);
  }

  .backup-file input[type="file"]:disabled::file-selector-button {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .backup-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: flex-end;
    width: 100%;
  }

  .backup-preview {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 100%;
  }

  .backup-panel {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: 100%;
  }

  .backup-parts-head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    width: 100%;
  }

  .backup-select {
    display: inline-flex;
    gap: 0.25rem;
  }

  .backup-parts {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: 100%;
  }

  .backup-part {
    width: 100%;
  }

  .backup-part-text {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    flex: 1 1 auto;
    min-width: 0;
  }

  .backup-part-meta {
    font-size: var(--body-sm);
    font-weight: 400;
    letter-spacing: normal;
    text-transform: none;
    color: var(--text-muted);
  }

  .backup-warnings,
  .backup-examples {
    margin: 0;
    padding-left: 1.25rem;
    font-size: var(--body-sm);
  }

  .backup-warnings {
    max-height: 10rem;
    overflow: auto;
  }

  .backup-examples {
    word-break: break-all;
  }

  .backup-result {
    align-items: flex-start;
  }

  .backup-result .btn {
    align-self: flex-end;
  }
</style>
