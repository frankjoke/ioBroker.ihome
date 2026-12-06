<script lang="ts">
  import { tileTitle } from "#lib/config/template-ops.ts";
  import ModalPanel from "./ModalPanel.svelte";
  import { onDestroy } from "svelte";
  import { clampPanelOffset } from "#lib/utils/panel-drag.ts";
  import type { EnrichedDevice, SlotControl } from "#lib/types/device.ts";
  import type { Background, Slot } from "#lib/types/display.ts";
  import type { ResolvedBadge, ResolvedStyle } from "#lib/config/rule-ops.ts";
  import type { ChartSeries } from "#lib/config/tile-parts.ts";

  let {
    device,
    title,
    background,
    rows,
    badges,
    headIcon,
    headValue,
    inline = false,
    onClose,
  }: {
    device: EnrichedDevice;
    /** The tile's title: the modal shows the name the tile shows (A34). */
    title?: string;
    /** The tile's painted background; the panel shares it (A34). */
    background?: Background;
    /** The slots that live in the modal, resolved and styled by the tile (A34). */
    rows: {
      slot: Slot;
      control?: SlotControl;
      style: ResolvedStyle;
      /** The row's own icon (A54), resolved by the tile. */
      icon?: { glyph: string; color?: string; disabled?: boolean };
      /** The row's own chart (A62), resolved by the tile. */
      spark?: ChartSeries;
      /** Set when the slot is the tile's action — then it stays a button. */
      onPrimary?: () => void;
    }[];
    /** The badges that live (also) in the modal (A34). */
    badges?: ResolvedBadge[];
    /** The headline slot's icon (A54): the detail page greets the name with it. */
    headIcon?: { glyph: string; color?: string; disabled?: boolean };
    /** The headline's reading, for an HTML icon's `{{$value}}`. */
    headValue?: unknown;
    /** Shown *non-modally* (`show()`): it does not block the page, which is what
     *  the layout sheet wants — the modal view is something to look at while
     *  editing, not something that stops the editing. */
    inline?: boolean;
    onClose: () => void;
  } = $props();

  let el = $state<HTMLDialogElement | null>(null);
  /** Where the user has dragged the modal from its centred position. */
  let offset = $state({ x: 0, y: 0 });
  let dragging = $state(false);
  let dragHeader: HTMLElement | null = null;
  let dragStart = { x: 0, y: 0, ox: 0, oy: 0 };

  function startDrag(event: PointerEvent) {
    if (inline || event.button !== 0 || !el) return;
    const target = event.target as HTMLElement;
    const header = target.closest(".panel-head") as HTMLElement | null;
    // Buttons and fields in the header keep their own pointer behaviour.
    if (!header || target.closest("button, input, select, textarea, a, label"))
      return;
    event.preventDefault();
    dragging = true;
    dragHeader = header;
    dragStart = {
      x: event.clientX,
      y: event.clientY,
      ox: offset.x,
      oy: offset.y,
    };
    try {
      header.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events have no active pointer to capture.
    }
    header.addEventListener("pointermove", moveDrag);
    header.addEventListener("pointerup", endDrag);
    header.addEventListener("pointercancel", endDrag);
  }

  function moveDrag(event: PointerEvent) {
    if (!dragging || !el) return;
    offset = clampPanelOffset(
      dragStart.ox + event.clientX - dragStart.x,
      dragStart.oy + event.clientY - dragStart.y,
      {
        panelWidth: el.offsetWidth,
        panelHeight: el.offsetHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
    );
  }

  function endDrag(event?: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    if (dragHeader) {
      dragHeader.removeEventListener("pointermove", moveDrag);
      dragHeader.removeEventListener("pointerup", endDrag);
      dragHeader.removeEventListener("pointercancel", endDrag);
      if (event) {
        try {
          dragHeader.releasePointerCapture(event.pointerId);
        } catch {
          // Capture was already released with the pointer.
        }
      }
      dragHeader = null;
    }
  }

  onDestroy(() => endDrag());

  // Native <dialog>: showModal() gives focus trapping, Esc handling and focus
  // restoration for free — less code and fewer bugs than a hand-rolled trap.
  // `inline` (the layout sheet's modal view) uses show() instead: the same
  // dialog, non-modal, so the page behind it stays usable.
  $effect(() => {
    offset = { x: 0, y: 0 };
    if (inline) el?.show();
    else el?.showModal();
  });

  function onBackdrop(e: MouseEvent) {
    if (e.target === el) onClose();
  }
</script>

<dialog
  bind:this={el}
  class="modal"
  class:inline
  class:dragging
  style:transform={offset.x || offset.y
    ? `translate(${offset.x}px, ${offset.y}px)`
    : undefined}
  aria-label={title || tileTitle(device)}
  onclick={onBackdrop}
  onclose={onClose}
  onpointerdown={startDrag}
>
  <ModalPanel
    {device}
    {title}
    {background}
    {rows}
    {badges}
    {headIcon}
    {headValue}
    {onClose}
    bodyMaxHeight="70vh"
  />
</dialog>

<style>
  .modal {
    width: min(560px, 94vw);
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-color);
    /* The layout sheet renders the display inert so a stray tap cannot switch a
       lamp — but the modal it opens must stay usable (spike C). */
    pointer-events: auto;
  }

  /* The header is the drag handle; the rows below keep their own gestures. */
  .modal:not(.inline) :global(.panel-head) {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .modal.dragging :global(.panel-head) {
    cursor: grabbing;
  }

  /* Non-modal: no top layer, so it must place itself. Centred in the viewport by
     default; the layout sheet narrows that to the display area it leaves over. */
  .modal.inline {
    position: fixed;
    inset: 0;
    height: fit-content;
    max-height: 90vh;
    margin: auto;
  }

  .modal::backdrop {
    background: rgba(0, 0, 0, 0.4);
  }
</style>
