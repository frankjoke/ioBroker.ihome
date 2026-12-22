<script lang="ts">
  import { untrack } from "svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { currentStateFrom } from "#lib/config/user-from.ts";
  import {
    availabilityProblems,
    optionDefaultValue,
    optionStateObject,
    validOptionLeaf,
    type OptionGroup,
  } from "#lib/config/options.ts";
  import { browserOptionStoreIO } from "#lib/config/options-io.ts";
  import { stateRoles } from "#lib/config/state-settings.ts";
  import { normalizeStates } from "#lib/config/state-meta.ts";
  import { parseValueText, valueText } from "#lib/config/state-value.ts";
  import RoleSelect from "#lib/components/common/RoleSelect.svelte";
  import StateLabelsEditor from "#lib/components/states/StateLabelsEditor.svelte";

  const TYPES = [
    "boolean",
    "number",
    "string",
    "mixed",
    "object",
    "array",
    "json",
  ];

  let {
    rootId,
    groups,
    initialGroupId = "",
    oncreated,
    onclose,
  }: {
    rootId: string;
    groups: OptionGroup[];
    initialGroupId?: string;
    oncreated: (id: string) => void;
    onclose: () => void;
  } = $props();

  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);

  let groupId = $state(
    untrack(() => initialGroupId || (groups[0]?.id ?? "")),
  );
  let name = $state("");
  let leaf = $state("");
  let nameTouched = false;
  let type = $state("number");
  let role = $state("value");
  let unit = $state("");
  let labels = $state<Record<string, string>>({});
  let read = $state(true);
  let write = $state(true);
  let initial = $state(valueText(optionDefaultValue("number")));
  let valueTouched = false;
  let busy = $state(false);
  let error = $state("");

  const roles = $derived(stateRoles(objects, role));
  const optionId = $derived(groupId ? `${groupId}.${leaf.trim()}` : "");
  const group = $derived(groups.find((entry) => entry.id === groupId));

  function setName(value: string): void {
    name = value;
    nameTouched = value.trim().length > 0;
    error = "";
  }

  // The ID leads; the name is the readable label until the user edits it.
  function setLeaf(value: string): void {
    leaf = value;
    if (!nameTouched) name = value.split(".").pop() ?? value;
    error = "";
  }

  function setType(value: string): void {
    type = value;
    if (!valueTouched) initial = valueText(optionDefaultValue(value));
    error = "";
  }

  async function create(): Promise<void> {
    const display = name.trim();
    if (!display) {
      error = "Enter the option name.";
      return;
    }
    if (!group) {
      error = "Create a group first.";
      return;
    }
    if (!validOptionLeaf(leaf.trim())) {
      error = "The option ID must be one path segment without dots or spaces.";
      return;
    }
    const problem = availabilityProblems(objects, [optionId], new Set())[0];
    if (problem) {
      error = problem;
      return;
    }
    const parsed = parseValueText(initial, type);
    if ("error" in parsed) {
      error = parsed.error;
      return;
    }
    const states = normalizeStates(labels);
    busy = true;
    error = "";
    try {
      const object = optionStateObject(display, {
        type,
        role,
        unit,
        read,
        write,
        ...(states ? { states } : {}),
      });
      await browserOptionStoreIO.setObject(optionId, object);
      await browserOptionStoreIO.setState(optionId, {
        val: parsed.value,
        ack: true,
        ts: Date.now(),
        from: currentStateFrom(ioBroker.namespace),
      });
      oncreated(optionId);
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape" && !busy) onclose();
  }}
/>

<div class="modal" role="dialog" aria-modal="true" aria-label="New option">
  <div class="modal-card card">
    <h3>New option</h3>
    <p class="hint text-muted">
      A shared state under {rootId}. Logic and tiles reference the full ID.
    </p>

    {#if groups.length === 0}
      <p class="hint text-warning">
        Create a group first — an option lives directly under a group.
      </p>
    {:else}
      <div class="grid">
        <label class="field">
          <span class="label-mono">Group</span>
          <select bind:value={groupId}>
            {#each groups as entry (entry.id)}
              <option value={entry.id}>{entry.name}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          <span class="label-mono">ID</span>
          <span class="prefix-row">
            <code class="prefix">{groupId}.</code>
            <input
              type="text"
              value={leaf}
              oninput={(event) => setLeaf(event.currentTarget.value)}
              placeholder="Solltemperatur"
              autocomplete="off"
            />
          </span>
        </label>
        <label class="field">
          <span class="label-mono">Name</span>
          <input
            value={name}
            oninput={(event) => setName(event.currentTarget.value)}
            placeholder="Solltemperatur"
          />
        </label>
        <label class="field">
          <span class="label-mono">Type</span>
          <select value={type} onchange={(e) => setType(e.currentTarget.value)}>
            {#each TYPES as entry (entry)}
              <option value={entry}>{entry}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          <span class="label-mono">Role</span>
          <RoleSelect
            value={role}
            options={roles}
            {type}
            label="Role"
            onchange={(next) => (role = next)}
          />
        </label>
        <label class="field">
          <span class="label-mono">Unit</span>
          <input bind:value={unit} />
        </label>
        <label class="field wide">
          <span class="label-mono">Initial value</span>
          <input
            value={initial}
            oninput={(event) => {
              valueTouched = true;
              initial = event.currentTarget.value;
              error = "";
            }}
          />
        </label>
      </div>

      <StateLabelsEditor
        value={labels}
        onChange={(next) => (labels = next ?? {})}
      />

      <div class="checks">
        <label class="check">
          <input type="checkbox" bind:checked={read} />
          <span>Read</span>
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={write} />
          <span>Write</span>
        </label>
      </div>
    {/if}

    {#if error}<p class="hint text-danger">{error}</p>{/if}

    <div class="actions">
      <button type="button" class="btn" onclick={onclose}>Cancel</button>
      <button
        type="button"
        class="btn btn-primary"
        disabled={busy || groups.length === 0}
        onclick={() => void create()}>{busy ? "Creating…" : "Create"}</button
      >
    </div>
  </div>
</div>

<style>
  .modal {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 900;
    padding: 1rem;
  }

  .modal-card {
    width: min(620px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .modal-card h3 {
    margin: 0;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .wide {
    grid-column: 1 / -1;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .prefix-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .prefix {
    max-width: 12rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: var(--body-sm);
  }

  .prefix-row input {
    flex: 1 1 auto;
    min-width: 0;
  }

  .checks {
    display: flex;
    gap: 1rem;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  @media (max-width: 520px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
