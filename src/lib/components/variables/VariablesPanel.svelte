<script lang="ts">
  import { newId } from "#lib/utils/ids.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    getVariables,
    upsertVariable,
    deleteVariable,
  } from "#lib/stores/variables.svelte.ts";
  import { applyVariable, saveVariables } from "#lib/variables.svelte.js";
  import {
    buildStateId,
    convertValue,
    isIhomeNamespace,
    nameTaken,
    namespaceOptions,
    relativeIdFor,
    reservedName,
    restrictName,
    splitStateId,
    validName,
    validStateId,
    variableMatches,
    type GlobalVariable,
  } from "#lib/config/variables.ts";
  import { formatValue } from "#lib/config/format.ts";
  import { normalizeStates } from "#lib/config/state-meta.ts";
  import { collectStates } from "#lib/config/state-tree.ts";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { nextAfterRemoval } from "#lib/utils/list-selection.ts";
  import Icon from "#lib/components/common/Icon.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ContextMenu from "#lib/components/common/ContextMenu.svelte";
  import RoleSelect from "#lib/components/common/RoleSelect.svelte";
  import MultiSelect from "#lib/components/common/MultiSelect.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import { copyText } from "#lib/utils/clipboard.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import {
    enumLabelFromObject,
    roomList,
    roomsOf as roomsOfEnum,
  } from "#lib/config/rooms.ts";
  import { patchView, readView } from "#lib/stores/page-view.ts";
  import { onMount } from "svelte";

  let {
    kind,
    sortDir,
    onopenstate,
    hasOpenEditor = $bindable(false),
  }: {
    kind: "state" | "constant";
    sortDir: "asc" | "desc";
    onopenstate?: (stateId: string) => void;
    hasOpenEditor?: boolean;
  } = $props();

  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);
  const variables = $derived(getVariables());
  const namespaces = $derived(namespaceOptions(objects, ioBroker.namespace));

  let editing = $state<GlobalVariable | null>(null);
  $effect(() => {
    hasOpenEditor = editing !== null && editing.kind === kind;
  });
  let picking = $state(false);
  let formError = $state("");
  let stateMode = $state<"existing" | "new">("new");
  let namespace = $state("ihome.0");
  /** The relative id for every namespace but iHome's own; iHome instances use
   *  `leaf` under the fixed `Variables.` prefix. */
  let relative = $state("");
  let leaf = $state("");
  /** The state leaf follows the variable name until the user edits it. */
  let leafTouched = $state(false);
  let pendingDelete = $state<GlobalVariable | null>(null);
  let roomFilter = $state("");
  let functionFilter = $state("");
  let search = $state("");
  let restoreId = $state("");
  let wroteOpen = false;

  onMount(() => {
    restoreId = readView("/variables")?.openId ?? "";
  });
  $effect(() => {
    if (!restoreId) return;
    const variable = variables.find((item) => item.id === restoreId);
    if (!variable) return;
    restoreId = "";
    startEdit(variable);
  });
  $effect(() => {
    if (!wroteOpen && editing === null) return;
    wroteOpen = true;
    patchView("/variables", { openId: editing?.id ?? null });
  });

  const shown = $derived.by(() => {
    const q = search.trim();
    const list = variables.filter((v) => {
      if (
        !variableMatches(v, v.stateId ? objects.get(v.stateId) : undefined, q)
      )
        return false;
      if (v.kind !== kind) return false;
      const enums = v.enums ?? [];
      if (roomFilter && !enums.includes(roomFilter)) return false;
      if (functionFilter && !enums.includes(functionFilter)) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return list.sort((a, b) => dir * a.name.localeCompare(b.name));
  });
  const rooms = $derived(roomList(ioBroker.enums));
  function roomsOf(id: string): string[] {
    return roomsOfEnum(ioBroker.enums, id);
  }

  /** Role suggestions: what the broker already carries, plus the usual ones. */
  const ROLE_SEED = [
    "value",
    "value.temperature",
    "value.humidity",
    "value.power",
    "switch",
    "level.dimmer",
    "indicator",
    "text",
  ];
  const roleOptions = $derived(
    [
      ...new Set([
        ...ROLE_SEED,
        ...collectStates(objects)
          .map((s) => String(s.obj?.common?.role ?? ""))
          .filter(Boolean),
      ]),
    ].sort(),
  );

  const roomOptions = $derived(
    rooms.map((r) => ({ value: r.id, label: r.label, icon: r.icon })),
  );
  const functionOptions = $derived(
    (((ioBroker.enums as any)?.getList("functions") as any[]) ?? []).map(
      (e: any) => ({ value: e._id, label: enumLabelFromObject(e) }),
    ),
  );

  const enumRooms = $derived(
    (editing?.enums ?? []).filter((e) => e.startsWith("enum.rooms.")),
  );
  const enumFunctions = $derived(
    (editing?.enums ?? []).filter((e) => e.startsWith("enum.functions.")),
  );

  /** The name is the reference, so it is kept id-safe while it is typed.
   *  While creating a state it also fills the state leaf until that is edited. */
  function setEditingName(raw: string) {
    if (!editing) return;
    editing.name = restrictName(raw);
    if (!leafTouched && stateMode === "new" && ihomeNamespace) {
      leaf = editing.name;
    }
    formError = "";
  }

  /** One MultiSelect's pick replaces only its own enum kind. */
  function setEnumPart(kind: "rooms" | "functions", ids: string[]) {
    if (!editing) return;
    const keep = (editing.enums ?? []).filter(
      (e) => !e.startsWith(`enum.${kind}.`),
    );
    editing.enums = [...keep, ...ids];
  }

  /** Input text as a number; empty stays "not set". */
  function numberOrUndefined(value: string): number | undefined {
    return value.trim() === "" ? undefined : Number(value);
  }

  /** iHome's own instance: the state must go to its Variables folder, so no
   *  other iHome object (the config documents, …) can be overwritten. */
  const ihomeNamespace = $derived(isIhomeNamespace(namespace));
  const effectiveRelative = $derived(
    ihomeNamespace ? relativeIdFor(namespace, leaf) : relative,
  );

  /** The id a "new state" form would build, for the preview line. */
  const previewId = $derived(buildStateId(namespace, effectiveRelative));
  const previewExists = $derived(!!previewId && objects.has(previewId));

  const VALUE_TYPES = [
    "string",
    "number",
    "boolean",
    "multistate",
    "json",
    "mixed",
    "object",
    "array",
  ];

  /** The editor's type for a broker object: JSON strings become `json`, and an
   *  unknown/legacy type is shown as mixed. */
  function variableTypeOf(common: any): string {
    const type = String(common?.type ?? "mixed");
    if (type === "multistate") return "multistate";
    if (type === "string" && /json/i.test(String(common?.role ?? ""))) {
      return "json";
    }
    return VALUE_TYPES.includes(type) ? type : "mixed";
  }

  /** Known to exist: the object cache holds it, or its value was fetched. A
   *  state outside `ihome.0` may never enter the object cache. */
  function stateExists(id: string | undefined): boolean {
    return !!id && (objects.has(id) || ioBroker.states.has(id));
  }

  /** A state variable's current value, or why it has none. */
  /** How old the live value is; the state line shows the same text. */
  function stateAgo(v: GlobalVariable): string {
    if (!v.stateId || !stateExists(v.stateId)) return "";
    const st: any = ioBroker.states.get(v.stateId);
    return typeof st?.ts === "number" ? formatValue(st.ts, "ago") : "";
  }

  function stateLabel(v: GlobalVariable): string {
    if (!v.stateId) return "no state";
    if (!stateExists(v.stateId)) return "missing";
    const st: any = ioBroker.states.get(v.stateId);
    if (!st) return "…";
    const common = objects.get(v.stateId)?.common;
    const states = normalizeStates(v.states ?? common?.states);
    const label = states?.[String(st.value)];
    if (label) return label;
    const unit = v.unit || common?.unit;
    return formatValue(st.value, unit);
  }

  /** The rows to draw: the filtered list, with the draft in place of its entry. */
  const rows = $derived.by(() => {
    const current = editing;
    if (!current) return shown;
    const list = shown.map((v) => (v.id === current.id ? current : v));
    return shown.some((v) => v.id === current.id) ? list : [current, ...list];
  });
  const storedVar = $derived.by(() => {
    const current = editing;
    return current
      ? (variables.find((v) => v.id === current.id) ?? null)
      : null;
  });
  const dirty = $derived(
    !!editing &&
      (!storedVar || JSON.stringify(editing) !== JSON.stringify(storedVar)),
  );
  /** A row picked while the open draft was dirty. */
  let pendingVar = $state<GlobalVariable | null>(null);
  let askClose = $state(false);
  let stateMenu = $state<{
    x: number;
    y: number;
    id: string;
    variable: GlobalVariable;
  } | null>(null);

  function openStateMenu(
    event: MouseEvent,
    id: string,
    variable: GlobalVariable,
  ): void {
    event.preventDefault();
    event.stopPropagation();
    stateMenu = { x: event.clientX, y: event.clientY, id, variable };
  }

  async function copyStateId(id: string): Promise<void> {
    if (await copyText(id))
      toast.success(`Copied ${id}`, { key: "state-copy" });
    else toast.error("Could not copy the state id");
  }

  function chooseState(variable: GlobalVariable): void {
    if (editing?.id === variable.id) {
      stateMode = "existing";
      picking = true;
      return;
    }
    requestOpen(variable);
    if (editing?.id === variable.id) {
      stateMode = "existing";
      picking = true;
    }
  }

  function requestOpen(v: GlobalVariable) {
    if (editing?.id === v.id) {
      requestClose();
      return;
    }
    if (dirty) {
      pendingVar = v;
      askClose = true;
      return;
    }
    startEdit(v);
  }

  function requestClose() {
    if (dirty) {
      pendingVar = null;
      askClose = true;
      return;
    }
    editing = null;
  }

  function onLineClick(event: MouseEvent, v: GlobalVariable) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    requestOpen(v);
  }

  export function startAdd(kind: "state" | "constant") {
    editing = {
      id: newId(),
      name: "",
      kind,
      type: "string",
      value: kind === "constant" ? "" : undefined,
    };
    formError = "";
    stateMode = "new";
    namespace = ioBroker.namespace || "ihome.0";
    relative = "";
    leaf = "";
    leafTouched = false;
  }

  function startEdit(v: GlobalVariable) {
    editing = { ...v };
    formError = "";
    leafTouched = true;
    const common = v.stateId ? objects.get(v.stateId)?.common : undefined;
    if (common) {
      editing.type = variableTypeOf(common);
      if (editing.type === "multistate") {
        editing.states = normalizeStates(common.states) ?? editing.states;
      }
    }
    if (v.kind === "state" && stateExists(v.stateId)) {
      stateMode = "existing";
    } else {
      stateMode = "new";
      const split = splitStateId(v.stateId ?? "");
      namespace = split.namespace || ioBroker.namespace || "ihome.0";
      relative = split.relative;
      leaf = split.relative.replace(/^Variables\./, "");
    }
  }

  /** Switching namespace keeps what was typed: the leaf follows the prefix. */
  function setNamespace(ns: string) {
    if (ihomeNamespace && !isIhomeNamespace(ns))
      relative = relativeIdFor(namespace, leaf);
    if (isIhomeNamespace(ns) && !ihomeNamespace)
      leaf = relative.replace(/^Variables\./, "");
    namespace = ns;
  }

  /** A picked state brings its own type and (empty) unit along. */
  function pickState(id: string) {
    if (!editing || !id) return;
    editing.stateId = id;
    const common = objects.get(id)?.common;
    editing.type = variableTypeOf(common);
    editing.states =
      editing.type === "multistate"
        ? normalizeStates(common?.states)
        : undefined;
    if (!editing.unit) editing.unit = String(common?.unit ?? "");
    stateMode = "existing";
    picking = false;
  }

  function setStateMode(mode: "existing" | "new") {
    stateMode = mode;
    if (editing && !VALUE_TYPES.includes(editing.type)) editing.type = "string";
    if (mode === "new" && !leaf && editing?.name && ihomeNamespace) {
      leaf = editing.name;
      leafTouched = false;
    }
  }

  let newStateValue = $state("");
  let newStateLabel = $state("");

  function setStateLabel(value: string, label: string): void {
    if (!editing) return;
    editing.states = { ...(editing.states ?? {}), [value]: label };
  }

  function removeStateLabel(value: string): void {
    if (!editing) return;
    const next = { ...(editing.states ?? {}) };
    delete next[value];
    editing.states = Object.keys(next).length ? next : undefined;
  }

  function addStateLabel(): void {
    if (!editing || !newStateValue.trim()) return;
    setStateLabel(newStateValue.trim(), newStateLabel);
    newStateValue = "";
    newStateLabel = "";
  }

  async function save() {
    if (!editing) return;
    const v: GlobalVariable = { ...editing, name: editing.name.trim() };
    if (!validName(v.name)) {
      formError = "Give the variable a name (letters, digits, underscore).";
      return;
    }
    if (reservedName(v.name)) {
      formError = `"${v.name}" belongs to the expression engine — pick another name.`;
      return;
    }
    if (nameTaken(getVariables(), v.name, editing.id)) {
      formError = `Another variable is already called "${v.name}".`;
      return;
    }
    if (v.kind === "constant") {
      const r = convertValue(v.value ?? "", v.type);
      if (r.error) {
        formError = r.error;
        return;
      }
      v.value = String(r.value);
      v.stateId = undefined;
    } else {
      if (stateMode === "new")
        v.stateId = buildStateId(namespace, effectiveRelative);
      if (!v.stateId || !validStateId(v.stateId)) {
        formError = "Enter a state id like ihome.0.Variables.name.";
        return;
      }
      v.value = undefined;
    }
    upsertVariable(v);
    saveVariables();
    const err = await applyVariable(v);
    if (err) {
      formError = err;
      return;
    }
    editing = null;
  }

  function confirmDelete() {
    const removed = pendingDelete;
    pendingDelete = null;
    if (!removed) return;
    const neighbor = nextAfterRemoval(rows, removed.id, (v) => v.id);
    const wasEditing = editing?.id === removed.id;
    deleteVariable(removed.id);
    saveVariables();
    if (wasEditing) {
      if (neighbor) startEdit(neighbor);
      else editing = null;
    }
  }
</script>

{#snippet orgFields()}
  <label class="field"
    ><span class="label-mono">Role</span>
    <RoleSelect
      value={editing?.role ?? ""}
      options={roleOptions}
      type={editing?.type}
      label="Role"
      onchange={(role) => {
        if (editing) editing.role = role;
      }}
    /></label
  >

  <div class="form-grid">
    <label class="field"
      ><span class="label-mono">Rooms</span>
      <MultiSelect
        options={roomOptions}
        selected={enumRooms}
        enums={ioBroker.enums}
        placeholder="No room"
        onChange={(ids) => setEnumPart("rooms", ids)}
      /></label
    >
    <label class="field"
      ><span class="label-mono">Functions</span>
      <MultiSelect
        options={functionOptions}
        selected={enumFunctions}
        enums={ioBroker.enums}
        placeholder="No function"
        onChange={(ids) => setEnumPart("functions", ids)}
      /></label
    >
  </div>
{/snippet}

<div class="variables-panel">
  {#if variables.length === 0 && !editing}
    <div class="card empty-state">
      <p class="text-muted">No variables yet — add one to get started.</p>
    </div>
  {:else}
    <div class="filter-block">
      <span class="label-mono">Filters</span>
      <div class="filter-bar">
        <input
          type="search"
          placeholder="Search name, value or state…"
          bind:value={search}
        />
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

    {#if shown.length === 0 && !editing}
      <div class="card empty-state">
        <p class="text-muted">No variables match the search.</p>
      </div>
    {/if}

    <div class="var-list">
      {#each rows as v (v.id)}
        {@const open = editing?.id === v.id}
        <div class="item" class:open>
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={(e) => onLineClick(e, v)}>
            <span
              class="kind text-muted"
              role="img"
              aria-label={v.kind === "constant" ? "Constant" : "State"}
              title={v.kind === "constant" ? "Constant" : "State"}
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >{v.kind === "constant" ? "push_pin" : "sensors"}</span
              >
            </span>
            {#if open && editing}
              <input
                class="name-input"
                value={editing.name}
                placeholder="New variable"
                aria-label="Variable name"
                oninput={(e) => setEditingName(e.currentTarget.value)}
              />
            {:else}
              <button type="button" class="name" onclick={() => requestOpen(v)}>
                {v.name || "(unnamed)"}
              </button>
            {/if}
            {#if v.unit}<span class="text-muted">{v.unit}</span>{/if}
            {#if v.kind === "constant"}
              <code class="var-value">{v.value}</code>
            {:else}
              {#if !open}
                <code
                  class="var-value"
                  class:copyable={!!v.stateId}
                  title={v.stateId
                    ? "Right-click for state actions"
                    : undefined}
                  oncontextmenu={(event) =>
                    v.stateId && openStateMenu(event, v.stateId, v)}
                  >{v.stateId ?? "no state"}</code
                >
              {/if}
              <span class="var-live" class:missing={!stateExists(v.stateId)}
                >{stateLabel(v)}</span
              >
              {#if stateAgo(v)}<span class="hint text-muted">{stateAgo(v)}</span
                >{/if}
            {/if}
            {#if v.notes}<span class="hint text-muted">{v.notes}</span>{/if}
            <span class="item-actions">
              {#if open}
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={!dirty}
                  onclick={save}>Save</button
                >
              {/if}
              {#if v.kind === "state" && v.stateId && onopenstate}
                <IconButton
                  icon="database"
                  label={`Open state ${v.stateId}`}
                  onclick={() => v.stateId && onopenstate?.(v.stateId)}
                />
              {/if}
              {#if !(open && !storedVar)}
                <IconButton
                  icon="delete"
                  danger
                  label={`Remove ${v.name}`}
                  onclick={() => (pendingDelete = v)}
                />
              {/if}
            </span>
          </div>
          {#if open && editing}
            <div class="item-editor">
              <p class="hint text-muted">
                No dots or spaces — the name <em>is</em> the reference, e.g. in
                a formula. <code>sum</code>, <code>get</code> and
                <code>active</code> are taken.
              </p>

              {#if editing.kind === "constant"}
                <div class="form-grid">
                  <label class="field"
                    ><span class="label-mono">Value</span>
                    <input type="text" bind:value={editing.value} /></label
                  >
                  <label class="field"
                    ><span class="label-mono">Value type</span>
                    <select bind:value={editing.type}>
                      <option value="string">Text</option>
                      <option value="number">Number</option>
                      <option value="boolean">True / false</option>
                    </select></label
                  >
                </div>
                <p class="hint text-muted">
                  A constant stays here — no ioBroker state is created.
                </p>

                {@render orgFields()}
              {:else}
                <div class="seg">
                  <label class="check">
                    <input
                      type="radio"
                      name="state-mode"
                      checked={stateMode === "existing"}
                      onchange={() => setStateMode("existing")}
                    />
                    <span>Existing state</span>
                  </label>
                  <label class="check">
                    <input
                      type="radio"
                      name="state-mode"
                      checked={stateMode === "new"}
                      onchange={() => setStateMode("new")}
                    />
                    <span>New state</span>
                  </label>
                </div>

                {#if stateMode === "existing"}
                  <div class="state-row">
                    <button
                      type="button"
                      class="btn btn-sm source-pick"
                      title={editing.stateId ? "Change state" : "Set state"}
                      onclick={() => (picking = true)}
                      oncontextmenu={(event) =>
                        openStateMenu(event, editing.stateId ?? "", editing)}
                    >
                      <Icon value="edit" size={15} />
                      <span class="source-name"
                        >{editing.stateId || "Choose a state…"}</span
                      >
                    </button>
                  </div>
                  {#if editing.stateId && !stateExists(editing.stateId)}
                    <p class="hint error">
                      That state does not exist — choose another one, or create
                      it as a new state.
                    </p>
                  {/if}
                {:else}
                  <div class="form-grid">
                    <label class="field"
                      ><span class="label-mono">Namespace</span>
                      <select
                        value={namespace}
                        onchange={(e) => setNamespace(e.currentTarget.value)}
                      >
                        {#each namespaces as ns (ns)}
                          <option value={ns}>{ns}</option>
                        {/each}
                      </select></label
                    >
                    {#if ihomeNamespace}
                      <label class="field"
                        ><span class="label-mono">State name</span>
                        <span class="prefix-row">
                          <code class="prefix">Variables.</code>
                          <input
                            type="text"
                            value={leaf}
                            oninput={(e) => {
                              leafTouched = true;
                              leaf = e.currentTarget.value;
                            }}
                            placeholder="myValue"
                          />
                        </span></label
                      >
                    {:else}
                      <label class="field"
                        ><span class="label-mono">Relative id</span>
                        <input
                          type="text"
                          bind:value={relative}
                          placeholder="myValue"
                        /></label
                      >
                    {/if}
                  </div>
                  <label class="field narrow"
                    ><span class="label-mono">Value type</span>
                    <select bind:value={editing.type}>
                      <option value="string">Text</option>
                      <option value="number">Number</option>
                      <option value="boolean">True / false</option>
                      <option value="multistate">Multistate</option>
                      <option value="json">JSON</option>
                      <option value="mixed">Mixed</option>
                      <option value="object">Object</option>
                      <option value="array">Array</option>
                    </select></label
                  >

                  {@render orgFields()}

                  {#if editing.type === "number"}
                    <div class="form-grid three">
                      <label class="field"
                        ><span class="label-mono">Min</span>
                        <input
                          type="number"
                          value={editing.min ?? ""}
                          oninput={(e) =>
                            (editing.min = numberOrUndefined(
                              e.currentTarget.value,
                            ))}
                        /></label
                      >
                      <label class="field"
                        ><span class="label-mono">Max</span>
                        <input
                          type="number"
                          value={editing.max ?? ""}
                          oninput={(e) =>
                            (editing.max = numberOrUndefined(
                              e.currentTarget.value,
                            ))}
                        /></label
                      >
                      <label class="field"
                        ><span class="label-mono">Step</span>
                        <input
                          type="number"
                          value={editing.step ?? ""}
                          oninput={(e) =>
                            (editing.step = numberOrUndefined(
                              e.currentTarget.value,
                            ))}
                        /></label
                      >
                    </div>
                  {/if}

                  <p class="hint text-muted">
                    {#if previewExists}
                      <code>{previewId}</code> already exists — it is used as it is.
                    {:else if previewId}
                      <code>{previewId}</code> is created when you save.
                    {/if}
                    {#if ihomeNamespace}
                      iHome states live in <code>{ioBroker.namespace}</code
                      >.<code>Variables</code>, so nothing else of this adapter
                      can be overwritten.
                    {:else}
                      States under <code>ihome.0</code> disappear if the adapter
                      is removed; put it elsewhere (e.g.
                      <code>0_userdata.0</code>) to keep it.
                    {/if}
                  </p>
                {/if}

                {#if editing.type === "multistate"}
                  <div class="value-labels">
                    <span class="label-mono">Values (value → label)</span>
                    {#each Object.entries(editing.states ?? {}) as [value, label] (value)}
                      <div class="state-row">
                        <input
                          class="mono label-value"
                          type="text"
                          {value}
                          aria-label={`Value ${value}`}
                          onchange={(e) => {
                            const next = e.currentTarget.value.trim();
                            if (!next || next === value) return;
                            removeStateLabel(value);
                            setStateLabel(next, label);
                          }}
                        />
                        <input
                          type="text"
                          value={label}
                          aria-label={`Label for ${value}`}
                          oninput={(e) =>
                            setStateLabel(value, e.currentTarget.value)}
                        />
                        <button
                          type="button"
                          class="icon-btn"
                          title="Remove"
                          aria-label={`Remove state ${value}`}
                          onclick={() => removeStateLabel(value)}
                        >
                          <span class="material-symbols-outlined">delete</span>
                        </button>
                      </div>
                    {/each}
                    <div class="state-row">
                      <input
                        class="mono label-value"
                        type="text"
                        placeholder="value"
                        bind:value={newStateValue}
                      />
                      <input
                        type="text"
                        placeholder="label"
                        bind:value={newStateLabel}
                      />
                      <button
                        type="button"
                        class="icon-btn"
                        title="Add"
                        aria-label="Add state label"
                        onclick={addStateLabel}
                      >
                        <span class="material-symbols-outlined">add</span>
                      </button>
                    </div>
                  </div>
                {/if}
              {/if}

              <div class="form-grid">
                <label class="field"
                  ><span class="label-mono">Unit</span>
                  <input type="text" bind:value={editing.unit} /></label
                >
                <label class="field"
                  ><span class="label-mono">Notes</span>
                  <input type="text" bind:value={editing.notes} /></label
                >
              </div>

              {#if formError}
                <p class="hint error">{formError}</p>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if stateMenu}
    {@const menu = stateMenu}
    <ContextMenu
      x={menu.x}
      y={menu.y}
      heading={menu.id || menu.variable.name}
      label="State"
      items={[
        ...(menu.id
          ? [
              {
                id: "copy",
                label: "Copy state ID",
                icon: "content_copy",
                run: () => {
                  void copyStateId(menu.id);
                },
              },
              ...(onopenstate
                ? [
                    {
                      id: "open",
                      label: "Open in States",
                      icon: "database",
                      run: () => onopenstate?.(menu.id),
                    },
                  ]
                : []),
            ]
          : []),
        {
          id: "choose",
          label: "Choose new state",
          icon: "edit",
          run: () => chooseState(menu.variable),
        },
      ]}
      onclose={() => (stateMenu = null)}
    />
  {/if}

  {#if picking}
    <SourcePicker
      mode="state"
      title="Choose a state"
      currentState={editing?.stateId ?? ""}
      onState={(id) => pickState(id)}
      onClose={() => (picking = false)}
    />
  {/if}

  {#if askClose}
    <ConfirmModal
      title="Discard unsaved changes?"
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      onConfirm={() => {
        askClose = false;
        const next = pendingVar;
        pendingVar = null;
        if (next) startEdit(next);
        else editing = null;
      }}
      onCancel={() => {
        askClose = false;
        pendingVar = null;
      }}
    />
  {/if}

  {#if pendingDelete}
    <ConfirmModal
      title={deleteTitle(
        pendingDelete.kind === "state" ? "variable" : "constant",
        pendingDelete.name,
      )}
      confirmLabel="Remove"
      onConfirm={confirmDelete}
      onCancel={() => (pendingDelete = null)}
    >
      {#if pendingDelete.kind === "state" && pendingDelete.stateId}
        <p class="text-muted">
          The ioBroker state <code>{pendingDelete.stateId}</code> is left in place.
        </p>
      {/if}
    </ConfirmModal>
  {/if}
</div>

<style>
  .variables-panel {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 640px;
    margin: 0 auto;
  }

  .hint {
    font-size: var(--body-sm);
  }

  .error {
    color: var(--danger-color);
    margin: 0;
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

  @media (max-width: 820px) {
    .filter-bar {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .filter-bar > input[type="search"] {
      grid-column: 1 / -1;
    }
  }

  .filter-bar > input[type="search"] {
    min-width: 0;
    padding: 0.35rem;
  }

  .var-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .kind {
    display: inline-flex;
  }

  .kind .material-symbols-outlined {
    font-size: 18px;
  }

  .var-value {
    font-family: var(--font-family);
    font-size: var(--body-sm);
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .var-value.copyable {
    cursor: context-menu;
  }

  .source-pick {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-start;
  }

  .source-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }

  .var-live {
    font-size: var(--body-sm);
  }

  .var-live.missing {
    color: var(--warning-color);
  }

  .empty-state {
    padding: 2rem;
    text-align: center;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
  }

  .field.narrow {
    max-width: 14rem;
  }

  .field input {
    width: 100%;
    font-family: var(--font-family);
    font-size: var(--body-sm);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: var(--label-mono-size);
    cursor: pointer;
  }

  .seg {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .state-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .value-labels {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius);
    background: var(--surface-container-low);
  }

  .value-labels .label-value {
    flex: 0 0 6rem;
  }

  .value-labels input:not(.label-value) {
    flex: 1 1 auto;
  }

  /* The fixed `Variables.` prefix of an iHome state: visible, not editable. */
  .prefix-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .prefix-row input {
    min-width: 0;
  }

  .prefix {
    font-family: var(--font-family);
    font-size: var(--body-sm);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .form-grid.three {
    grid-template-columns: 1fr 1fr 1fr;
  }
</style>
