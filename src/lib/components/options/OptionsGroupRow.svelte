<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import type { OptionGroup } from "#lib/config/options.ts";

  let {
    group,
    open,
    onopen,
    onclose,
    onrename,
    onadd,
    onrenameid,
    ondelete,
    ondirty,
    children,
  }: {
    group: OptionGroup;
    open: boolean;
    onopen: () => void;
    onclose: () => void;
    onrename: (name: string) => Promise<void>;
    onadd: () => void;
    onrenameid?: () => void;
    ondelete: () => void;
    ondirty?: (dirty: boolean) => void;
    children?: Snippet;
  } = $props();

  let draft = $state(untrack(() => group.name));
  let saved = $state(untrack(() => group.name));
  let busy = $state(false);
  let error = $state("");

  const dirty = $derived(open && draft !== saved);

  // A display-name save from another tab keeps an unsaved draft intact.
  $effect(() => {
    const next = group.name;
    untrack(() => {
      if (!open && next !== saved) {
        saved = next;
        draft = next;
      }
    });
  });

  $effect(() => {
    ondirty?.(dirty);
  });

  // Closing discards the name draft; reopening starts from the saved name.
  $effect(() => {
    if (!open) {
      untrack(() => {
        draft = saved;
        error = "";
      });
    }
  });

  function onLine(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    if (open) onclose();
    else onopen();
  }

  async function save(): Promise<void> {
    const value = draft.trim();
    if (!value) {
      error = "The group name must not be empty.";
      return;
    }
    busy = true;
    error = "";
    try {
      await onrename(value);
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
    onclose();
  }
</script>

<div class="item" class:open>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="item-line" onclick={onLine}>
    <span class="kind" aria-hidden="true">
      <span class="material-symbols-outlined">folder</span>
    </span>
    {#if open}
      <input
        class="name-input"
        bind:value={draft}
        aria-label="Group display name"
        placeholder="Group"
      />
    {:else}
      <button type="button" class="name" aria-expanded={open} onclick={onopen}>
        {group.name || "(unnamed)"}
      </button>
    {/if}
    <span class="hint text-muted"
      >{group.options.length}
      {group.options.length === 1 ? "option" : "options"}</span
    >
    <span class="item-actions">
      {#if open}
        <button type="button" class="btn btn-sm" disabled={busy} onclick={cancel}
          >Cancel</button
        >
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={busy || !dirty}
          onclick={() => void save()}>{busy ? "Saving…" : "Save"}</button
        >
      {/if}
      <IconButton
        icon="add"
        label={`Add option to ${group.name}`}
        onclick={onadd}
      />
      <IconButton
        icon="fingerprint"
        label="Rename group id"
        disabled={!onrenameid}
        onclick={() => onrenameid?.()}
      />
      <IconButton
        icon="delete"
        label={`Delete group ${group.name}`}
        danger
        onclick={ondelete}
      />
    </span>
  </div>
  {#if open}
    <div class="item-editor">
      {@render children?.()}
    </div>
  {/if}
  {#if error}<p class="hint text-danger row-error">{error}</p>{/if}
</div>

<style>
  .kind {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
  }

  .kind .material-symbols-outlined {
    font-size: 18px;
  }

  .row-error {
    margin: 0;
    padding: 0 0.5rem 0.35rem;
  }
</style>
