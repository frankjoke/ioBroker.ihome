<script lang="ts">
  import { newId } from "#lib/utils/ids.ts";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { nextAfterRemoval } from "#lib/utils/list-selection.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import { PRESETS } from "#lib/config/presets.ts";
  import { BUILTIN_BUNDLES } from "#lib/config/builtin-bundles.ts";
  import { BUILTIN_DEVICE_TEMPLATES } from "#lib/config/device-templates.ts";
  import {
    bundleParts,
    filterTemplateEntries,
    helpLine,
    templateEntries,
    type TemplateEntry,
    type TemplateSource,
  } from "#lib/config/template-entries.ts";
  import {
    ensurePluginContributions,
    getPluginContribution,
    getPluginContributions,
    pluginContributionsProblem,
  } from "#lib/stores/plugin-contributions.svelte.ts";
  import { getPluginsVersion } from "#lib/stores/plugins.svelte.ts";
  import {
    commitTemplates,
    getTemplateRegistry,
    isTemplatesWritable,
  } from "#lib/stores/templates.svelte.js";
  import {
    commitLogics,
    getLogicDocument,
    isLogicsWritable,
    logicBlocked,
  } from "#lib/stores/logics.svelte.ts";
  import {
    deleteTemplateBundle,
    getTemplateBundles,
    isTemplateBundlesWritable,
    templateBundleSaveFailed,
    upsertTemplateBundle,
  } from "#lib/stores/template-bundles.svelte.ts";
  import { saveTemplateBundles } from "#lib/template-bundles.svelte.js";
  import { BUILTIN_TEMPLATES } from "#logic/templates.ts";
  import VisualTemplates from "./VisualTemplates.svelte";
  import LogicTemplates from "./LogicTemplates.svelte";
  import LogicDeviceTemplates from "./LogicDeviceTemplates.svelte";
  import BundleEditor from "./BundleEditor.svelte";
  import BundleApplyModal from "./BundleApplyModal.svelte";
  import LogicApplyModal from "./LogicApplyModal.svelte";
  import HelpSection from "./HelpSection.svelte";
  import { exportTemplate } from "#lib/template-export.ts";
  import type { Template } from "#lib/types/display.ts";
  import type { TemplateBundle } from "#lib/types/templates.ts";
  import type { LogicTemplate } from "#logic/types.ts";

  let {
    dirty = $bindable(false),
    search = $bindable(""),
    sortDir = $bindable<"asc" | "desc">("asc"),
    sourceFilter = $bindable<TemplateSource>("all"),
    /** Off when the host renders the Source filter next to its own toolbar. */
    showSourceFilter = true,
    focus = null,
    onFocusApplied,
    onselect,
    onNavigate,
  }: {
    dirty?: boolean;
    search?: string;
    sortDir?: "asc" | "desc";
    sourceFilter?: TemplateSource;
    showSourceFilter?: boolean;
    focus?: {
      kind: "device" | "logic" | "api" | "bundle";
      id: string;
    } | null;
    onFocusApplied?: () => void;
    /** Reports the unfolded row (or null) so the page can remember it. */
    onselect?: (entry: { kind: string; id: string } | null) => void;
    /** Opens a main-UI route path; the page/host owns routing. */
    onNavigate?: (path: string) => void;
  } = $props();
  let lastFocus = "";
  const local = $derived(isLocalUi());

  $effect(() => {
    // The plugin list version changes when a plugin is installed or enabled.
    getPluginsVersion();
    void ensurePluginContributions();
  });

  $effect(() => {
    // The plugin editor links here with ?plugin=<id> after the hash; the
    // Settings tool carries the same param in its own search string.
    const hash = location.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const plugin =
      new URLSearchParams(query).get("plugin") ??
      new URLSearchParams(location.search).get("plugin");
    if (plugin) {
      pluginFilter = plugin;
      sourceFilter = "plugins";
    }
  });

  let selected = $state<TemplateEntry | null>(null);
  let pluginFilter = $state("");
  let editorDirty = $state(false);
  let editorRef = $state<{
    save: () => void;
    startApply?: () => void;
  } | null>(null);
  let pendingAction: (() => void) | null = null;
  let askSwitch = $state(false);
  let error = $state("");
  let bundleDraft = $state<TemplateBundle | null>(null);
  let logicApplyTemplate = $state<LogicTemplate | null>(null);
  let bundleApplyTemplate = $state<TemplateBundle | null>(null);
  let pendingDelete = $state<TemplateEntry | null>(null);

  const registry = $derived(getTemplateRegistry());
  const doc = $derived(getLogicDocument());
  const bundles = $derived(getTemplateBundles());
  const pluginSet = $derived(getPluginContributions());
  const entries = $derived(
    withoutSecured(
      [
        ...templateEntries({
          presets: Object.values(PRESETS),
          visual: registry.templates ?? [],
          logicBuiltins: BUILTIN_TEMPLATES,
          logicUser: doc.templates ?? [],
          apiBuiltins: BUILTIN_DEVICE_TEMPLATES,
          apiUser: doc.deviceTemplates ?? [],
          bundleBuiltins: BUILTIN_BUNDLES,
          bundleUser: bundles,
          pluginTiles: pluginSet.tiles,
          pluginBundles: pluginSet.bundles,
          pluginLogic: pluginSet.logic,
        }),
        ...(bundleDraft
          ? [
              {
                id: bundleDraft.id,
                name: bundleDraft.name || "New template",
                kind: "bundle" as const,
                parts: bundleParts(bundleDraft),
                builtin: false,
                help: "",
                description: bundleDraft.description ?? "",
                search: (bundleDraft.name || "New template").toLowerCase(),
              },
            ]
          : []),
      ],
      local,
    ),
  );
  const filteredEntries = $derived(
    pluginFilter
      ? entries.filter((entry) => entry.plugin?.id === pluginFilter)
      : entries,
  );
  const shown = $derived(
    filterTemplateEntries(filteredEntries, search, sortDir, sourceFilter),
  );
  const rows = $derived.by(() => {
    const current = selected;
    if (!current) return shown;
    const exists = shown.some((entry) => entryKey(entry) === entryKey(current));
    // Use the current entry (a save may have renamed it); the snapshot is only
    // needed to keep a draft or filtered-out row visible.
    return exists ? shown : [current, ...shown];
  });
  const bundleSaveFailed = $derived(templateBundleSaveFailed());
  const selectedBundle = $derived.by(() => {
    const current = selected;
    if (current?.kind !== "bundle") return undefined;
    if (current.plugin) {
      return getPluginContribution(current.key ?? current.id)?.value as
        TemplateBundle | undefined;
    }
    if (bundleDraft?.id === current.id) return bundleDraft;
    if (current.builtin) {
      return BUILTIN_BUNDLES.find((bundle) => bundle.id === current.id);
    }
    return (
      bundles.find((bundle) => bundle.id === current.id) ??
      BUILTIN_BUNDLES.find((bundle) => bundle.id === current.id)
    );
  });
  const writable = $derived(
    selected?.kind === "device"
      ? isTemplatesWritable()
      : selected?.kind === "bundle"
        ? isTemplateBundlesWritable()
        : isLogicsWritable(),
  );
  const blocked = $derived(
    selected?.kind === "logic" || selected?.kind === "api"
      ? logicBlocked()
      : selected?.kind === "bundle" &&
          (selectedBundle?.logic || selectedBundle?.api)
        ? logicBlocked()
        : false,
  );
  const applyWritable = $derived.by(() => {
    if (selected?.kind !== "bundle") return writable;
    const needsLogic = !!(selectedBundle?.logic || selectedBundle?.api);
    const needsTemplates = !!selectedBundle?.device;
    return (
      (!needsLogic || isLogicsWritable()) &&
      (!needsTemplates || isTemplatesWritable())
    );
  });

  function entryKey(entry: TemplateEntry): string {
    return entry.key ?? `${entry.kind}:${entry.id}`;
  }

  function isOpen(entry: TemplateEntry) {
    return !!selected && entryKey(selected) === entryKey(entry);
  }

  function onLineClick(event: MouseEvent, entry: TemplateEntry) {
    const target = event.target as HTMLElement;
    if (target.closest("button, input, select, textarea, a, label")) return;
    open(entry);
  }

  $effect(() => {
    dirty = editorDirty;
  });

  function typeLabel(entry: TemplateEntry): string {
    const tileBadge = entry.type ? `Tile · ${entry.type}` : "Tile";
    if (entry.kind === "device") {
      if (entry.roles?.length) {
        return `Tile · ${entry.roles.length} role${
          entry.roles.length === 1 ? "" : "s"
        }`;
      }
      return tileBadge;
    }
    if (entry.kind === "api") return "Logic + Device (API)";
    if (entry.kind === "bundle") {
      return (
        entry.parts
          .map((part) =>
            part === "device" ? tileBadge : part === "logic" ? "Logic" : "API",
          )
          .join(" + ") || "Bundle"
      );
    }
    return "Logic";
  }

  function typeIcon(entry: TemplateEntry): string {
    if (entry.kind === "device") return "devices";
    if (entry.kind === "logic") return "account_tree";
    if (entry.kind === "api") return "api";
    return "layers";
  }

  function definitionFor(entry: TemplateEntry): any {
    if (entry.plugin) {
      return getPluginContribution(entry.key ?? entry.id)?.value;
    }
    if (entry.kind === "device") {
      return (
        Object.values(PRESETS).find((template) => template.id === entry.id) ??
        (registry.templates ?? []).find((template) => template.id === entry.id)
      );
    }
    if (entry.kind === "logic") {
      return (
        BUILTIN_TEMPLATES.find((template) => template.id === entry.id) ??
        (doc.templates ?? []).find((template) => template.id === entry.id)
      );
    }
    if (entry.kind === "api") {
      return (
        BUILTIN_DEVICE_TEMPLATES.find((template) => template.id === entry.id) ??
        (doc.deviceTemplates ?? []).find((template) => template.id === entry.id)
      );
    }
    return entry.builtin
      ? BUILTIN_BUNDLES.find((bundle) => bundle.id === entry.id)
      : (bundles.find((bundle) => bundle.id === entry.id) ??
          BUILTIN_BUNDLES.find((bundle) => bundle.id === entry.id));
  }

  function helpFor(entry: TemplateEntry): string | undefined {
    if (entry.kind === "bundle" && bundleDraft?.id === entry.id) {
      return bundleDraft.help;
    }
    return definitionFor(entry)?.help;
  }

  function exportEntry(entry: TemplateEntry) {
    const definition = definitionFor(entry);
    if (!definition) return;
    exportTemplate(entry.kind, $state.snapshot(definition));
  }

  function openLogicApply(entry: TemplateEntry) {
    const definition = definitionFor(entry);
    if (definition) logicApplyTemplate = definition as LogicTemplate;
  }

  function openBundleApply(entry: TemplateEntry) {
    if (bundleDraft?.id === entry.id) return;
    const bundle = definitionFor(entry) as TemplateBundle | undefined;
    if (bundle) bundleApplyTemplate = bundle;
  }

  function guard(action: () => void) {
    if (editorDirty) {
      pendingAction = action;
      askSwitch = true;
      return;
    }
    action();
  }

  function closeNow() {
    selected = null;
    editorDirty = false;
    bundleDraft = null;
    onselect?.(null);
  }

  function start(entry: TemplateEntry) {
    if (entry.id !== bundleDraft?.id) bundleDraft = null;
    selected = entry;
    editorDirty = false;
    error = "";
    onselect?.({ kind: entry.kind, id: entry.key ?? entry.id });
  }

  function open(entry: TemplateEntry) {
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

  function duplicateDevice(id: string) {
    const source = [
      ...Object.values(PRESETS),
      ...(registry.templates ?? []),
    ].find((template) => template.id === id);
    if (!source) return;
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
      builtin: false,
      help: "",
      basedOn: source.basedOn ?? source.type,
    };
    if (
      !commitTemplates({
        ...registry,
        templates: [...(registry.templates ?? []), copy],
      })
    ) {
      error = "The device template document could not be saved.";
      return;
    }
    start({
      id: copy.id,
      name: copy.name,
      kind: "device",
      parts: ["device"],
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function duplicateLogic(id: string) {
    const source = [...BUILTIN_TEMPLATES, ...(doc.templates ?? [])].find(
      (template) => template.id === id,
    );
    if (!source) return;
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
    };
    if (
      !commitLogics({ ...doc, templates: [...(doc.templates ?? []), copy] })
    ) {
      error = "The logic document could not be saved.";
      return;
    }
    if (logicBlocked()) {
      error = "Not saved — fix the logic errors in the document.";
      return;
    }
    start({
      id: copy.id,
      name: copy.name,
      kind: "logic",
      parts: ["logic"],
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function newLogic() {
    const source = BUILTIN_TEMPLATES[0];
    if (source) duplicateLogic(source.id);
  }

  function duplicateApi(id: string) {
    const source = [
      ...BUILTIN_DEVICE_TEMPLATES,
      ...(doc.deviceTemplates ?? []),
    ].find((template) => template.id === id);
    if (!source) return;
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
    };
    if (
      !commitLogics({
        ...doc,
        deviceTemplates: [...(doc.deviceTemplates ?? []), copy],
      })
    ) {
      error = "The logic document could not be saved.";
      return;
    }
    if (logicBlocked()) {
      error = "Not saved — fix the logic errors in the document.";
      return;
    }
    start({
      id: copy.id,
      name: copy.name,
      kind: "api",
      parts: ["logic", "api"],
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function newApi() {
    const source = BUILTIN_DEVICE_TEMPLATES[0];
    if (source) duplicateApi(source.id);
  }

  function duplicateBundle(entry: TemplateEntry) {
    const source = entry.builtin
      ? BUILTIN_BUNDLES.find((bundle) => bundle.id === entry.id)
      : (bundles.find((bundle) => bundle.id === entry.id) ??
        BUILTIN_BUNDLES.find((bundle) => bundle.id === entry.id));
    if (!source) return;
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
    };
    if (!upsertTemplateBundle(copy)) {
      error = "Combined templates could not be saved.";
      return;
    }
    saveTemplateBundles();
    start({
      id: copy.id,
      name: copy.name,
      kind: "bundle",
      parts: bundleParts(copy),
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function duplicatePluginDevice(source: Template) {
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
      builtin: false,
      help: "",
      basedOn: source.basedOn ?? source.type,
    };
    if (
      !commitTemplates({
        ...registry,
        templates: [...(registry.templates ?? []), copy],
      })
    ) {
      error = "The device template document could not be saved.";
      return;
    }
    start({
      id: copy.id,
      name: copy.name,
      kind: "device",
      parts: ["device"],
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function duplicatePluginLogic(source: LogicTemplate) {
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
    };
    if (
      !commitLogics({ ...doc, templates: [...(doc.templates ?? []), copy] })
    ) {
      error = "The logic document could not be saved.";
      return;
    }
    if (logicBlocked()) {
      error = "Not saved — fix the logic errors in the document.";
      return;
    }
    start({
      id: copy.id,
      name: copy.name,
      kind: "logic",
      parts: ["logic"],
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function duplicatePluginBundle(source: TemplateBundle) {
    const copy = {
      ...structuredClone($state.snapshot(source)),
      id: newId(),
      name: `${source.name} copy`,
    };
    if (!upsertTemplateBundle(copy)) {
      error = "Combined templates could not be saved.";
      return;
    }
    saveTemplateBundles();
    start({
      id: copy.id,
      name: copy.name,
      kind: "bundle",
      parts: bundleParts(copy),
      builtin: false,
      help: "",
      description: copy.description ?? "",
      search: "",
    });
  }

  function duplicateSelected() {
    if (!selected) return;
    if (selected.plugin) {
      const raw = getPluginContribution(selected.key ?? selected.id)?.value;
      if (!raw) return;
      if (selected.kind === "device") {
        duplicatePluginDevice(raw as Template);
      } else if (selected.kind === "logic") {
        duplicatePluginLogic(raw as LogicTemplate);
      } else if (selected.kind === "bundle") {
        duplicatePluginBundle(raw as TemplateBundle);
      }
      return;
    }
    if (selected.kind === "device") duplicateDevice(selected.id);
    else if (selected.kind === "logic") duplicateLogic(selected.id);
    else if (selected.kind === "api") duplicateApi(selected.id);
    else if (selected.kind === "bundle") duplicateBundle(selected);
  }

  export function startNew(kind: "logic" | "api" | "both") {
    guard(() => {
      if (kind === "logic") newLogic();
      else if (kind === "api") newApi();
      else startBoth();
    });
  }

  function startBoth() {
    const draft: TemplateBundle = {
      id: newId(),
      name: "",
      description: "",
      params: [],
      items: [],
      device: { type: "Custom", features: [], slots: [] },
      logic: {
        logic: {
          id: "",
          name: "",
          kind: "function",
          mode: "statements",
          inputs: {},
          output: { scope: "memory" },
          expr: { code: "noop()" },
        },
      },
    };
    bundleDraft = draft;
    start({
      id: draft.id,
      name: "New template",
      kind: "bundle",
      parts: ["device", "logic"],
      builtin: false,
      help: "",
      description: draft.description ?? "",
      search: "new template",
    });
  }

  function saveBundle(next: TemplateBundle) {
    if (selected?.builtin) return;
    if (BUILTIN_BUNDLES.some((bundle) => bundle.id === next.id)) {
      error = "That id belongs to a built-in template. Duplicate it to edit.";
      return;
    }
    if (!upsertTemplateBundle(next)) {
      error = "Combined templates could not be saved.";
      return;
    }
    saveTemplateBundles();
    bundleDraft = null;
    closeNow();
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const entry = pendingDelete;
    pendingDelete = null;
    if (entry.builtin) return;
    const neighbor = nextAfterRemoval(
      rows,
      `${entry.kind}:${entry.id}`,
      (item) => `${item.kind}:${item.id}`,
    );
    if (entry.kind === "device") {
      if (
        !commitTemplates({
          ...registry,
          templates: (registry.templates ?? []).filter(
            (template) => template.id !== entry.id,
          ),
        })
      ) {
        error = "The device template document could not be saved.";
        return;
      }
    } else if (entry.kind === "logic") {
      if (
        !commitLogics({
          ...doc,
          templates: (doc.templates ?? []).filter(
            (template) => template.id !== entry.id,
          ),
        })
      ) {
        error = "The logic document could not be saved.";
        return;
      }
      if (logicBlocked()) {
        error = "Not saved — fix the logic errors in the document.";
        return;
      }
    } else if (entry.kind === "api") {
      if (
        !commitLogics({
          ...doc,
          deviceTemplates: (doc.deviceTemplates ?? []).filter(
            (template) => template.id !== entry.id,
          ),
        })
      ) {
        error = "The logic document could not be saved.";
        return;
      }
      if (logicBlocked()) {
        error = "Not saved — fix the logic errors in the document.";
        return;
      }
    } else if (entry.kind === "bundle") {
      if (!deleteTemplateBundle(entry.id)) {
        error = "Combined templates could not be saved.";
        return;
      }
      saveTemplateBundles();
    }
    if (selected?.kind === entry.kind && selected?.id === entry.id) {
      bundleDraft = null;
      if (neighbor) start(neighbor);
      else closeNow();
    }
  }
</script>

<div class="template-browser">
  {#if error}
    <p class="text-danger hint">{error}</p>
  {/if}
  {#if bundleSaveFailed}
    <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
  {/if}

  {#if pluginContributionsProblem()}
    <p class="text-danger hint">{pluginContributionsProblem()}</p>
  {/if}
  {#if pluginSet.problems.length}
    <p class="text-danger hint">{pluginSet.problems.join(" ")}</p>
  {/if}

  {#if showSourceFilter}
    <div class="template-filter">
      <label class="filter">
        <span class="label-mono">Source</span>
        <select bind:value={sourceFilter}>
          <option value="all">All</option>
          <option value="builtin">Built-in</option>
          <option value="mine">Mine</option>
          <option value="plugins">Plugins</option>
        </select>
      </label>
    </div>
  {/if}

  {#if rows.length === 0}
    <div class="card empty-state">
      <p class="text-muted">No templates match the search.</p>
    </div>
  {:else}
    <div class="template-list">
      {#each rows as entry (entryKey(entry))}
        <div class="item" class:open={isOpen(entry)}>
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={(event) => onLineClick(event, entry)}>
            <span class="type" title={typeLabel(entry)}>
              <Icon value={typeIcon(entry)} size={18} />
            </span>
            <button
              type="button"
              class="name"
              title={typeLabel(entry)}
              onclick={() => open(entry)}
            >
              {entry.name}
            </button>
            <span class="detail"
              >{entry.description ||
                helpLine(entry.help) ||
                typeLabel(entry)}</span
            >
            <span class="item-actions">
              {#if isOpen(entry)}
                <IconButton
                  icon="download"
                  label={`Export ${entry.name}`}
                  disabled={!definitionFor(entry)}
                  onclick={() => exportEntry(entry)}
                />
                {#if entry.kind === "api"}
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={editorDirty || !applyWritable || blocked}
                    onclick={() => editorRef?.startApply?.()}
                  >
                    <span class="material-symbols-outlined">play_arrow</span>
                    Apply
                  </button>
                {:else if entry.kind === "logic"}
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={editorDirty || !applyWritable || blocked}
                    onclick={() => openLogicApply(entry)}
                  >
                    <span class="material-symbols-outlined">play_arrow</span>
                    Apply
                  </button>
                {:else if entry.kind === "bundle"}
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={editorDirty ||
                      !applyWritable ||
                      blocked ||
                      bundleDraft?.id === entry.id}
                    onclick={() => openBundleApply(entry)}
                  >
                    <span class="material-symbols-outlined">play_arrow</span>
                    Apply
                  </button>
                {/if}
                {#if !entry.builtin && !entry.readonly}
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={!editorDirty || !writable || blocked}
                    onclick={() => editorRef?.save()}
                  >
                    <span class="material-symbols-outlined">check</span> Save
                  </button>
                {/if}
                <IconButton
                  icon="content_copy"
                  label={`Duplicate ${entry.name}`}
                  disabled={!writable || blocked}
                  onclick={duplicateSelected}
                />
              {/if}
              {#if entry.roles?.length}
                <span class="badge">{entry.roles.length} roles</span>
              {/if}
              {#if entry.plugin}
                <span class="badge">{entry.plugin.name}</span>
              {:else if entry.builtin}
                <span class="badge">built-in</span>
              {:else}
                <IconButton
                  icon="delete"
                  danger
                  label={`Delete ${entry.name}`}
                  disabled={!writable || blocked}
                  onclick={() => (pendingDelete = entry)}
                />
              {/if}
            </span>
          </div>
          {#if isOpen(entry)}
            <div class="item-editor">
              <HelpSection help={helpFor(entry)} />
              {#if entry.plugin}
                <p class="hint text-muted">
                  Provided by plugin <strong>{entry.plugin.name}</strong>.
                  Applying creates your own copy; the plugin must stay installed
                  and enabled for it to appear again.
                </p>
              {:else if entry.kind === "device"}
                <VisualTemplates
                  bind:this={editorRef}
                  embedded
                  focusId={entry.id}
                  bind:dirty={editorDirty}
                />
              {:else if entry.kind === "logic"}
                <LogicTemplates
                  bind:this={editorRef}
                  embedded
                  focusId={entry.id}
                  bind:dirty={editorDirty}
                />
              {:else if entry.kind === "api"}
                <LogicDeviceTemplates
                  bind:this={editorRef}
                  open={true}
                  embedded
                  focusId={entry.id}
                  bind:dirty={editorDirty}
                  onClose={() => {}}
                  onGenerated={() => {}}
                  {onNavigate}
                />
              {:else if entry.kind === "bundle" && selectedBundle}
                <BundleEditor
                  bind:this={editorRef}
                  bundle={selectedBundle}
                  builtin={selected?.builtin ?? false}
                  isNew={bundleDraft?.id === selectedBundle.id}
                  bind:dirty={editorDirty}
                  onSave={saveBundle}
                />
              {:else if entry.kind === "bundle"}
                <p class="text-muted hint">Select a bundle to edit it.</p>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if askSwitch}
    <ConfirmModal
      title="Discard unsaved changes?"
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      onConfirm={() => {
        askSwitch = false;
        editorDirty = false;
        const action = pendingAction;
        pendingAction = null;
        action?.();
      }}
      onCancel={() => {
        askSwitch = false;
        pendingAction = null;
      }}
    />
  {/if}

  {#if logicApplyTemplate}
    <LogicApplyModal
      template={logicApplyTemplate}
      onClose={() => (logicApplyTemplate = null)}
      {onNavigate}
    />
  {/if}

  {#if bundleApplyTemplate}
    <BundleApplyModal
      bundle={bundleApplyTemplate}
      onClose={() => (bundleApplyTemplate = null)}
    />
  {/if}

  {#if pendingDelete}
    <ConfirmModal
      title={deleteTitle("template", pendingDelete.name)}
      confirmLabel="Delete"
      onConfirm={confirmDelete}
      onCancel={() => (pendingDelete = null)}
    >
      <p>Applied copies keep their logic and states.</p>
    </ConfirmModal>
  {/if}
</div>

<style>
  .template-browser {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    max-width: 720px;
    margin: 0 auto;
    width: 100%;
  }

  .hint {
    margin: 0;
    font-size: var(--body-sm);
  }

  .template-filter {
    display: flex;
    justify-content: flex-end;
  }

  .filter {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .filter select {
    min-width: 8rem;
  }

  .template-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .type {
    display: inline-flex;
  }

  .detail {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .badge {
    font-size: var(--body-sm);
    color: var(--text-muted);
    border: 1px solid var(--border-color);
    border-radius: 999px;
    padding: 0 0.4rem;
    white-space: nowrap;
  }

  .empty-state {
    padding: 2rem;
    text-align: center;
  }
</style>
