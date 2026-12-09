<script lang="ts">
  import { formatValue, idWithName } from "#lib/config/format.ts";
  import type { OptionItem } from "#lib/config/options.ts";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ContextMenu from "#lib/components/common/ContextMenu.svelte";
  import { copyStateId } from "#lib/components/common/state-id-menu.svelte.ts";
  import StateGeneral from "#lib/components/states/StateGeneral.svelte";

  let {
    option,
    live,
    open,
    onopen,
    onclose,
    onrenameid,
    ondelete,
    onchanged,
    ondirty,
  }: {
    option: OptionItem;
    live: any;
    open: boolean;
    onopen: () => void;
    onclose: () => void;
    onrenameid?: () => void;
    ondelete: () => void;
    onchanged: (name?: string) => void;
    ondirty?: (dirty: boolean) => void;
  } = $props();

  let editor = $state<{
    isDirty(): boolean;
    isBusy(): boolean;
    save(): Promise<void>;
    reset(): void;
  } | null>(null);

  let menu = $state<{ x: number; y: number } | null>(null);
  const common = $derived((option.object?.common ?? {}) as Record<string, any>);
  // The shared store prefix is noise in the list; the rest stays the full hint.
  const shownId = $derived(option.id.replace(/^ihome\.meta\./, ""));
  const fullLabel = $derived(idWithName(shownId, option.object));
  const reading = $derived(
    live
      ? formatValue(live.val, common.unit, common.role)
      : String(common.type ?? "state"),
  );

  $effect(() => {
    ondirty?.(open && (editor?.isDirty() ?? false));
  });

  export function isDirty(): boolean {
    return editor?.isDirty() ?? false;
  }

  export function reset(): void {
    editor?.reset();
  }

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

  function cancel(): void {
    editor?.reset();
    onclose();
  }
</script>

<div class="item" class:open>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="item-line"
    title="Right-click for id actions"
    onclick={onLine}
    oncontextmenu={(event) => {
      event.preventDefault();
      event.stopPropagation();
      menu = { x: event.clientX, y: event.clientY };
    }}
  >
    <span class="kind" aria-hidden="true">
      <span class="material-symbols-outlined">tune</span>
    </span>
    {#if open}
      <span class="name">{option.leaf}</span>
    {:else}
      <button type="button" class="name" aria-expanded={open} onclick={onopen}>
        {option.leaf}
      </button>
    {/if}
    <span class="option-id" title={option.id}>{fullLabel}</span>
    <span class="reading mono">{reading}</span>
    <span class="item-actions">
      {#if open}
        <button
          type="button"
          class="btn btn-sm"
          disabled={editor?.isBusy()}
          onclick={cancel}>Cancel</button
        >
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={!editor?.isDirty() || editor?.isBusy()}
          onclick={() => void editor?.save()}
          >{editor?.isBusy() ? "Saving…" : "Save"}</button
        >
      {/if}
      <IconButton
        icon="fingerprint"
        label="Rename option id"
        disabled={!onrenameid}
        onclick={() => onrenameid?.()}
      />
      <IconButton
        icon="delete"
        label={`Delete option ${option.name}`}
        danger
        onclick={ondelete}
      />
    </span>
  </div>
  {#if open}
    <div class="item-editor">
      {#key option.id}
        <StateGeneral
          bind:this={editor}
          id={option.id}
          object={option.object}
          {live}
          {onchanged}
        />
      {/key}
    </div>
  {/if}

  {#if menu}
    <ContextMenu
      x={menu.x}
      y={menu.y}
      heading={shownId}
      label="Option id"
      items={[
        {
          id: "copy",
          label: "Copy id",
          icon: "content_copy",
          run: () => void copyStateId(option.id),
        },
        {
          id: "rename",
          label: "Rename id",
          icon: "fingerprint",
          disabled: !onrenameid,
          run: () => onrenameid?.(),
        },
        {
          id: "delete",
          label: "Delete option",
          icon: "delete",
          danger: true,
          run: ondelete,
        },
      ]}
      onclose={() => (menu = null)}
    />
  {/if}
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

  .name {
    overflow-wrap: anywhere;
  }

  .option-id {
    min-width: 0;
    font-size: var(--body-sm);
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .reading {
    white-space: nowrap;
  }
</style>
