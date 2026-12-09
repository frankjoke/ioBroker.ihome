<script lang="ts">
  import { onMount } from "svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import SettingsHead from "#lib/components/settings/SettingsHead.svelte";
  import MultiSelect from "#lib/components/common/MultiSelect.svelte";
  import type { LogicDef } from "#logic/types.ts";
  import type { LogicReading } from "#logic/engine.ts";
  import {
    commitLogics,
    getLogicDocument,
    logicBlocked,
    logicSaveFailed,
    logicsLoadKind,
  } from "#lib/stores/logics.svelte.ts";
  import LogicEditor from "#lib/components/logic/LogicEditor.svelte";
  import LogSheet from "#lib/components/logic/LogSheet.svelte";
  import TemplateInsert from "#lib/components/logic/TemplateInsert.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import NameModal from "#lib/components/common/NameModal.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { nextAfterRemoval } from "#lib/utils/list-selection.ts";
  import {
    renameMemoryRefs,
    renameLogicRefs,
  } from "#lib/config/logic-rename.ts";
  import { keepManaged } from "#lib/config/logic-managed.ts";
  import { validateLogicDocument } from "#logic/validate.ts";
  import type { Issue } from "#logic/validate.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { variableNameFor } from "#lib/config/variables.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { stateIdRef } from "#lib/components/common/state-id-menu.svelte.ts";
  import {
    roomList,
    roomsOf,
    functionsOf,
    enumLabelFromObject,
  } from "#lib/config/rooms.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { formatAge, formatValue, idWithName } from "#lib/config/format.ts";
  import {
    fetchPickerValues,
    getPickerValue,
  } from "#lib/picker-values.svelte.js";
  import { takeRequestedLogicConfig } from "#lib/pages.js";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import { LOGIC_GUIDE } from "#lib/config/page-guides.ts";

  let {
    kind,
    target = "",
    embedded = false,
  }: {
    kind: "machine" | "function";
    target?: string;
    embedded?: boolean;
  } = $props();

  const doc = $derived(getLogicDocument());
  let selectedId = $state<string | null>(null);
  let pendingDelete = $state<LogicDef | null>(null);
  let inserting = $state(false);
  /** The adapter log drawer, opened from the title line; remember it for both
   *  the Logic and Actions tabs. */
  let showLog = $state(readView("/logic")?.logOpen ?? false);

  $effect(() => {
    patchView("/logic", { logOpen: showLog });
    document.body.classList.toggle("log-open", showLog);
    return () => document.body.classList.remove("log-open");
  });
  /** Which new logic the name dialog is creating. */
  let pendingCreate = $state<"machine" | "action" | null>(null);
  /** Why the open row's name was rejected, if it was. */
  let nameError = $state("");
  /** The open editor, scrolled into view like the device list does. */
  let inlineForm: HTMLElement | undefined = $state();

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

  /** A template apply asks for its generated logic to be opened on arrival. */
  let requestedId = $state("");
  let restoreId = $state("");
  let wroteOpen = false;
  let skipAutoScroll = false;
  const savedLogic = readView("/logic");
  const view = $derived(kind);
  onMount(() => {
    requestedId = takeRequestedLogicConfig();
    if (!requestedId) restoreId = savedLogic?.openId ?? "";
  });
  $effect(() => {
    if (!restoreId) return;
    const logic = doc.logics.find((item) => item.id === restoreId);
    if (!logic) return;
    restoreId = "";
    skipAutoScroll = true;
    openLogic(logic);
  });
  $effect(() => {
    if (!wroteOpen && selectedId === null) return;
    wroteOpen = true;
    patchView("/logic", { openId: selectedId });
  });
  $effect(() => {
    patchView("/logic", { tab: view });
  });
  // A deep link (`?logic=`) opens that document, like a template apply does.
  let handledTarget = "";
  $effect(() => {
    if (!target || target === handledTarget) return;
    // The document loads asynchronously; retry until the logic is there.
    if (!doc.logics.length) return;
    const logic = doc.logics.find(
      (item) => item.id === target || item.name === target,
    );
    if (!logic) return;
    handledTarget = target;
    openLogic(logic);
  });

  $effect(() => {
    if (!requestedId) return;
    const logic = doc.logics.find((item) => item.id === requestedId);
    if (!logic) return;
    requestedId = "";
    openLogic(logic);
  });

  function uniqueId(base: string): string {
    const taken = doc.logics.map((logic) => logic.id);
    let id = base;
    let index = 2;
    while (taken.includes(id)) id = `${base}-${index++}`;
    return id;
  }

  /** Logic names are state/memory identifiers: no spaces, unique. */
  const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
  function nameProblem(name: string, exceptId?: string): string | null {
    if (!NAME_PATTERN.test(name)) {
      return "Use letters, digits, _ or - (no spaces).";
    }
    if (
      doc.logics.some((logic) => logic.id === name && logic.id !== exceptId)
    ) {
      return "That name is already used.";
    }
    return null;
  }

  function commit(logics: LogicDef[]): boolean {
    return commitLogics({ ...doc, logics });
  }

  function addMachine(name: string) {
    const logic: LogicDef = {
      id: name,
      name,
      kind: "machine",
      // A new logic starts disabled; enable it when its inputs/actions are ready.
      enabled: false,
      output: { scope: "memory", name },
      states: { Idle: {} },
    };
    if (commit([...doc.logics, logic])) select(logic);
  }

  function addAction(name: string) {
    const logic: LogicDef = {
      id: name,
      name,
      kind: "function",
      // A new action starts disabled; enable it when it is ready.
      enabled: false,
      // Most actions react to several inputs and decide per $input; start
      // there, with Expression one tab away for a single formula.
      mode: "statements",
      output: { scope: "memory", name },
      expr: { code: "noop()" },
    };
    if (commit([...doc.logics, logic])) select(logic);
  }

  function duplicate(logic: LogicDef) {
    // Duplicating a copy continues the numbering: X-copy → X-copy-2, never
    // X-copy-copy, and never the same id twice.
    const base = logic.id.replace(/-copy(?:-\d+)?$/, "");
    const id = uniqueId(`${base}-copy`);
    const copy = $state.snapshot(logic) as LogicDef;
    copy.id = id;
    copy.name = id;
    // A backup/copy must not run alongside its original until it is intended,
    // and it is the user's, even when the original is plugin-managed.
    copy.enabled = false;
    delete copy.managed;
    if (copy.output?.scope === "memory" && copy.output.name === logic.id) {
      copy.output.name = id;
    }
    if (commit([...doc.logics, copy])) select(copy);
  }

  function update(next: LogicDef) {
    commit(doc.logics.map((logic) => (logic.id === next.id ? next : logic)));
  }

  function toggle(logic: LogicDef, enabled: boolean) {
    update({ ...logic, enabled });
  }

  function confirmDelete() {
    const removed = pendingDelete;
    pendingDelete = null;
    if (!removed) return;
    const neighbor = nextAfterRemoval(
      shownLogics,
      removed.id,
      (logic) => logic.id,
    );
    commit(doc.logics.filter((logic) => logic.id !== removed.id));
    if (selectedId === removed.id) {
      if (neighbor) openLogic(neighbor);
      else {
        selectedId = null;
        draft = null;
      }
    }
  }

  /** The row being edited: edits happen on a copy, so the adapter only sees them
   *  on Save (the same draft model as the tile editor). */
  let draft = $state<LogicDef | null>(null);
  let askClose = $state(false);
  /** The row the user picked while the draft was dirty. */
  let pendingSelect = $state<LogicDef | null>(null);

  let search = $state("");
  let roomFilter = $state("");
  let functionFilter = $state("");
  let sortDir = $state<"asc" | "desc">("asc");

  function startCreate(next: "machine" | "action") {
    pendingCreate = next;
  }

  const roomOptions = $derived(
    roomList(ioBroker.enums).map((r) => ({
      value: r.id,
      label: r.label,
      icon: r.icon,
    })),
  );
  const functionOptions = $derived(
    (((ioBroker.enums as any)?.getList("functions") as any[]) ?? []).map(
      (e: any) => ({ value: e._id, label: enumLabelFromObject(e) }),
    ),
  );

  /** A logic's organisation: its own override per part, else the output state's. */
  function logicEnums(logic: LogicDef): string[] {
    const own = logic.enums ?? [];
    const stateId =
      logic.output?.scope === "state" && logic.output.ref
        ? stateIdFor(logic.output.ref, getVariables())
        : undefined;
    const rooms = own.some((e) => e.startsWith("enum.rooms."))
      ? own.filter((e) => e.startsWith("enum.rooms."))
      : stateId
        ? roomsOf(ioBroker.enums, stateId)
        : [];
    const functions = own.some((e) => e.startsWith("enum.functions."))
      ? own.filter((e) => e.startsWith("enum.functions."))
      : stateId
        ? functionsOf(ioBroker.enums, stateId)
        : [];
    return [...rooms, ...functions];
  }

  const shownLogics = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return doc.logics
      .filter((logic) => {
        if (q && !logic.name.toLowerCase().includes(q)) return false;
        if (logic.kind !== view) return false;
        if (roomFilter || functionFilter) {
          const enums = logicEnums(logic);
          if (roomFilter && !enums.includes(roomFilter)) return false;
          if (functionFilter && !enums.includes(functionFilter)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const order = a.name.localeCompare(b.name);
        return sortDir === "asc" ? order : -order;
      });
  });

  const selectedLogic = $derived(
    doc.logics.find((logic) => logic.id === selectedId) ?? null,
  );
  const dirty = $derived(
    !!draft &&
      !!selectedLogic &&
      JSON.stringify(draft) !== JSON.stringify(selectedLogic),
  );
  const issues = $derived.by((): Issue[] => {
    const current = draft;
    if (!current) return [];
    // Validate against the whole document: a `$logic.<id>` or a local event
    // naming another logic must see that logic, not just this draft.
    const logs = doc.logics.map((logic) =>
      logic.id === current.id ? current : logic,
    );
    if (!logs.some((logic) => logic.id === current.id)) logs.push(current);
    return validateLogicDocument({ version: 3, logics: logs }).filter(
      (issue) => issue.logicId === current.id,
    );
  });
  const canSave = $derived(
    dirty && !nameError && !issues.some((issue) => issue.severity === "error"),
  );

  /** The row's name opens it; clicking another row asks first when the draft is
   *  dirty, so an edit is never dropped silently. */
  function select(logic: LogicDef) {
    if (dirty) {
      pendingSelect = logic;
      askClose = true;
      return;
    }
    openLogic(logic);
  }

  function openLogic(logic: LogicDef) {
    const stored = doc.logics.find((item) => item.id === logic.id) ?? logic;
    selectedId = stored.id;
    draft = $state.snapshot(stored) as LogicDef;
    askClose = false;
    pendingSelect = null;
    nameError = "";
  }

  function patch(update: Partial<LogicDef>) {
    if (draft) draft = { ...draft, ...update } as LogicDef;
  }

  /** A state id that a global variable stands for becomes the variable's name,
   *  so changing the variable later changes every logic that uses it. */
  function normalizeRefs(logic: LogicDef): LogicDef {
    const vars = getVariables();
    const toName = (ref: string) => variableNameFor(ref, vars);
    const inputs = Object.fromEntries(
      Object.entries(logic.inputs ?? {}).map(([name, input]) => {
        if (input.from.type !== "state") return [name, input];
        return [
          name,
          {
            ...input,
            from: {
              ...input.from,
              ref: toName(input.from.ref),
              refs: (input.from.refs ?? []).map(toName),
            },
          },
        ];
      }),
    ) as LogicDef["inputs"];
    const output =
      logic.output?.scope === "state"
        ? { ...logic.output, ref: toName(logic.output.ref) }
        : logic.output;
    return { ...logic, inputs, output } as LogicDef;
  }

  /** The name is the id (a state/memory identifier), so one edit renames both.
   *  Spaces and duplicates are refused; the caller resets its input. */
  function renameLogic(raw: string): boolean {
    if (!draft) return false;
    const name = raw.trim();
    const problem = nameProblem(name, draft.id);
    if (problem) {
      nameError = problem;
      return false;
    }
    nameError = "";
    const oldId = draft.id;
    const followsId =
      draft.output?.scope === "memory" &&
      (draft.output.name ?? oldId) === oldId;
    draft = (
      followsId
        ? { ...draft, id: name, name, output: { ...draft.output, name } }
        : { ...draft, id: name, name }
    ) as LogicDef;
    return true;
  }

  /** Ctrl/Cmd+S mirrors the Save button; leave the browser's dialog alone
   *  when no editor is open. */
  function saveShortcut(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
      return;
    }
    if (event.key.toLowerCase() !== "s") return;
    if (!selectedLogic || document.querySelector('[role="dialog"]')) return;
    event.preventDefault();
    if (canSave) save();
  }

  function save() {
    if (!canSave || !draft) return;
    const next = keepManaged(normalizeRefs(draft), selectedLogic);
    const old = selectedLogic;
    if (old && old.id !== next.id) {
      const problem = nameProblem(next.id, old.id);
      if (problem) {
        nameError = problem;
        return;
      }
    }
    const oldMemory =
      old?.output?.scope === "memory" ? (old.output.name ?? old.id) : undefined;
    const newMemory =
      next.output?.scope === "memory"
        ? (next.output.name ?? next.id)
        : undefined;
    const memoryRenamed = !!(oldMemory && newMemory && oldMemory !== newMemory);
    const idRenamed = !!old && old.id !== next.id;
    // Even the renamed logic may read its own old memory name or listen to an
    // old `$logic.<id>`.
    let saved = memoryRenamed
      ? renameMemoryRefs(next, oldMemory!, newMemory!)
      : next;
    if (idRenamed) saved = renameLogicRefs(saved, old!.id, next.id);
    if (idRenamed) {
      // A rename is document-wide: the logic takes the new id, and every
      // memory reference and `$logic.<old>` trigger follows.
      const logs = doc.logics.map((logic) => {
        if (logic.id === old!.id) return saved;
        let item = memoryRenamed
          ? renameMemoryRefs(logic, oldMemory!, newMemory!)
          : logic;
        if (idRenamed) item = renameLogicRefs(item, old!.id, next.id);
        return item;
      });
      if (!commit(logs)) return;
    } else {
      update(saved);
    }
    draft = $state.snapshot(saved) as LogicDef;
    selectedId = saved.id;
  }

  function closeEditor() {
    if (dirty) {
      askClose = true;
      return;
    }
    selectedId = null;
    draft = null;
  }

  /** The whole line opens/closes its item — except the actions and any control
   *  (the name input while open, the checkboxes). */
  function onLineClick(event: MouseEvent, logic: LogicDef) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    if (selectedId === logic.id) closeEditor();
    else select(logic);
  }

  // The adapter publishes each logic's live readout as `info.logic`; the list
  // polls it (a subscribed state would need a per-logic subscription plan).
  // 5s is enough for the ago text and avoids redrawing the list every 2s.
  const LOGIC_STATE = `${ioBroker.namespace}.info.logic`;
  const READINGS_MS = 5000;
  let readings = $state<Record<string, LogicReading>>({});
  let readingBusy = false;

  async function fetchReadings(): Promise<void> {
    if (readingBusy) return;
    readingBusy = true;
    try {
      const state = await ioBroker.getState(LOGIC_STATE, true);
      const raw = state?.val;
      const page = typeof raw === "string" && raw ? JSON.parse(raw) : null;
      if (page && typeof page.logics === "object") readings = page.logics;
    } catch {
      // No feed (older adapter): the list just shows no reading.
    } finally {
      readingBusy = false;
    }
  }

  onMount(() => {
    const tick = () => {
      void fetchReadings();
      void fetchPickerValues(outputStateIds());
    };
    tick();
    const timer = setInterval(tick, READINGS_MS);
    return () => clearInterval(timer);
  });

  /** While the row is open these edit the draft; closed, they write at once. */
  function setEnabled(logic: LogicDef, enabled: boolean) {
    if (selectedId === logic.id) patch({ enabled });
    else toggle(logic, enabled);
  }

  function setLog(logic: LogicDef, log: boolean) {
    if (selectedId === logic.id) patch({ log: log || undefined });
    else update({ ...logic, log: log || undefined });
  }

  /** The output state behind a logic, when it has one (memory has none). */
  function outputStateId(logic: LogicDef): string | null {
    const output = logic.output;
    if (output?.scope === "logic") {
      return `${ioBroker.namespace}.Logic.${logic.id}`;
    }
    if (output?.scope === "state" && output.ref) {
      return stateIdFor(output.ref, getVariables());
    }
    return null;
  }

  /** The output states the age column reads. */
  function outputStateIds(): string[] {
    const ids: string[] = [];
    for (const logic of doc.logics) {
      const id = outputStateId(logic);
      if (id) ids.push(id);
    }
    return ids;
  }

  /** The machine's state or the action's value, with its unit when it has one. */
  function readingText(logic: LogicDef): string {
    if (logic.enabled === false) return "";
    const reading = readings[logic.id];
    if (!reading) return "";
    if (logic.kind === "machine") return reading.state ?? "";
    if (reading.value === undefined) return "";
    const output = logic.output;
    let unit = "";
    let role: string | undefined;
    if (output?.scope === "logic" && output.type === "number") {
      unit = output.unit ?? "";
      role = output.role;
    } else if (output?.scope === "state" && output.type === "number") {
      const id = stateIdFor(output.ref, getVariables());
      const common = ioBroker.objects.get(id)?.common;
      unit = String(common?.unit ?? "");
      role = common?.role;
    }
    return formatValue(reading.value, unit, role);
  }

  /** A string/complex reading gets a textarea; numbers and booleans a field. */
  function readingIsText(logic: LogicDef, reading: string): boolean {
    if (logic.kind === "machine") return false;
    const output = logic.output;
    if (output?.scope === "logic") {
      return (
        output.type === "string" ||
        output.type === "object" ||
        output.type === "mixed"
      );
    }
    if (output?.scope === "state") {
      const common = ioBroker.objects.get(
        stateIdFor(output.ref, getVariables()),
      )?.common;
      const type = String(common?.type ?? "");
      if (
        type === "string" ||
        type === "object" ||
        type === "mixed" ||
        type === "json"
      ) {
        return true;
      }
      if (common?.role === "json" || common?.role === "text.json") return true;
    }
    return reading.includes("\n") || reading.length > 80;
  }

  /** How long ago the machine state or function output last changed. */
  function agoText(logic: LogicDef): string {
    if (logic.enabled === false) return "";
    const id = outputStateId(logic);
    const readingTs = readings[logic.id]?.ts;
    // A machine's row shows its state name. Its output can stay true across
    // states (e.g. OnLightOff → OnBewegung), so use the engine's transition
    // time rather than the output state's unchanged timestamp.
    const ts =
      logic.kind === "machine"
        ? (readingTs ?? (id ? getPickerValue(id)?.ts : undefined))
        : id
          ? getPickerValue(id)?.ts
          : readingTs;
    if (typeof ts !== "number") return "";
    const age = formatAge(ts);
    return age === "now" ? "just now" : `${age} ago`;
  }

  function outputLabel(logic: LogicDef): string {
    const output = logic.output;
    if (!output) return `memory: ${logic.id}`;
    if (output.scope === "memory") return `memory: ${output.name ?? logic.id}`;
    if (output.scope === "logic") return `Logic.${logic.id}`;
    const id = outputTargetId(logic);
    if (!id) return output.ref || "(no state)";
    const ref = output.ref || id;
    const label = idWithName(id, ioBroker.objects.get(id));
    // A variable keeps its short name; a raw state is just the id.
    return ref === id ? label : `${ref} · ${label}`;
  }

  function outputTargetId(logic: LogicDef): string {
    const output = logic.output;
    if (!output) return "";
    if (output.scope === "logic")
      return `${ioBroker.namespace}.Logic.${logic.id}`;
    if (output.scope === "state" && output.ref)
      return stateIdFor(output.ref, getVariables());
    return "";
  }
</script>

<svelte:window onkeydown={saveShortcut} />

<div class="logic-page">
  <SettingsHead
    icon={view === "machine" ? "account_tree" : "calculate"}
    title={view === "machine" ? "Logic" : "Actions"}
    help={LOGIC_GUIDE}
  >
    {#snippet actions()}
      <label class="check" title="Show the adapter log">
        <input type="checkbox" bind:checked={showLog} />
        Show log
      </label>
      <button
        type="button"
        class="btn btn-sm"
        onclick={() => (inserting = true)}
      >
        <span class="material-symbols-outlined">dashboard_customize</span>
        From template
      </button>
      {#if view === "machine"}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => startCreate("machine")}
        >
          + Logic
        </button>
      {:else}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => startCreate("action")}
        >
          + Action
        </button>
      {/if}
    {/snippet}
  </SettingsHead>

  {#if logicsLoadKind() === "unreadable"}
    <p class="text-danger hint">
      The stored logic document is unreadable — nothing can be saved until it is
      repaired.
    </p>
  {:else if logicsLoadKind() === "pending"}
    <p class="text-muted hint">Loading the logic document…</p>
  {/if}

  {#if doc.logics.length === 0}
    <div class="card empty-state">
      <p class="text-muted">No logics yet — use From template or add one.</p>
    </div>
  {:else}
    <div class="filter-block">
      <span class="label-mono">Filters</span>
      <div class="filter-bar">
        <div class="search-sort">
          <input
            type="search"
            placeholder="Search logic…"
            bind:value={search}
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
        <MultiSelect
          options={roomOptions}
          selected={roomFilter ? [roomFilter] : []}
          enums={ioBroker.enums}
          multiple={false}
          placeholder="All rooms"
          onChange={(ids) => (roomFilter = ids[0] ?? "")}
        />
        <MultiSelect
          options={functionOptions}
          selected={functionFilter ? [functionFilter] : []}
          enums={ioBroker.enums}
          multiple={false}
          placeholder="All functions"
          onChange={(ids) => (functionFilter = ids[0] ?? "")}
        />
      </div>
    </div>

    {#if shownLogics.length === 0}
      <div class="card empty-state">
        <p class="text-muted">No logics match the filters.</p>
      </div>
    {/if}

    <div class="logic-list">
      {#each shownLogics as logic (logic.id)}
        {@const open = selectedId === logic.id}
        {@const reading = readingText(logic)}
        {@const multiline = readingIsText(logic, reading)}
        {@const ago = agoText(logic)}
        {@const description =
          open && draft ? draft.description : logic.description}
        <div class="item" class:open>
          <!-- The free line area is a mouse convenience: keyboard users open/close
               with the name button and close with the ×. -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={(e) => onLineClick(e, logic)}>
            <span
              class="kind text-muted"
              role="img"
              aria-label={logic.kind === "machine" ? "Logic" : "Action"}
              title={logic.kind === "machine" ? "Logic" : "Action"}
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >{logic.kind === "machine" ? "account_tree" : "calculate"}</span
              >
            </span>
            {#if open && draft}
              <input
                class="name-input"
                value={draft.name}
                aria-label="Logic name"
                oninput={(e) => renameLogic(e.currentTarget.value)}
              />
            {:else}
              <button type="button" class="name" onclick={() => select(logic)}>
                {logic.name}
              </button>
            {/if}
            <span
              class="mono hint text-muted"
              title={outputTargetId(logic) || outputLabel(logic)}
              use:stateIdRef={outputTargetId(logic)}>{outputLabel(logic)}</span
            >
            {#if logic.managed}
              <span
                class="badge"
                title={`Managed by ${logic.managed.plugin} v${logic.managed.version}`}
              >
                {logic.managed.plugin}
              </span>
            {/if}
            {#if reading}
              <span class="reading mono">{reading}</span>
            {/if}
            {#if ago}
              <span class="updated text-muted">
                <span class="material-symbols-outlined" aria-hidden="true"
                  >schedule</span
                >{ago}</span
              >
            {/if}
            {#if description}
              <span class="description text-muted" title={description}
                >{description}</span
              >
            {/if}
            <span class="item-actions">
              <label class="check">
                <input
                  type="checkbox"
                  checked={open && draft
                    ? draft.enabled !== false
                    : logic.enabled !== false}
                  onchange={(e) => setEnabled(logic, e.currentTarget.checked)}
                />
                <span>enabled</span>
              </label>
              <label class="check" title="Log state changes to the adapter log">
                <input
                  type="checkbox"
                  checked={open && draft
                    ? draft.log === true
                    : logic.log === true}
                  onchange={(e) => setLog(logic, e.currentTarget.checked)}
                />
                <span>log</span>
              </label>
              {#if open}
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={!canSave}
                  title="Save (Ctrl+S)"
                  onclick={save}>Save</button
                >
              {/if}
              <IconButton
                icon="content_copy"
                label={`Duplicate ${logic.name}`}
                title="Duplicate"
                onclick={() => duplicate(logic)}
              />
              <IconButton
                icon="delete"
                danger
                label={`Delete ${logic.name}`}
                onclick={() => (pendingDelete = logic)}
              />
            </span>
          </div>
          {#if open && nameError}
            <p class="text-danger hint">{nameError}</p>
          {/if}
          {#if open && draft}
            <div class="item-editor" bind:this={inlineForm}>
              {#if logic.managed}
                <p class="hint text-muted managed-hint">
                  Managed by plugin <span class="mono"
                    >{logic.managed.plugin}</span
                  >
                  · v{logic.managed.version}. The plugin lifecycle controls
                  <em>enabled</em>.
                </p>
              {/if}
              <LogicEditor
                bind:draft
                {issues}
                logics={doc.logics}
                {dirty}
                reading={reading ?? ""}
                {multiline}
              />
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if logicBlocked()}
    <p class="text-danger hint">
      Not saved yet — fix the errors above. The adapter keeps the last valid
      version.
    </p>
  {:else if logicSaveFailed()}
    <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
  {/if}
</div>

{#if pendingCreate}
  <NameModal
    title={pendingCreate === "machine" ? "New logic" : "New action"}
    confirmLabel="Create"
    validate={(name) => nameProblem(name)}
    onSubmit={(name) => {
      const kind = pendingCreate;
      pendingCreate = null;
      if (kind === "machine") addMachine(name);
      else addAction(name);
    }}
    onCancel={() => (pendingCreate = null)}
  />
{/if}

{#if inserting}
  <TemplateInsert
    taken={doc.logics.map((logic) => logic.id)}
    onInsert={(logic) => {
      if (commit([...doc.logics, logic])) select(logic);
    }}
    onClose={() => (inserting = false)}
  />
{/if}

{#if askClose}
  <ConfirmModal
    title="Discard unsaved changes?"
    confirmLabel="Discard"
    cancelLabel="Keep editing"
    onConfirm={() => {
      askClose = false;
      const next = pendingSelect;
      pendingSelect = null;
      if (next) openLogic(next);
      else {
        selectedId = null;
        draft = null;
      }
    }}
    onCancel={() => {
      askClose = false;
      pendingSelect = null;
    }}
  />
{/if}

{#if pendingDelete}
  <ConfirmModal
    title={deleteTitle("logic", pendingDelete.name)}
    confirmLabel="Delete"
    onConfirm={confirmDelete}
    onCancel={() => (pendingDelete = null)}
  />
{/if}

{#if showLog}
  <LogSheet {embedded} onClose={() => (showLog = false)} />
{/if}

<style>
  .logic-page {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    max-width: 860px;
    /* Centered in the page — and, with the drawer open, in the leftover. */
    margin: 0 auto;
    /* Only the list scrolls; the page header and filters stay put. */
    height: calc(100vh - 4.5rem);
    height: calc(100dvh - 4.5rem);
    min-height: 0;
  }

  .filter-block {
    flex: 0 0 auto;
  }

  /* A long list/editor scrolls the item line out of view; keep the open item's
     header (name, Save, enabled) at the top of the list. */
  .item.open > .item-line {
    position: sticky;
    top: 0;
    z-index: 15;
    margin: -0.25rem -0.5rem 0;
    padding: 0.25rem 0.5rem;
    border-radius: var(--border-radius-sm, 6px) var(--border-radius-sm, 6px) 0 0;
    background: var(--row-hover);
    box-shadow: 0 1px 0 var(--border-color);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: var(--label-mono-size);
    white-space: nowrap;
  }

  .hint {
    font-size: var(--body-sm);
  }

  .filter-block {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .filter-bar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 10rem 10rem;
    gap: 0.5rem;
  }

  .search-sort {
    display: flex;
    gap: 0.5rem;
    min-width: 0;
  }

  .search-sort > input[type="search"] {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0.35rem;
  }

  .search-sort .btn {
    flex: 0 0 auto;
  }

  @media (max-width: 640px) {
    .filter-bar {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .search-sort {
      grid-column: 1 / -1;
    }
  }

  .logic-list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 0.25rem;
    min-height: 0;
    overflow-y: auto;
  }

  .updated {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    font-size: var(--body-sm);
  }

  .updated .material-symbols-outlined {
    font-size: 1em;
  }

  .kind {
    display: inline-flex;
  }

  .kind .material-symbols-outlined {
    font-size: 18px;
  }

  /* The reading is the row's answer; the name, the output and the age are context.
     A JSON output can be huge, so the row keeps one clipped line. */
  .reading {
    font-weight: 500;
    min-width: 0;
    max-width: 18rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The description starts after the row's readings and stays one clipped line. */
  .description {
    flex: 0 1 14rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--body-sm);
  }

  /* The opened logic keeps the same value selectable and scrollable. */

  /* "Logic" is short, so the buttons share its line and wrap one by one at their
     own width — the title never drops to a line of its own and no button stretches. */
</style>
