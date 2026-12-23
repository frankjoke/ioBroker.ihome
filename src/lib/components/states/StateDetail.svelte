<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import SourceOverrideModal from "#lib/components/overrides/SourceOverrideModal.svelte";
  import HistoryData from "./HistoryData.svelte";
  import HistoryEditor from "#lib/components/config/HistoryEditor.svelte";
  import StateGeneral from "./StateGeneral.svelte";
  import StateSparkline from "./StateSparkline.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    formatValue,
    localizeName,
    splitReading,
  } from "#lib/config/format.ts";
  import { glyphForRole, stateRowIcon } from "#lib/config/icon-ops.ts";
  import { normalizeStates } from "#lib/config/state-meta.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { aliasBaseIds } from "#lib/config/template-suggest.ts";
  import { applyRead } from "#lib/utils/transform.ts";
  import {
    defaultHistoryAdapter,
    historyCandidates as historyCandidatesFor,
    historyKeys as historyKeysOf,
  } from "#lib/config/state-settings.ts";
  import { addStateHistory } from "#lib/config/state-history.ts";
  import {
    initSparklines,
    removeSparkline,
    saveSparkline,
    sparklineFor,
  } from "#lib/stores/sparklines.svelte.ts";
  import { getLogicDocument } from "#lib/stores/logics.svelte.ts";
  import { getPageRegistry } from "#lib/stores/pages.svelte.ts";
  import { findStateReferences } from "#lib/config/state-references.ts";
  import { refreshHistory } from "#lib/stores/history.svelte.ts";
  import {
    withPickerValues,
    fetchPickerValues,
  } from "#lib/picker-values.svelte.js";
  import { debounce } from "#lib/utils/debounce.ts";
  import {
    commitOverrides,
    getOverrideRegistry,
  } from "#lib/stores/overrides.svelte.ts";
  import {
    evaluateOverride,
    overrideGroup,
    overridesForState,
    removeOverride as removeOverrideEntry,
    upsertOverride,
  } from "#lib/config/source-overrides.ts";
  import {
    getHistoryDerived,
    saveHistoryDerived,
  } from "#lib/stores/history-derived.svelte.ts";
  import { writeStateCustom } from "#lib/config/state-write.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import type { HistorySpec } from "#lib/types/device.ts";
  import type { SourceOverride } from "#lib/types/overrides.ts";
  import type { GlobalVariable } from "#lib/config/variables.ts";

  let {
    id,
    object,
    variables,
    ondelete,
    onalias = undefined,
    onopenlogic = undefined,
    onopenvariable = undefined,
  }: {
    id: string;
    object: any;
    variables: GlobalVariable[];
    ondelete?: (id: string) => void;
    /** Select the state an alias points at (the list's selection). */
    onalias?: (id: string) => void;
    onopenlogic?: (logic: { id: string; kind: "machine" | "function" }) => void;
    onopenvariable?: (variableId: string) => void;
  } = $props();

  type EditorHandle = {
    isDirty: () => boolean;
    isBusy: () => boolean;
    save: () => Promise<void>;
    reset: () => void;
  };

  let stateEditor = $state<EditorHandle | null>(null);
  let overrideEditor = $state<EditorHandle | null>(null);
  let historyEditor = $state<EditorHandle | null>(null);

  let openState = $state(true);
  let referencesOpen = $state(true);
  let openOverrideId = $state<string | null>(null);
  let openHistoryKey = $state<string | null>(null);
  let sparkOpen = $state(false);
  let deleting = $state(false);
  let deleteBusy = $state(false);
  let pendingOverrideDelete = $state<SourceOverride | null>(null);
  let pendingHistoryDelete = $state<string | null>(null);
  /** The `+ History` choice: log this state or chart another state's log. */
  let historyChoice = $state(false);
  let historySource = $state(false);

  const overrides = $derived(
    overridesForState(getOverrideRegistry(), id, variables),
  );
  const references = $derived(
    findStateReferences(id, {
      logics: getLogicDocument().logics ?? [],
      variables,
      pages: getPageRegistry().pages ?? [],
      namespace: ioBroker.namespace || "ihome.0",
    }),
  );
  const referenceCount = $derived(
    references.variables.length +
      references.logics.length +
      references.tiles.length,
  );
  const referenceSummary = $derived(
    referenceCount === 0
      ? "none"
      : [
          references.variables.length
            ? `${references.variables.length} variable${references.variables.length === 1 ? "" : "s"}`
            : "",
          references.logics.length
            ? `${references.logics.length} logic${references.logics.length === 1 ? "" : "s"}`
            : "",
          references.tiles.length
            ? `${references.tiles.length} tile${references.tiles.length === 1 ? "" : "s"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
  );

  // A derived row's inputs are often alias targets that are not visible rows;
  // the workbench loads values on demand, so fetch them for this panel.
  $effect(() => {
    const ids = overrides.flatMap((entry) =>
      entry.kind === "derived" ? (entry.inputs ?? []) : [],
    );
    if (!ids.length) return;
    const t = setTimeout(() => void fetchPickerValues(ids), 150);
    return () => clearTimeout(t);
  });

  /** The row appears whenever the state has history; the sparkline itself is
   *  off until a setting exists in `config.sparkList` (never in the object). */
  const sparkStored = $derived(sparklineFor(id));
  const sparkAvailable = $derived(
    sparkStored !== undefined ||
      historyKeysOf(object?.common?.custom).length > 0,
  );
  const sparkOn = $derived(sparkStored !== undefined);
  const sparkSource = $derived(sparkStored?.source || id);
  const sparkControl = $derived({
    id,
    stateId: sparkSource,
    feature: "state",
    writable: false,
    history: sparkStored,
  });
  const saveSpark = debounce(
    (history: HistorySpec) => void saveSparkline(id, history),
    400,
  );

  /** Refresh the sparkline data without touching the saved setting. */
  function refreshSpark(): void {
    if (sparkStored) refreshHistory(ioBroker, sparkSource, sparkStored);
  }

  /** Enabling stores the 2-day default; disabling deletes only that entry.
   *  The history adapter's config and its stored data stay untouched. */
  async function toggleSpark(): Promise<void> {
    if (sparkStored) {
      saveSpark.cancel();
      await removeSparkline(id);
      sparkOpen = false;
    } else {
      await saveSparkline(id, { duration: 2, durationUnit: "days" });
    }
  }

  $effect(() => {
    void initSparklines();
  });
  const common = $derived((object?.common ?? {}) as Record<string, any>);
  const aliasBase = $derived(aliasBaseIds(object)[0] ?? "");
  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);
  const states = $derived(ioBroker.states as unknown as Map<string, any>);
  const historyKeys = $derived(historyKeysOf(common.custom));
  const defaultHistory = $derived(defaultHistoryAdapter(objects));
  const historyCandidates = $derived(historyCandidatesFor(objects));
  const hasUnusedHistory = $derived(
    historyCandidates.some((key) => !historyKeys.includes(key)),
  );
  const historyInstalled = $derived(defaultHistory !== "");
  const live = $derived(
    (ioBroker.states as unknown as Map<string, any>)?.get?.(id),
  );

  /** The state's own icon (nearest state path, else the adapter), the same
   *  one the state list shows; the role glyph is the last resort. */
  const stateIcon = $derived(stateRowIcon(objects, id));

  /** The reading on the State line, formatted like the tiles. */
  const stateReading = $derived(
    splitReading(
      live?.val,
      common.unit,
      undefined,
      normalizeStates(common.states),
      common.role,
    ),
  );

  const stateAgo = $derived(
    typeof live?.ts === "number" ? formatValue(live.ts, "ago") : "",
  );

  /** The alias target, listed as its own clickable line. */
  const aliasObject = $derived(aliasBase ? objects.get(aliasBase) : undefined);
  const aliasCommon = $derived(
    (aliasObject?.common ?? {}) as Record<string, any>,
  );
  const aliasLive = $derived(aliasBase ? states.get(aliasBase) : undefined);
  const aliasReading = $derived(
    splitReading(
      aliasLive?.val,
      aliasCommon.unit,
      undefined,
      normalizeStates(aliasCommon.states),
      aliasCommon.role,
    ),
  );

  /** A configured history entry has no window of its own; preview the last two
   *  days, the window that shows yesterday's trend. */
  const LINE_HISTORY: HistorySpec = {
    duration: 48,
    durationUnit: "hours",
    count: 200,
  };

  function historyMode(key: string): "raw" | "derived" | "off" {
    if (
      getHistoryDerived().entries.some(
        (entry) => entry.id === id && entry.adapter === key,
      )
    ) {
      return "derived";
    }
    const config = (common.custom as Record<string, any>)?.[key];
    return config?.enabled === false ? "off" : "raw";
  }

  /** An override's live value as iHome reads it (derived: computed now). */
  function overrideReading(override: SourceOverride): string {
    const anchor = stateIdFor(override.stateId, variables);
    const meta = objects.get(anchor)?.common ?? {};
    let value: unknown;
    let stateLabels: Record<string, string> | undefined;
    if (override.kind === "derived") {
      try {
        value = evaluateOverride(override, {
          group: overrideGroup(
            override.stateId,
            objects,
            getOverrideRegistry(),
            variables,
          ),
          states: withPickerValues(states) as unknown as Map<string, any>,
          registry: getOverrideRegistry(),
          objects,
        }).value;
      } catch {
        value = undefined;
      }
    } else {
      value = applyRead(states.get(anchor)?.val, override.transform);
      stateLabels = normalizeStates(override.states);
    }
    const reading = splitReading(
      value,
      override.unit ?? meta.unit,
      override.kind === "derived" ? override.precision : override.decimals,
      stateLabels,
      override.role ?? meta.role,
    );
    return reading.unit ? `${reading.value} ${reading.unit}` : reading.value;
  }

  function historyEnabled(key: string): boolean {
    return historyMode(key) !== "off";
  }

  async function toggleHistory(key: string, on: boolean): Promise<void> {
    try {
      const custom = {
        ...((object?.common?.custom ?? {}) as Record<string, unknown>),
      };
      custom[key] = { ...(custom[key] as object | undefined), enabled: on };
      await writeStateCustom(id, custom);
      if (!on) {
        await saveHistoryDerived(
          getHistoryDerived().entries.filter(
            (entry) => !(entry.id === id && entry.adapter === key),
          ),
        );
      }
      toast.success(`${key} ${on ? "enabled" : "off"}.`);
    } catch (error) {
      toast.error(
        `Could not switch ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async function removeHistory(key: string): Promise<void> {
    try {
      const custom = {
        ...((object?.common?.custom ?? {}) as Record<string, unknown>),
      };
      delete custom[key];
      await writeStateCustom(id, custom);
      await saveHistoryDerived(
        getHistoryDerived().entries.filter(
          (entry) => !(entry.id === id && entry.adapter === key),
        ),
      );
      openHistoryKey = null;
      toast.success(`${key} history removed.`);
    } catch (error) {
      toast.error(
        `Could not remove ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async function removeOverrideFromLine(overrideId: string): Promise<void> {
    try {
      await deleteOverride(overrideId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }

  let lastId = untrack(() => id);
  $effect(() => {
    if (id === lastId) return;
    lastId = id;
    openOverrideId = null;
    openHistoryKey = null;
    openState = true;
  });

  export function addOverride(): void {
    openOverrideId = "new";
  }

  export function requestDelete(): void {
    deleting = true;
  }

  function onLineClick(event: MouseEvent, open: () => void): void {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    open();
  }

  function onOverrideLineClick(event: MouseEvent, overrideId: string): void {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    openOverrideId = openOverrideId === overrideId ? null : overrideId;
  }

  export async function addHistory(): Promise<void> {
    const result = await addStateHistory(id, object, objects);
    if (result.ok) {
      toast.success(result.message);
      openHistoryKey = defaultHistory || historyKeys[0] || null;
    } else {
      toast.error(result.message);
    }
  }

  /** Store a sparkline for this state, fed by another state's history. */
  async function pickHistorySource(sourceId: string): Promise<void> {
    historySource = false;
    if (!historyKeysOf(objects.get(sourceId)?.common?.custom).length) {
      toast.error(`${sourceId} has no history adapter.`);
      return;
    }
    const saved = await saveSparkline(id, {
      duration: 2,
      durationUnit: "days",
      source: sourceId,
    });
    if (!saved) {
      toast.error("The sparkline setting could not be saved.");
      return;
    }
    sparkOpen = true;
    toast.success(`Sparkline now reads the history of ${sourceId}.`);
  }

  async function saveOverride(next: SourceOverride): Promise<void> {
    const registry = getOverrideRegistry();
    const result = await commitOverrides(
      upsertOverride(registry, next),
      registry.updatedAt,
    );
    if (result !== "saved") {
      throw new Error(
        result === "conflict"
          ? "The override list changed in another tab; reload and try again."
          : "The override could not be saved.",
      );
    }
    openOverrideId = null;
    toast.success(`Override “${next.name}” saved.`);
  }

  /** Remove the broker object and its value; history and iHome references stay. */
  async function deleteState(): Promise<void> {
    if (deleteBusy) return;
    deleteBusy = true;
    try {
      await ioBroker.emitAsync("delObject", id);
      await ioBroker.emitAsync("delState", id).catch(() => undefined);
      ioBroker.objects.delete(id);
      ioBroker.states.delete(id);
      deleting = false;
      ondelete?.(id);
    } catch (error) {
      deleting = false;
      toast.error(
        `Delete failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      deleteBusy = false;
    }
  }

  async function deleteOverride(idToRemove: string): Promise<void> {
    const removed = overrides.find((entry) => entry.id === idToRemove);
    const registry = getOverrideRegistry();
    const result = await commitOverrides(
      removeOverrideEntry(registry, idToRemove),
      registry.updatedAt,
    );
    if (result !== "saved") {
      throw new Error(
        result === "conflict"
          ? "The override list changed in another tab; reload and try again."
          : "The override could not be removed.",
      );
    }
    openOverrideId = null;
    toast.success(`Override “${removed?.name ?? idToRemove}” removed.`);
  }
</script>

<div class="detail-body">
  <div class="title-row">
    <div>
      <h2>{localizeName(common.name) || id}</h2>
      <p class="mono text-muted">{id}</p>
    </div>
    <div class="title-actions">
      {#if aliasBase}
        <IconButton
          icon="arrow_outward"
          label={`Go to original state ${aliasBase}`}
          title={`Original: ${aliasBase}`}
          onclick={(event) => {
            event.stopPropagation();
            onalias?.(aliasBase);
          }}
        />
      {/if}
      <button type="button" class="btn btn-primary btn-sm" onclick={addOverride}
        >+ Override</button
      >
      {#if historyInstalled && hasUnusedHistory}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => (historyChoice = true)}>+ History</button
        >
      {/if}
      <IconButton
        icon="query_stats"
        label="Use another state's history"
        title="Use another state's history"
        onclick={() => (historySource = true)}
      />
      <IconButton
        icon="delete"
        danger
        label={`Delete state ${id}`}
        onclick={() => (deleting = true)}
      />
    </div>
  </div>

  <div class="items">
    <div class="item" class:open={referencesOpen}>
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="item-line"
        onclick={(event) =>
          onLineClick(event, () => (referencesOpen = !referencesOpen))}
      >
        <span class="type-icon material-symbols-outlined" aria-hidden="true"
          >hub</span
        >
        <button
          type="button"
          class="name"
          aria-expanded={referencesOpen}
          onclick={() => (referencesOpen = !referencesOpen)}>References</button
        >
        <span class="hint text-muted">{referenceSummary}</span>
      </div>
      {#if referencesOpen}
        <div class="item-editor references-list">
          {#if referenceCount === 0}
            <p class="hint text-muted">
              No variables, logics or tile slots reference this state.
            </p>
          {/if}
          {#if references.variables.length}
            <div class="ref-group">
              <span class="label-mono">Variables</span>
              {#each references.variables as variable (variable.variableId)}
                <button
                  type="button"
                  class="ref-row"
                  onclick={() => onopenvariable?.(variable.variableId)}
                >
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >label</span
                  >
                  <span class="ref-name">{variable.name}</span>
                </button>
              {/each}
            </div>
          {/if}
          {#if references.logics.length}
            <div class="ref-group">
              <span class="label-mono">Logics</span>
              {#each references.logics as reference, index (`${reference.logicId}-${reference.role}-${reference.detail}-${index}`)}
                <button
                  type="button"
                  class="ref-row"
                  onclick={() =>
                    onopenlogic?.(
                      reference.kind === "machine"
                        ? { id: reference.logicId, kind: "machine" }
                        : { id: reference.logicId, kind: "function" },
                    )}
                >
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >{reference.kind === "machine"
                      ? "account_tree"
                      : "calculate"}</span
                  >
                  <span class="ref-name">{reference.name}</span>
                  <span class="badge badge-secondary">{reference.role}</span>
                  <span class="hint text-muted ref-detail"
                    >{reference.detail}</span
                  >
                </button>
              {/each}
            </div>
          {/if}
          {#if references.tiles.length}
            <div class="ref-group">
              <span class="label-mono">Tiles</span>
              {#each references.tiles as reference, index (`${reference.pageId}-${reference.sectionId}-${reference.placementId}-${reference.role}-${reference.detail}-${index}`)}
                <div class="ref-row static">
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >dashboard</span
                  >
                  <span class="ref-name"
                    >{reference.pageTitle} › {reference.sectionTitle} ›
                    {reference.tileTitle}</span
                  >
                  <span class="badge badge-secondary">{reference.role}</span>
                  <span class="hint text-muted ref-detail"
                    >{reference.detail}</span
                  >
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <!-- The broker object and its live value; the line opens the editor. -->
    <div class="item" class:open={openState}>
      <!-- The free line area is a mouse convenience; the name button is the keyboard control. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="item-line"
        onclick={(event) => onLineClick(event, () => (openState = !openState))}
      >
        {#if stateIcon}
          <span class="type-icon" title={stateIcon.from}>
            <Icon value={stateIcon.value} owner={stateIcon.from} size={16} />
          </span>
        {:else}
          <span class="type-icon" aria-hidden="true">
            <Icon
              value={glyphForRole(common.role, common.type) ?? "label"}
              size={16}
            />
          </span>
        {/if}
        <button
          type="button"
          class="name"
          aria-expanded={openState}
          onclick={() => (openState = !openState)}>State</button
        >
        <span class="hint text-muted">{common.role ?? common.type ?? ""}</span>
        <span class="reading mono"
          >{stateReading.value}{stateReading.unit
            ? ` ${stateReading.unit}`
            : ""}</span
        >
        {#if stateAgo}<span class="hint text-muted">{stateAgo}</span>{/if}
        {#if openState}
          <span class="item-actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={!stateEditor?.isDirty() || stateEditor?.isBusy()}
              onclick={() => stateEditor?.reset()}>Cancel</button
            >
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={!stateEditor?.isDirty() || stateEditor?.isBusy()}
              onclick={() => void stateEditor?.save()}
              >{stateEditor?.isBusy() ? "Saving…" : "Save"}</button
            >
          </span>
        {/if}
      </div>
      {#if openState}
        <div class="item-editor">
          {#key id}
            <StateGeneral
              bind:this={stateEditor}
              {id}
              {object}
              {live}
              onchanged={(name) =>
                toast.success(
                  `State “${name || localizeName(common.name) || id}” saved.`,
                )}
            />
          {/key}
        </div>
      {/if}
    </div>

    {#if aliasBase}
      <div class="item">
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="item-line"
          title={`Original: ${aliasBase}`}
          onclick={() => onalias?.(aliasBase)}
        >
          <span class="type-icon" aria-hidden="true">
            <Icon value="link" size={16} />
          </span>
          <button
            type="button"
            class="name"
            onclick={() => onalias?.(aliasBase)}>Alias source</button
          >
          <span class="hint text-muted alias-id">{aliasBase}</span>
          <span class="reading mono"
            >{aliasReading.value}{aliasReading.unit
              ? ` ${aliasReading.unit}`
              : ""}</span
          >
          <span class="item-actions">
            <IconButton
              icon="arrow_outward"
              label={`Go to original state ${aliasBase}`}
              title={`Original: ${aliasBase}`}
              onclick={(event) => {
                event.stopPropagation();
                onalias?.(aliasBase);
              }}
            />
          </span>
        </div>
      </div>
    {/if}

    <!-- Overrides: one line each with the live value and, if it has history,
         its sparkline; the line opens the editor. -->
    {#each overrides as override (override.id)}
      <div class="item" class:open={openOverrideId === override.id}>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="item-line"
          onclick={(event) => onOverrideLineClick(event, override.id)}
        >
          <span
            class="type-icon material-symbols-outlined"
            role="img"
            aria-label={override.kind}
            title={override.kind === "derived"
              ? "Derived override"
              : "Repair override"}
            >{override.kind === "derived" ? "calculate" : "build"}</span
          >
          <button
            type="button"
            class="name"
            aria-expanded={openOverrideId === override.id}
            onclick={() =>
              (openOverrideId =
                openOverrideId === override.id ? null : override.id)}
          >
            {override.name}
          </button>
          <span class="reading mono">{overrideReading(override)}</span>
          <span class="badge badge-secondary">{override.kind}</span>
          <span class="item-actions">
            {#if openOverrideId === override.id}
              <button
                type="button"
                class="btn btn-sm"
                disabled={!overrideEditor?.isDirty() ||
                  overrideEditor?.isBusy()}
                onclick={() => overrideEditor?.reset()}>Cancel</button
              >
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={!overrideEditor?.isDirty() ||
                  overrideEditor?.isBusy()}
                onclick={() => void overrideEditor?.save()}
                >{overrideEditor?.isBusy() ? "Saving…" : "Save"}</button
              >
            {/if}
            <IconButton
              icon="delete"
              danger
              label={`Delete override ${override.name}`}
              onclick={() => (pendingOverrideDelete = override)}
            />
          </span>
        </div>
        {#if openOverrideId === override.id}
          <div class="item-editor">
            <SourceOverrideModal
              bind:this={overrideEditor}
              inline
              stateId={id}
              {object}
              {override}
              existingNames={overrides.map((entry) => entry.name)}
              onSave={saveOverride}
              onDelete={deleteOverride}
              onClose={() => (openOverrideId = null)}
            />
          </div>
        {/if}
      </div>
    {/each}

    {#if openOverrideId === "new"}
      <div class="item open">
        <div class="item-line">
          <span class="name">New override</span>
          <span class="item-actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={!overrideEditor?.isDirty() || overrideEditor?.isBusy()}
              onclick={() => {
                overrideEditor?.reset();
                openOverrideId = null;
              }}>Cancel</button
            >
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={!overrideEditor?.isDirty() || overrideEditor?.isBusy()}
              onclick={() => void overrideEditor?.save()}
              >{overrideEditor?.isBusy() ? "Saving…" : "Save"}</button
            >
          </span>
        </div>
        <div class="item-editor">
          <SourceOverrideModal
            bind:this={overrideEditor}
            inline
            stateId={id}
            {object}
            existingNames={overrides.map((entry) => entry.name)}
            onSave={saveOverride}
            onDelete={deleteOverride}
            onClose={() => (openOverrideId = null)}
          />
        </div>
      </div>
    {/if}

    {#if sparkAvailable}
      <div class="item" class:open={sparkOpen}>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="item-line"
          onclick={(event) =>
            onLineClick(event, () => {
              if (sparkOn) sparkOpen = !sparkOpen;
            })}
        >
          <span
            class="type-icon material-symbols-outlined"
            role="img"
            aria-label="History">show_chart</span
          >
          <button
            type="button"
            class="name"
            aria-expanded={sparkOpen}
            disabled={!sparkOn}
            onclick={() => {
              if (sparkOn) sparkOpen = !sparkOpen;
            }}>History sparkline</button
          >
          {#if sparkOn && sparkStored}
            <StateSparkline
              stateId={stateIdFor(sparkSource, variables)}
              spec={sparkStored}
            />
          {/if}
          <span class="item-actions">
            {#if sparkOn && sparkStored}
              <IconButton
                icon="refresh"
                label="Refresh sparkline"
                title="Refresh the sparkline data"
                onclick={refreshSpark}
              />
            {/if}
            <IconButton
              icon={sparkOn ? "toggle_on" : "toggle_off"}
              label={sparkOn ? "Disable sparkline" : "Enable sparkline"}
              title={sparkOn
                ? "Disable the sparkline; stored history stays"
                : "Enable a sparkline and store its 2-day default"}
              active={sparkOn}
              onclick={() => void toggleSpark()}
            />
          </span>
        </div>
        {#if sparkOpen && sparkOn && sparkStored}
          <div class="item-editor">
            <HistoryEditor
              inline
              showHead={false}
              control={sparkControl}
              onChange={(c) => {
                if (c.history) saveSpark(c.history);
                else void removeSparkline(id);
              }}
              onClose={() => (sparkOpen = false)}
            />
          </div>
        {/if}
      </div>
    {/if}

    <!-- History: one line per configured adapter, its data as a sparkline;
         the line opens the full history panel. -->
    {#each historyKeys as key (key)}
      <div class="item" class:open={openHistoryKey === key}>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="item-line"
          onclick={(event) =>
            onLineClick(
              event,
              () => (openHistoryKey = openHistoryKey === key ? null : key),
            )}
        >
          <span class="type-icon material-symbols-outlined" aria-hidden="true"
            >history</span
          >
          <button
            type="button"
            class="name"
            aria-expanded={openHistoryKey === key}
            onclick={() =>
              (openHistoryKey = openHistoryKey === key ? null : key)}
          >
            {key}
          </button>
          <span class="badge">{historyMode(key)}</span>
          <span class="reading">
            <StateSparkline stateId={id} spec={LINE_HISTORY} />
          </span>
          <span class="item-actions">
            <label
              class="check"
              title={historyEnabled(key) ? "History enabled" : "History off"}
            >
              <input
                type="checkbox"
                checked={historyEnabled(key)}
                aria-label={`Enable history for ${key}`}
                onchange={(event) =>
                  void toggleHistory(key, event.currentTarget.checked)}
              />
              <span>Enabled</span>
            </label>
            {#if openHistoryKey === key}
              <button
                type="button"
                class="btn btn-sm"
                disabled={!historyEditor?.isDirty() || historyEditor?.isBusy()}
                onclick={() => historyEditor?.reset()}>Cancel</button
              >
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={!historyEditor?.isDirty() || historyEditor?.isBusy()}
                onclick={() => void historyEditor?.save()}
                >{historyEditor?.isBusy() ? "Saving…" : "Save"}</button
              >
            {/if}
            <IconButton
              icon="query_stats"
              label={`Use another state's history for ${key}`}
              title="Use another state's history"
              onclick={() => (historySource = true)}
            />
            <IconButton
              icon="delete"
              danger
              label={`Remove ${key} history`}
              onclick={() => (pendingHistoryDelete = key)}
            />
          </span>
        </div>
        {#if openHistoryKey === key}
          <div class="item-editor">
            {#key id}
              <HistoryData
                bind:this={historyEditor}
                embedded
                stateId={id}
                customKeys={historyKeys}
                {object}
                defaultAdapter={defaultHistory}
                adapters={historyCandidates}
                openAdapter={key}
              />
            {/key}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if pendingOverrideDelete}
    <ConfirmModal
      title={`Delete override “${pendingOverrideDelete.name}”?`}
      confirmLabel="Delete"
      onConfirm={() => {
        const entry = pendingOverrideDelete;
        pendingOverrideDelete = null;
        if (entry) void removeOverrideFromLine(entry.id);
      }}
      onCancel={() => (pendingOverrideDelete = null)}
    >
      <p class="text-muted">
        Slots bound to it fall back to the raw state; rules naming it lose the
        local.
      </p>
    </ConfirmModal>
  {/if}

  {#if pendingHistoryDelete}
    <ConfirmModal
      title={`Remove ${pendingHistoryDelete} history?`}
      confirmLabel="Remove"
      onConfirm={() => {
        const key = pendingHistoryDelete;
        pendingHistoryDelete = null;
        if (key) void removeHistory(key);
      }}
      onCancel={() => (pendingHistoryDelete = null)}
    >
      <p class="text-muted">
        The state stops logging through {pendingHistoryDelete}. Points already
        stored in that adapter stay.
      </p>
    </ConfirmModal>
  {/if}

  {#if historyChoice}
    <ConfirmModal
      title="Add history"
      confirmLabel="Log this state"
      danger={false}
      onConfirm={() => {
        historyChoice = false;
        void addHistory();
      }}
      onCancel={() => (historyChoice = false)}
    >
      <p class="text-muted">
        Store this state's own history, or draw its sparkline from a state that
        already has history.
      </p>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        onclick={() => {
          historyChoice = false;
          historySource = true;
        }}
      >
        <span class="material-symbols-outlined" aria-hidden="true"
          >query_stats</span
        >
        Sparkline from another state
      </button>
    </ConfirmModal>
  {/if}

  {#if historySource}
    <SourcePicker
      mode="state"
      title="Sparkline history source"
      currentState={id}
      onState={(sourceId) => void pickHistorySource(sourceId)}
      onClose={() => (historySource = false)}
    />
  {/if}

  {#if deleting}
    <ConfirmModal
      title={`Delete ${localizeName(common.name) || id}?`}
      confirmLabel={deleteBusy ? "Deleting…" : "Delete"}
      onConfirm={() => void deleteState()}
      onCancel={() => (deleting = false)}
    >
      <p>This removes the ioBroker state object and its current value.</p>
      {#if object?.native?.ihomeCollection?.plugin}
        <p class="hint text-danger">
          This state is managed by plugin {object.native.ihomeCollection
            .plugin}; a plugin update may recreate it.
        </p>
      {/if}
      <p class="hint text-muted">
        Stored history, iHome overrides and variables that reference this state
        are not removed.
      </p>
    </ConfirmModal>
  {/if}
</div>

<style>
  .detail-body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
  }

  .references-list {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .ref-group {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .ref-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    min-width: 0;
    padding: 0.3rem 0.4rem;
    border: 1px solid transparent;
    border-radius: var(--border-radius-sm, 4px);
    background: transparent;
    color: var(--text-color);
    font: inherit;
    font-size: var(--body-sm);
    text-align: left;
    cursor: pointer;
  }

  .ref-row:hover:not(.static) {
    border-color: var(--border-color);
    background: var(--surface-container);
  }

  .ref-row.static {
    cursor: default;
  }

  .ref-row .material-symbols-outlined {
    font-size: 17px;
    color: var(--text-muted);
    flex: 0 0 auto;
  }

  .ref-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .ref-detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .title-row h2 {
    margin: 0;
    font-size: var(--headline-sm);
  }

  .title-row p {
    margin: 0.1rem 0 0;
  }

  .title-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .reading {
    font-size: var(--body-sm);
  }

  .alias-id {
    overflow-wrap: anywhere;
  }

  .type-icon {
    font-size: 18px;
    color: var(--text-muted);
    flex: 0 0 auto;
  }

  .items {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
</style>
