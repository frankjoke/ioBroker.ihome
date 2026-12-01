<script lang="ts">
  import { untrack } from "svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import SourceOverrideModal from "#lib/components/overrides/SourceOverrideModal.svelte";
  import HistoryData from "./HistoryData.svelte";
  import StateGeneral from "./StateGeneral.svelte";
  import StateSparkline from "./StateSparkline.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { localizeName, splitReading } from "#lib/config/format.ts";
  import { normalizeStates } from "#lib/config/state-meta.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { applyRead } from "#lib/utils/transform.ts";
  import {
    defaultHistoryAdapter,
    historyCandidates as historyCandidatesFor,
    historyKeys as historyKeysOf,
  } from "#lib/config/state-settings.ts";
  import { addStateHistory } from "#lib/config/state-history.ts";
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
  import { getHistoryDerived } from "#lib/stores/history-derived.svelte.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import type { HistorySpec } from "#lib/types/device.ts";
  import type { SourceOverride } from "#lib/types/overrides.ts";
  import type { GlobalVariable } from "#lib/config/variables.ts";

  let {
    id,
    object,
    variables,
    ondelete,
  }: {
    id: string;
    object: any;
    variables: GlobalVariable[];
    ondelete?: (id: string) => void;
  } = $props();

  let openState = $state(true);
  let openOverrideId = $state<string | null>(null);
  let openHistoryKey = $state<string | null>(null);
  let deleting = $state(false);
  let deleteBusy = $state(false);

  const overrides = $derived(
    overridesForState(getOverrideRegistry(), id, variables),
  );
  const common = $derived((object?.common ?? {}) as Record<string, any>);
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
          states,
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
    openOverrideId = next.id;
    toast.success("Override saved.");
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
    toast.success("Override removed.");
  }
</script>

<div class="detail-body">
  <div class="title-row">
    <div>
      <h2>{localizeName(common.name) || id}</h2>
      <p class="mono text-muted">{id}</p>
    </div>
    <div class="title-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick={addOverride}
        >+ Override</button
      >
      {#if historyInstalled && hasUnusedHistory}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => void addHistory()}>+ History</button
        >
      {/if}
      <IconButton
        icon="delete"
        danger
        label={`Delete state ${id}`}
        onclick={() => (deleting = true)}
      />
    </div>
  </div>

  <div class="items">
    <!-- The broker object and its live value; the line opens the editor. -->
    <div class="item" class:open={openState}>
      <!-- The free line area is a mouse convenience; the name button is the keyboard control. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="item-line"
        onclick={(event) => onLineClick(event, () => (openState = !openState))}
      >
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
      </div>
      {#if openState}
        <div class="item-editor">
          {#key id}
            <StateGeneral
              {id}
              {object}
              {live}
              onchanged={() => toast.success("State settings saved.")}
            />
          {/key}
        </div>
      {/if}
    </div>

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
          <span class="badge">{override.kind}</span>
          <span class="reading mono">{overrideReading(override)}</span>
          {#if override.history}
            <StateSparkline
              stateId={stateIdFor(override.stateId, variables)}
              spec={override.history}
            />
          {/if}
        </div>
        {#if openOverrideId === override.id}
          <div class="item-editor">
            <SourceOverrideModal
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
        </div>
        <div class="item-editor">
          <SourceOverrideModal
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
        </div>
        {#if openHistoryKey === key}
          <div class="item-editor">
            {#key id}
              <HistoryData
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

  /* The live reading sits at the right end of a section line. */
  .reading {
    margin-left: auto;
    font-size: var(--body-sm);
  }

  .items {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
</style>
