<script lang="ts">
  import type {
    Init,
    LogicDef,
    MachineLogic,
    OnRow,
    Operator,
    StateDef,
  } from "#logic/types.ts";
  import CodeField from "./CodeField.svelte";
  import RowActions from "./RowActions.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { renameStateRefs } from "#lib/config/logic-rename.ts";

  let {
    logic,
    logics = [],
    onchange,
  }: {
    logic: MachineLogic;
    /** Every logic in the document: their outputs are event sources (D29). */
    logics?: LogicDef[];
    onchange: (logic: MachineLogic) => void;
  } = $props();

  const stateNames = $derived(Object.keys(logic.states));
  const ROW_IF_PLACEHOLDER = 'get("motion") === true';
  const INIT_STATE_PLACEHOLDER = 'get("mode") === "auto" ? "Auto" : "Manual"';
  /** The other logics, as `$logic.<id>` event sources. */
  const sourceLogics = $derived(
    logics
      .filter((other) => other.id !== logic.id)
      .map((other) => ({ id: other.id, name: other.name || other.id })),
  );
  /** Global state variables: they change, so they are event sources (D30). */
  const globalVariables = $derived(
    getVariables()
      .filter((variable) => variable.kind === "state")
      .map((variable) => ({ name: variable.name, type: variable.type })),
  );
  /** Every input can trigger a row: a change runs the machine, the row names it. */
  const eventInputs = $derived(Object.keys(logic.inputs ?? {}));

  /** One state and one event row open at a time, like the slot lists. */
  let openState = $state<string | null>(null);
  let openRow = $state<number | null>(null);
  /** Enter/exit share one row; this opens their common code fold-out. */
  let hooksOpen = $state(false);

  /** The Options strip: what the machine does on start, and the shared rows. */
  const optionTabs = $derived([
    {
      id: "states",
      label: `States (${stateNames.length})`,
      hint: "The machine's states: their events, timeout and enter/exit blocks.",
    },
    {
      id: "init",
      label: "$init",
      hint: "What the machine does on start: its init state, or the current output value.",
    },
    {
      id: "all",
      label: `$all (${logic.all?.on?.length ?? 0})`,
      hint: "Rows appended after every state's own rows.",
    },
  ]);

  let openOption = $state<"states" | "init" | "all" | null>("states");
  /** Nothing disappears from the document without a confirmation. */
  let pendingDelete = $state<
    | { kind: "state"; name: string }
    | { kind: "event"; state: string; index: number }
    | null
  >(null);

  const init = $derived<Init>(logic.init ?? {});

  function patchInit(update: Partial<Init>) {
    const next: Init = { ...(logic.init ?? {}), ...update };
    for (const key of Object.keys(next) as (keyof Init)[]) {
      if (next[key] === undefined) delete next[key];
    }
    patch({ init: Object.keys(next).length > 0 ? next : undefined });
  }

  function patch(update: Partial<MachineLogic>) {
    onchange({ ...logic, ...update });
  }

  function stateOf(name: string): StateDef {
    return name === "$all" ? (logic.all ?? {}) : (logic.states[name] ?? {});
  }

  function updateState(name: string, state: StateDef) {
    if (name === "$all") {
      patch({ all: { on: state.on ?? [] } });
      return;
    }
    patch({ states: { ...logic.states, [name]: state } });
  }

  function onEventLineClick(event: MouseEvent, index: number) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    openRow = openRow === index ? null : index;
  }

  function toggleState(name: string) {
    openState = openState === name ? null : name;
    openRow = null;
    hooksOpen = false;
  }

  /** The enter/exit row toggles like any list item; Timeout has no fold-out. */
  function toggleHooks() {
    hooksOpen = !hooksOpen;
  }

  function onHooksLineClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    toggleHooks();
  }

  /** One line of content info for the shared enter/exit row. */
  function hookLines(code: string | undefined): string {
    const text = String(code ?? "").trim();
    if (!text) return "not set";
    const lines = text.split("\n").length;
    return `${lines} line${lines === 1 ? "" : "s"}`;
  }

  function hookSummary(
    enter: string | undefined,
    exit: string | undefined,
  ): string {
    return `Enter ${hookLines(enter)} · Exit ${hookLines(exit)}`;
  }

  /** The whole state line opens it, except its actions and controls. */
  function onLineClick(event: MouseEvent, name: string) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    toggleState(name);
  }

  function addState() {
    openOption = "states";
    let index = stateNames.length + 1;
    let name = `State${index}`;
    while (name in logic.states) name = `State${++index}`;
    patch({ states: { ...logic.states, [name]: {} } });
    openState = name;
    openRow = null;
  }

  function removeState(name: string) {
    if (name === "$all" || stateNames.length <= 1) return;
    const fallback = stateNames.find((key) => key !== name) as string;
    const rewritten = renameStateRefs(logic, name, fallback) as MachineLogic;
    delete rewritten.states[name];
    onchange(rewritten);
    if (openState === name) {
      openState = null;
      openRow = null;
    }
  }

  /** Reordering changes the index a number output writes, so it is a first
   *  class action. The current start state is pinned first, otherwise moving a
   *  state to the top would silently make it the start. */
  function moveState(name: string, delta: number) {
    if (name === "$all") return;
    const from = stateNames.indexOf(name);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= stateNames.length) return;
    const start = logic.start ?? stateNames[0];
    const entries = Object.entries(logic.states);
    const [entry] = entries.splice(from, 1);
    entries.splice(to, 0, entry);
    const states: Record<string, StateDef> = {};
    for (const [key, value] of entries) states[key] = value;
    patch({ states, start });
  }

  function renameState(oldName: string, rawName: string) {
    if (oldName === "$all") return;
    const name = rawName.trim();
    if (!name || name.startsWith("$")) return;
    if (name !== oldName && name in logic.states) return;
    const states: Record<string, StateDef> = {};
    for (const [key, state] of Object.entries(logic.states)) {
      states[key === oldName ? name : key] = state;
    }
    onchange(
      renameStateRefs({ ...logic, states }, oldName, name) as MachineLogic,
    );
    if (openState === oldName) openState = name;
  }

  function updateRow(stateName: string, index: number, row: OnRow) {
    const state = stateOf(stateName);
    const on = [...(state.on ?? [])];
    on[index] = row;
    updateState(stateName, { ...state, on });
  }

  function removeRow(stateName: string, index: number) {
    const state = stateOf(stateName);
    updateState(stateName, {
      ...state,
      on: (state.on ?? []).filter((_, i) => i !== index),
    });
    if (openRow === index) openRow = null;
  }

  /** Row order is the match order, so the arrows move the row itself. */
  function moveRow(stateName: string, from: number, to: number) {
    const state = stateOf(stateName);
    const on = [...(state.on ?? [])];
    if (to < 0 || to >= on.length) return;
    const [row] = on.splice(from, 1);
    on.splice(to, 0, row);
    updateState(stateName, { ...state, on });
    if (openRow === from) openRow = to;
    else if (openRow === to) openRow = from;
  }

  /** The event's value type, so the condition offers only what fits it (D23). */
  function conditionKind(row: OnRow): "boolean" | "number" | "string" | "any" {
    if (row.on === "$init") return "boolean";
    if (row.on === "$start") return "number";
    if (row.on.startsWith("$var.")) {
      const variable = getVariables().find(
        (item) =>
          item.kind === "state" && item.name === row.on.slice("$var.".length),
      );
      const type = variable?.type;
      return type === "boolean" || type === "number" || type === "string"
        ? type
        : "any";
    }
    if (row.on.startsWith("$logic.")) {
      const source = logics.find(
        (other) => other.id === row.on.slice("$logic.".length),
      );
      if (!source?.output) return "any";
      if (source.output.scope === "memory") {
        return source.kind === "machine" ? "string" : "any";
      }
      const type = source.output.type;
      return type === "boolean" || type === "number" || type === "string"
        ? type
        : "any";
    }
    if (row.on === "$self") {
      const output = logic.output;
      if (!output || output.scope === "memory") return "any";
      const type = output.type;
      return type === "boolean" || type === "number" || type === "string"
        ? type
        : "any";
    }
    const input = logic.inputs?.[row.on];
    if (!input || input.from.type !== "state") return "any";
    const variables = getVariables();
    for (const ref of [input.from.ref, ...(input.from.refs ?? [])]) {
      if (!ref) continue;
      const type = ioBroker.objects.get(stateIdFor(ref, variables))?.common
        ?.type;
      if (type === "boolean" || type === "number" || type === "string") {
        return type;
      }
    }
    return "any";
  }

  /** A timer input ticks without a value, edge or ack to filter. */
  function isTimerInput(name: string): boolean {
    return logic.inputs?.[name]?.from.type === "timer";
  }

  function isTimerRow(row: OnRow): boolean {
    return isTimerInput(row.on);
  }

  /** The comparisons; on a string they read both sides as numbers. */
  const COMPARE_OPS = [
    { op: "eq", label: "=" },
    { op: "ne", label: "≠" },
    { op: "gt", label: ">" },
    { op: "gte", label: "≥" },
    { op: "lt", label: "<" },
    { op: "lte", label: "≤" },
  ];
  /** Text conditions compare as glob patterns; `*` matches anything. */
  const TEXT_OPS = [
    { op: "startsWith", label: "starts with" },
    { op: "endsWith", label: "ends with" },
    { op: "includes", label: "includes" },
    { op: "notIncludes", label: "does not include" },
  ];
  function opsFor(kind: "boolean" | "number" | "string" | "any") {
    if (kind === "number") return COMPARE_OPS;
    return [...COMPARE_OPS, ...TEXT_OPS];
  }

  /** A boolean condition is just true / false, not "= true". */
  function setBoolCondition(row: OnRow, raw: string) {
    return raw === ""
      ? undefined
      : { op: "eq" as const, value: raw === "true" };
  }

  function addRow(stateName: string) {
    const state = stateOf(stateName);
    const on = [...(state.on ?? [])];
    const first = eventInputs[0] ?? "$init";
    on.push(isTimerInput(first) ? { on: first } : { on: first, edge: "any" });
    updateState(stateName, { ...state, on });
    openRow = on.length - 1;
  }

  function parseValue(raw: string): string | number | boolean {
    if (raw === "true") return true;
    if (raw === "false") return false;
    const number = Number(raw);
    return raw.trim() !== "" && Number.isFinite(number) ? number : raw;
  }

  function eventName(state: string, index: number): string {
    return stateOf(state).on?.[index]?.on ?? `event ${index + 1}`;
  }

  /** The event source, shown prominently on the row line. */
  function rowHead(row: OnRow): string {
    return `on ${row.on}`;
  }

  /** Everything after the event name: condition, edge, type, flags. */
  function rowSummary(row: OnRow): string {
    const parts: string[] = [];
    const timer = isTimerRow(row);
    if (row.is && !timer) {
      const value =
        row.is.value === undefined ? "" : ` ${String(row.is.value)}`;
      parts.push(`${row.is.op}${value}`);
    }
    if (row.edge && row.edge !== "change" && !timer) parts.push(row.edge);
    if (row.source && row.source !== "external" && !timer)
      parts.push(`source ${row.source}`);
    if (row.if) parts.push("if …");
    if (row.log?.level) parts.push(`log ${row.log.level}`);
    if ((row.mode ?? "goto") === "function") {
      if (row.do?.code.trim()) parts.push("function");
    } else if (row.goto) parts.push(`→ ${row.goto}`);
    if (row.continue) parts.push("continue");
    return parts.join(" · ");
  }
</script>

{#snippet eventList(name: string, state: StateDef)}
  <div class="events section-panel">
    <div class="events-head">
      <span class="label-mono">Events ({state.on?.length ?? 0})</span>
      <span class="add-slot">
        <button
          type="button"
          class="btn btn-sm"
          aria-label={`Add event to ${name}`}
          title="Add event"
          onclick={() => addRow(name)}
        >
          <span class="material-symbols-outlined">add</span> Event
        </button>
      </span>
    </div>

    {#each state.on ?? [] as row, index (index)}
      {@const eventOpen = openRow === index}
      <div class="item" class:open={eventOpen}>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => onEventLineClick(e, index)}>
          <span class="event-name mono">{rowHead(row)}</span>
          {#if rowSummary(row)}
            <span class="event-summary mono">{rowSummary(row)}</span>
          {/if}
          <label class="line-flag push-right" title="Log this event">
            <span class="label-mono">log</span>
            <select
              aria-label={`Log level of event ${index + 1} in ${name}`}
              value={row.log?.level ?? ""}
              onchange={(e) => {
                const level = e.currentTarget.value as "" | "info" | "warn";
                const text = row.log?.text ?? "";
                updateRow(name, index, {
                  ...row,
                  log: level ? { text, level } : text ? { text } : undefined,
                });
              }}
            >
              <option value="">—</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
            </select>
          </label>
          <label class="line-flag" title="Continue to the next row">
            <span>continue</span>
            <input
              type="checkbox"
              checked={row.continue === true}
              onchange={(e) => {
                const checked = e.currentTarget.checked;
                updateRow(name, index, {
                  ...row,
                  continue: checked || undefined,
                  mode: checked ? "function" : row.mode,
                });
              }}
            />
          </label>
          <span class="item-actions">
            <IconButton
              icon="arrow_upward"
              label={`Move event ${index + 1} of ${name} up`}
              title="Move up"
              disabled={index === 0}
              onclick={() => moveRow(name, index, index - 1)}
            />
            <IconButton
              icon="arrow_downward"
              label={`Move event ${index + 1} of ${name} down`}
              title="Move down"
              disabled={index === (state.on?.length ?? 0) - 1}
              onclick={() => moveRow(name, index, index + 1)}
            />
            <IconButton
              icon="delete"
              danger
              label={`Delete event ${index + 1} of ${name}`}
              title="Delete"
              onclick={() =>
                (pendingDelete = {
                  kind: "event",
                  state: name,
                  index,
                })}
            />
          </span>
        </div>

        {#if eventOpen}
          {@const kind = conditionKind(row)}
          <div class="item-editor">
            <div class="row event-options">
              <label class="field"
                ><span class="label-mono">On</span>
                <select
                  aria-label="Event input"
                  value={row.on}
                  onchange={(e) => {
                    const on = e.currentTarget.value;
                    updateRow(name, index, {
                      ...row,
                      on,
                      ...(isTimerInput(on)
                        ? {
                            is: undefined,
                            edge: undefined,
                            ack: undefined,
                            source: undefined,
                          }
                        : {}),
                    });
                  }}
                >
                  <option value="$init">$init (start)</option>
                  <option value="$self">$self (target state)</option>
                  <option value="$start">$start (after all logics)</option>
                  <option value="$always">$always (any event)</option>
                  {#if eventInputs.length}
                    <optgroup label="Local variables & events">
                      {#each eventInputs as input (input)}
                        <option value={input}>{input}</option>
                      {/each}
                    </optgroup>
                  {/if}
                  {#if sourceLogics.length}
                    <optgroup label="Logics">
                      {#each sourceLogics as source (source.id)}
                        <option value={`$logic.${source.id}`}
                          >{source.name}</option
                        >
                      {/each}
                    </optgroup>
                  {/if}
                  {#if globalVariables.length}
                    <optgroup label="Global variables">
                      {#each globalVariables as variable (variable.name)}
                        <option value={`$var.${variable.name}`}
                          >{variable.name}</option
                        >
                      {/each}
                    </optgroup>
                  {/if}
                </select>
              </label>
              {#if !isTimerRow(row)}
                <label class="field"
                  ><span class="label-mono">Condition</span>
                  {#if kind === "boolean"}
                    <select
                      aria-label="Condition"
                      value={row.is ? String(row.is.value === true) : ""}
                      onchange={(e) =>
                        updateRow(name, index, {
                          ...row,
                          is: setBoolCondition(row, e.currentTarget.value),
                        })}
                    >
                      <option value="">*</option>
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  {:else}
                    <select
                      aria-label="Condition"
                      value={row.is?.op ?? ""}
                      onchange={(e) => {
                        const op = e.currentTarget.value;
                        updateRow(name, index, {
                          ...row,
                          is: op
                            ? {
                                op: op as Operator,
                                value: row.is?.value ?? "",
                              }
                            : undefined,
                        });
                      }}
                    >
                      <option value="">*</option>
                      {#each opsFor(kind) as o (o.op)}
                        <option value={o.op}>{o.label}</option>
                      {/each}
                    </select>
                  {/if}
                </label>
                {#if row.is && kind !== "boolean"}
                  <label class="field"
                    ><span class="label-mono">Value</span>
                    <input
                      class="is-value"
                      aria-label="Compare value"
                      value={String(row.is.value ?? "")}
                      onchange={(e) =>
                        updateRow(name, index, {
                          ...row,
                          is: {
                            op: row.is!.op,
                            value:
                              kind === "string"
                                ? e.currentTarget.value
                                : parseValue(e.currentTarget.value),
                          },
                        })}
                    />
                  </label>
                {/if}
              {/if}
              {#if row.on !== "$always" && !isTimerRow(row)}
                {#if kind === "boolean"}
                  <label class="field"
                    ><span class="label-mono">Edge</span>
                    <select
                      aria-label="Edge"
                      value={row.edge ?? "change"}
                      onchange={(e) =>
                        updateRow(name, index, {
                          ...row,
                          edge: e.currentTarget.value as
                            "change" | "rising" | "falling" | "any",
                        })}
                    >
                      <option value="any">any</option>
                      <option value="change">change</option>
                      <option value="rising">rising</option>
                      <option value="falling">falling</option>
                    </select>
                  </label>
                {:else}
                  <label class="field"
                    ><span class="label-mono">Edge</span>
                    <span class="check"
                      ><input
                        type="checkbox"
                        aria-label="Every update"
                        checked={row.edge === "any"}
                        onchange={(e) =>
                          updateRow(name, index, {
                            ...row,
                            edge: e.currentTarget.checked ? "any" : "change",
                          })}
                      />
                      {row.edge === "any" ? "any" : "change"}</span
                    >
                  </label>
                {/if}
                <label class="field"
                  ><span class="label-mono">Ack</span>
                  <select
                    aria-label="Ack filter"
                    value={row.ack ?? "any"}
                    onchange={(e) =>
                      updateRow(name, index, {
                        ...row,
                        ack: e.currentTarget.value as "any" | "true" | "false",
                      })}
                  >
                    <option value="any">any</option>
                    <option value="false">false</option>
                    <option value="true">true</option>
                  </select>
                </label>
              {/if}
              {#if !row.if}
                <span class="add-condition">
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() =>
                      updateRow(name, index, {
                        ...row,
                        if: { code: "true" },
                      })}>+ Condition</button
                  >
                </span>
              {/if}
            </div>

            {#if row.if}
              <div class="condition-panel">
                <div class="condition-head">
                  <span class="label-mono">if</span>
                  <IconButton
                    icon="delete"
                    label="Remove condition"
                    title="Remove condition"
                    onclick={() =>
                      updateRow(name, index, {
                        ...row,
                        if: undefined,
                      })}
                  />
                </div>
                <CodeField
                  fnPicker
                  code={row.if.code}
                  {logics}
                  inputs={logic.inputs}
                  label="Row condition"
                  placeholder={ROW_IF_PLACEHOLDER}
                  onchange={(code) =>
                    updateRow(name, index, { ...row, if: { code } })}
                />
              </div>
            {/if}

            <div class="row-actions-block">
              <RowActions
                {row}
                {stateNames}
                {logics}
                inputs={logic.inputs}
                onchange={(next) => updateRow(name, index, next)}
              />
            </div>
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/snippet}

<div class="machine">
  <div class="options section-panel">
    <OptionTabs
      bind:value={openOption}
      label="Machine options"
      tabs={optionTabs}
    >
      {#snippet actions()}
        <button type="button" class="btn btn-sm" onclick={addState}>
          <span class="material-symbols-outlined">add</span> State
        </button>
      {/snippet}
      {#snippet children(id)}
        {#if id === "states"}
          <div class="states-body">
            {#each Object.entries(logic.states) as [name, state] (name)}
              {@const stateOpen = openState === name}
              <div class="item" class:open={stateOpen}>
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="item-line" onclick={(e) => onLineClick(e, name)}>
                  {#if stateOpen}
                    <input
                      class="name-input"
                      value={name}
                      aria-label={`Name for ${name}`}
                      onchange={(e) => renameState(name, e.currentTarget.value)}
                    />
                  {:else}
                    <button
                      type="button"
                      class="name"
                      onclick={() => toggleState(name)}
                    >
                      {name}
                    </button>
                  {/if}
                  {#if logic.start ? logic.start === name : stateNames[0] === name}
                    <span class="badge badge-secondary">start</span>
                  {/if}
                  <span class="hint text-muted">
                    {(state.on ?? []).length} event{(state.on ?? []).length ===
                    1
                      ? ""
                      : "s"}{state.after
                      ? ` · after ${state.after.time} → ${state.after.goto}`
                      : ""}
                  </span>
                  <span class="item-actions">
                    <IconButton
                      icon="arrow_upward"
                      label={`Move ${name} up`}
                      title="Move up"
                      disabled={stateNames.indexOf(name) === 0}
                      onclick={() => moveState(name, -1)}
                    />
                    <IconButton
                      icon="arrow_downward"
                      label={`Move ${name} down`}
                      title="Move down"
                      disabled={stateNames.indexOf(name) ===
                        stateNames.length - 1}
                      onclick={() => moveState(name, 1)}
                    />
                    <IconButton
                      icon="delete"
                      danger
                      label={`Delete ${name}`}
                      title="Delete"
                      disabled={stateNames.length <= 1}
                      onclick={() => (pendingDelete = { kind: "state", name })}
                    />
                  </span>
                </div>

                {#if stateOpen}
                  <div class="item-editor">
                    <div class="state-blocks section-panel">
                      <div class="item">
                        <div class="item-line timeout-line">
                          <span class="block-name">Timeout</span>
                          <span class="timeout-field">
                            <span class="label-mono">after</span>
                            <input
                              class="duration"
                              aria-label={`After time for ${name}`}
                              placeholder="100ms"
                              value={state.after?.time ?? ""}
                              onchange={(e) =>
                                updateState(name, {
                                  ...state,
                                  after: e.currentTarget.value.trim()
                                    ? {
                                        time: e.currentTarget.value.trim(),
                                        goto:
                                          state.after?.goto ??
                                          stateNames.find((s) => s !== name) ??
                                          name,
                                      }
                                    : undefined,
                                })}
                            />
                          </span>
                          <span class="timeout-field">
                            <span class="label-mono">goto</span>
                            <select
                              aria-label={`After target for ${name}`}
                              value={state.after?.goto ?? ""}
                              onchange={(e) =>
                                updateState(name, {
                                  ...state,
                                  after: state.after
                                    ? {
                                        ...state.after,
                                        goto: e.currentTarget.value,
                                      }
                                    : {
                                        time: "1m",
                                        goto: e.currentTarget.value,
                                      },
                                })}
                            >
                              <option value="">— none —</option>
                              {#each stateNames as target (target)}
                                <option value={target}>{target}</option>
                              {/each}
                            </select>
                          </span>
                          <span class="item-actions">
                            {#if state.after}
                              <IconButton
                                icon="close"
                                label={`Clear timeout of ${name}`}
                                title="Clear timeout"
                                onclick={() =>
                                  updateState(name, {
                                    ...state,
                                    after: undefined,
                                  })}
                              />
                            {/if}
                          </span>
                        </div>
                      </div>

                      <div class="item" class:open={hooksOpen}>
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <div class="item-line" onclick={onHooksLineClick}>
                          <button
                            type="button"
                            class="name"
                            aria-expanded={hooksOpen}
                            onclick={toggleHooks}
                          >
                            Enter / Exit
                          </button>
                          <span class="hint text-muted block-summary"
                            >{hookSummary(
                              state.enter?.code,
                              state.exit?.code,
                            )}</span
                          >
                        </div>
                        {#if hooksOpen}
                          <div class="item-editor hook-editor">
                            <div class="hook-block">
                              <div class="hook-head">
                                <span class="block-name">Enter</span>
                                {#if state.enter}
                                  <IconButton
                                    icon="close"
                                    label={`Clear enter code of ${name}`}
                                    title="Clear enter code"
                                    onclick={() =>
                                      updateState(name, {
                                        ...state,
                                        enter: undefined,
                                      })}
                                  />
                                {/if}
                              </div>
                              <CodeField
                                fnPicker
                                code={state.enter?.code ?? ""}
                                mode="statements"
                                label="On enter"
                                minRows={3}
                                {logics}
                                inputs={logic.inputs}
                                onchange={(code) =>
                                  updateState(name, {
                                    ...state,
                                    enter: code.trim() ? { code } : undefined,
                                  })}
                              />
                            </div>
                            <div class="hook-block">
                              <div class="hook-head">
                                <span class="block-name">Exit</span>
                                {#if state.exit}
                                  <IconButton
                                    icon="close"
                                    label={`Clear exit code of ${name}`}
                                    title="Clear exit code"
                                    onclick={() =>
                                      updateState(name, {
                                        ...state,
                                        exit: undefined,
                                      })}
                                  />
                                {/if}
                              </div>
                              <CodeField
                                fnPicker
                                code={state.exit?.code ?? ""}
                                mode="statements"
                                label="On exit"
                                minRows={3}
                                {logics}
                                inputs={logic.inputs}
                                onchange={(code) =>
                                  updateState(name, {
                                    ...state,
                                    exit: code.trim() ? { code } : undefined,
                                  })}
                              />
                            </div>
                          </div>
                        {/if}
                      </div>
                    </div>

                    {@render eventList(name, state)}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {:else if id === "init"}
          <div class="option-body">
            <p class="hint text-muted">
              Starts in the state whose value matches the current output (a
              boolean's <code>On*</code> or an explicit map); otherwise in the
              first state. Adopting runs no enter actions and writes no output,
              but arms the state's <code>after</code> timeout. Use an init state
              or a <code>$init</code> row to act.
            </p>
            {#if init.state !== undefined}
              <div class="row">
                <span class="label-mono">init state</span>
                {#if typeof init.state === "string"}
                  <input
                    aria-label="Init state name"
                    value={init.state}
                    onchange={(e) =>
                      patchInit({ state: e.currentTarget.value })}
                  />
                {:else}
                  <CodeField
                    fnPicker
                    code={init.state.code}
                    {logics}
                    inputs={logic.inputs}
                    label="Init state expression"
                    placeholder={INIT_STATE_PLACEHOLDER}
                    onchange={(code) => patchInit({ state: { code } })}
                  />
                {/if}
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => patchInit({ state: undefined })}>Clear</button
                >
              </div>
            {:else}
              <button
                type="button"
                class="btn btn-sm"
                onclick={() =>
                  patchInit({
                    state: { code: JSON.stringify(stateNames[0] ?? "") },
                  })}>Add init expression</button
              >
            {/if}
            <label class="check">
              <input
                type="checkbox"
                checked={init.run === true}
                onchange={(e) =>
                  patchInit({ run: e.currentTarget.checked || undefined })}
              />
              <span>run $init rows</span>
            </label>
          </div>
        {:else if id === "all"}
          <div class="option-body">
            <p class="hint text-muted">
              Rows appended after every state's own rows: a <code>continue</code
              >
              row falls through into them, a terminal state match does not.
            </p>
            {@render eventList("$all", logic.all ?? {})}
          </div>
        {/if}
      {/snippet}
    </OptionTabs>
  </div>
</div>

{#if pendingDelete}
  <ConfirmModal
    title={pendingDelete.kind === "state"
      ? deleteTitle("state", pendingDelete.name, {
          kind: "logic",
          name: logic.name,
        })
      : deleteTitle(
          "event",
          eventName(pendingDelete.state, pendingDelete.index),
          {
            kind: "state",
            name: pendingDelete.state,
          },
        )}
    confirmLabel="Delete"
    onConfirm={() => {
      if (pendingDelete?.kind === "state") removeState(pendingDelete.name);
      else if (pendingDelete?.kind === "event") {
        removeRow(pendingDelete.state, pendingDelete.index);
      }
      pendingDelete = null;
    }}
    onCancel={() => (pendingDelete = null)}
  />
{/if}

<style>
  .machine,
  .events {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .events {
    gap: 0.25rem;
  }

  .states-body {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .state-blocks {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-bottom: 0.5rem;
  }

  .timeout-line {
    cursor: default;
  }

  .timeout-field {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .block-name {
    font-weight: 600;
  }

  .block-summary {
    flex: 1 1 10rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hook-editor {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .hook-block {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .hook-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hook-head :global(.icon-btn) {
    padding: 0;
  }

  .options {
    --option-tab-bg: var(--surface-color);
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .option-body {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.3rem 0 0.3rem 0.6rem;
    border-left: 2px solid var(--border-color);
  }

  .events-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .add-slot {
    margin-left: auto;
    display: inline-flex;
  }

  .add-condition {
    margin-left: auto;
  }

  .condition-panel {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0.6rem 0;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
    background: var(--surface-container-low);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  }

  .condition-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    line-height: 1;
  }

  .condition-head :global(.icon-btn) {
    padding: 0;
  }

  .row-actions-block {
    margin-top: 0.6rem;
  }

  .line-flag {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    flex: 0 0 auto;
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .line-flag select {
    font-size: var(--body-sm);
    padding: 0.15rem 0.25rem;
  }

  .line-flag input[type="checkbox"] {
    margin: 0;
  }

  /* Keep the log/continue group at the right, just before the row actions. */
  .line-flag.push-right {
    margin-left: auto;
  }

  .event-name {
    flex: 0 0 auto;
    font-weight: 600;
    color: var(--text-color);
  }

  .event-summary {
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  /* Beats the shared .row (a column): the event options sit side by side. */
  .row.event-options {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-end;
  }

  .row,
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 8rem;
  }

  .duration,
  .is-value {
    width: 6rem;
  }
</style>
