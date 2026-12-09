<script lang="ts">
  import { untrack } from "svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { stateRoles } from "#lib/config/state-settings.ts";
  import RoleSelect from "#lib/components/common/RoleSelect.svelte";
  import IconPicker from "#lib/components/common/IconPicker.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import { objectIconStoreValue } from "#lib/config/icon-ops.ts";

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
    oncreated,
    onclose,
    mode = "state",
    initialId = "0_userdata.0.",
    initialObjectType = "channel",
    lockObjectType = false,
    validate,
  }: {
    oncreated: (id: string) => void;
    onclose: () => void;
    /** "folder" creates a grouping object (channel/device/folder), not a state. */
    mode?: "state" | "folder";
    initialId?: string;
    initialObjectType?: "channel" | "device" | "folder";
    lockObjectType?: boolean;
    validate?: (id: string) => string | undefined;
  } = $props();

  let id = $state(untrack(() => initialId));
  let objectType = $state<"channel" | "device" | "folder">(
    untrack(() => initialObjectType),
  );
  let icon = $state("");
  let pickingIcon = $state(false);
  let name = $state("");
  let nameTouched = false;
  let type = $state("number");
  let role = $state("value");
  let unit = $state("");
  let read = $state(true);
  let write = $state(true);
  let busy = $state(false);
  let error = $state("");

  const objects = $derived(ioBroker.objects as unknown as Map<string, any>);
  const roles = $derived(stateRoles(objects, role));

  function idChanged(value: string): void {
    id = value;
    if (!nameTouched) {
      const last = value.split(".").filter(Boolean).at(-1) ?? "";
      if (last && last !== "0") name = last;
    }
  }

  async function create(): Promise<void> {
    const stateId = id.trim();
    if (!stateId) {
      error = mode === "folder" ? "Enter the folder id." : "Enter a state id.";
      return;
    }
    if (!name.trim()) {
      error =
        mode === "folder" ? "Enter the folder name." : "Enter a state name.";
      return;
    }
    const problem = validate?.(stateId);
    if (problem) {
      error = problem;
      return;
    }
    if (mode === "folder") {
      busy = true;
      error = "";
      try {
        const object = {
          type: objectType,
          common: {
            name: name.trim(),
            ...(icon.trim() ? { icon: objectIconStoreValue(icon) } : {}),
          },
          native: {},
        };
        await ioBroker.emitAsync("setObject", stateId, object);
        (ioBroker.objects as any)?.update?.(stateId, object);
        oncreated(stateId);
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
      } finally {
        busy = false;
      }
      return;
    }
    busy = true;
    error = "";
    try {
      const reply = (await ioBroker.sendTo(ioBroker.namespace, "states", {
        action: "create",
        id: stateId,
        common: {
          name: name.trim(),
          type,
          role,
          unit,
          read,
          write,
        },
      })) as { ok?: boolean; error?: string } | undefined;
      if (!reply?.ok) {
        throw new Error(reply?.error ?? "The adapter rejected the state.");
      }
      oncreated(stateId);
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

<div
  class="modal"
  role="dialog"
  aria-modal="true"
  aria-label={mode === "folder" ? "New folder" : "New state"}
>
  <div class="modal-card card">
    <h3>{mode === "folder" ? "New folder" : "New state"}</h3>
    <p class="hint text-muted">
      {#if mode === "folder"}
        A grouping object for states, e.g.
        <span class="mono">ihome.0.Devices.Fronius</span>. A channel is the
        usual group; a device marks one physical unit, a folder is the older
        form.
      {:else}
        Create a normal state object. Namespaces such as
        <span class="mono">0_userdata.0</span> are the usual home for user states.
      {/if}
    </p>

    <label class="field">
      <span class="label-mono"
        >{mode === "folder" ? "Folder id" : "State id"}</span
      >
      <input
        class="mono"
        bind:value={id}
        oninput={(event) => idChanged(event.currentTarget.value)}
        placeholder={mode === "folder"
          ? "ihome.0.Devices.Fronius"
          : "0_userdata.0.myState"}
        autocomplete="off"
      />
    </label>

    <div class="grid">
      <label class="field">
        <span class="label-mono">Name</span>
        <input
          value={name}
          oninput={(event) => {
            name = event.currentTarget.value;
            nameTouched = name.trim().length > 0;
          }}
          placeholder="My state"
        />
      </label>
      {#if mode === "folder"}
        {#if !lockObjectType}
          <label class="field">
            <span class="label-mono">Object type</span>
            <select bind:value={objectType}>
              <option value="channel">Channel</option>
              <option value="device">Device</option>
              <option value="folder">Folder</option>
            </select>
          </label>
        {/if}
        <div class="field">
          <span class="label-mono">Icon</span>
          <div class="icon-line">
            {#if icon}
              <span class="icon-preview">
                <Icon value={icon} size={18} />
              </span>
            {/if}
            <button
              type="button"
              class="btn btn-sm"
              onclick={() => (pickingIcon = true)}
              >{icon ? "Change icon…" : "Choose icon…"}</button
            >
            {#if icon}
              <button
                type="button"
                class="btn btn-sm"
                onclick={() => (icon = "")}>Clear</button
              >
            {/if}
          </div>
        </div>
      {:else}
        <label class="field">
          <span class="label-mono">Type</span>
          <select bind:value={type}>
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
      {/if}
    </div>

    {#if mode !== "folder"}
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
        disabled={busy}
        onclick={() => void create()}>{busy ? "Creating…" : "Create"}</button
      >
    </div>
  </div>
</div>

{#if pickingIcon}
  <IconPicker
    {icon}
    onPick={(value) => {
      icon = value;
      pickingIcon = false;
    }}
    onClose={() => (pickingIcon = false)}
  />
{/if}

<style>
  .modal {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    /* The icon picker (z 1000) opens on top of this dialog. */
    z-index: 900;
    padding: 1rem;
  }

  .modal-card {
    width: min(560px, 100%);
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

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .icon-line {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
  }

  .icon-preview {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.8rem;
    height: 1.8rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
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
