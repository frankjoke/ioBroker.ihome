<script lang="ts">
  import { untrack } from "svelte";
  import HelpSection from "#lib/components/templates/HelpSection.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import { OPTIONS_GUIDE } from "#lib/config/page-guides.ts";

  let {
    rootId,
    name,
    groupCount,
    optionCount,
    onsave,
    onaddgroup,
    onrenameid,
    ondelete,
    ondirty,
  }: {
    rootId: string;
    name: string;
    groupCount: number;
    optionCount: number;
    onsave: (name: string) => Promise<void>;
    onaddgroup?: () => void;
    onrenameid?: () => void;
    ondelete?: () => void;
    ondirty?: (dirty: boolean) => void;
  } = $props();

  let draft = $state(untrack(() => name));
  let saved = $state(untrack(() => name));
  let helpOpen = $state(false);
  let busy = $state(false);
  let error = $state("");

  const dirty = $derived(draft !== saved);

  // A rename or another tab can refresh the root name; keep an unsaved draft.
  $effect(() => {
    const next = name;
    untrack(() => {
      if (next !== saved && draft === saved) {
        saved = next;
        draft = next;
      }
    });
  });

  $effect(() => {
    ondirty?.(dirty);
  });

  async function save(): Promise<void> {
    const value = draft.trim();
    if (!value) {
      error = "The options display name must not be empty.";
      return;
    }
    busy = true;
    error = "";
    try {
      await onsave(value);
      saved = value;
      draft = value;
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      busy = false;
    }
  }

  function cancel(): void {
    draft = saved;
    error = "";
  }

  export function reset(): void {
    draft = saved;
    error = "";
  }
</script>

<div class="item page-head" class:open={helpOpen}>
  <div class="item-line">
    <span class="material-symbols-outlined page-icon" aria-hidden="true"
      >tune</span
    >
    <input
      class="name-input"
      bind:value={draft}
      aria-label="Options display name"
      placeholder="iHome.Options"
    />
    <span class="hint text-muted"
      >{groupCount} groups · {optionCount} options</span
    >
    <span class="hint text-muted mono root-id">{rootId}</span>
    <span class="item-actions">
      {#if dirty}
        <button
          type="button"
          class="btn btn-sm"
          disabled={busy}
          onclick={cancel}>Cancel</button
        >
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={busy}
          onclick={() => void save()}>{busy ? "Saving…" : "Save"}</button
        >
      {/if}
      {#if onaddgroup}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={onaddgroup}
        >
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          Group
        </button>
      {/if}
      <IconButton
        icon="help"
        label="Options help"
        active={helpOpen}
        onclick={() => (helpOpen = !helpOpen)}
      />
      <IconButton
        icon="fingerprint"
        label="Rename options id"
        disabled={!onrenameid}
        onclick={() => onrenameid?.()}
      />
      <IconButton
        icon="delete"
        label="Delete options store"
        danger
        disabled={!ondelete}
        onclick={() => ondelete?.()}
      />
    </span>
  </div>
  {#if helpOpen}
    <div class="item-editor">
      <HelpSection help={OPTIONS_GUIDE} static plain />
    </div>
  {/if}
  {#if error}<p class="hint text-danger header-error">{error}</p>{/if}
</div>

<style>
  .page-icon {
    font-size: 20px;
    color: var(--primary-color);
    font-variation-settings:
      "FILL" 1,
      "wght" 700;
  }

  .item.page-head {
    background: var(--row-hover);
  }

  .root-id {
    max-width: 22rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .header-error {
    margin: 0;
    padding: 0 0.5rem 0.35rem;
  }

  @media (max-width: 640px) {
    .root-id {
      display: none;
    }
  }
</style>
