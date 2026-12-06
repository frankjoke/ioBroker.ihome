import { createLongPress } from "#lib/utils/long-press.ts";
import { copyText } from "#lib/utils/clipboard.ts";
import { toast } from "#lib/stores/toasts.svelte.ts";
import { requestStateConfig } from "#lib/pages.js";
import { appBase } from "#lib/config/app-base.ts";

export interface StateIdMenuTarget {
  x: number;
  y: number;
  id: string;
}

/** The one state-id menu shared by every field in the current document. */
export const stateIdMenu = $state<{ target: StateIdMenuTarget | null }>({
  target: null,
});

export function openStateIdMenu(x: number, y: number, id: string): void {
  if (!id) return;
  stateIdMenu.target = { x, y, id };
}

export function closeStateIdMenu(): void {
  stateIdMenu.target = null;
}

export async function copyStateId(id: string): Promise<void> {
  if (await copyText(id)) {
    toast.success(`Copied ${id}`, { key: "state-id-copy" });
  } else {
    toast.error("Could not copy the state id");
  }
}

/** Open the main UI's States editor at this id in a new tab. */
export function openStateEditor(id: string): void {
  if (!id) return;
  requestStateConfig(id);
  globalThis.window.open(`${appBase()}#/tool/workbench?tab=states`, "_blank");
}

/**
 * Attach the shared state-id menu to any element that displays one id.
 * `contextmenu` covers mouse/pen; a 500 ms touch press covers tablets.
 */
export function stateIdRef(node: HTMLElement, id: string) {
  let current = id;
  const long = createLongPress({
    onTrigger: (x, y) => openStateIdMenu(x, y, current),
  });

  function contextmenu(event: MouseEvent): void {
    if (!current) return;
    event.preventDefault();
    event.stopPropagation();
    openStateIdMenu(event.clientX, event.clientY, current);
  }

  function pointerdown(event: PointerEvent): void {
    if (!current || event.pointerType === "mouse") return;
    long.down(event.clientX, event.clientY);
  }

  function pointermove(event: PointerEvent): void {
    if (event.pointerType === "mouse") return;
    long.move(event.clientX, event.clientY);
  }

  function click(event: MouseEvent): void {
    if (!long.consume()) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function cancel(): void {
    long.cancel();
  }

  node.addEventListener("contextmenu", contextmenu);
  node.addEventListener("pointerdown", pointerdown);
  node.addEventListener("pointermove", pointermove);
  node.addEventListener("pointerup", cancel);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("pointerleave", cancel);
  node.addEventListener("click", click, true);
  // A touch press is a menu gesture here, not a text selection.
  const previousSelect = node.style.userSelect;
  node.style.userSelect = "none";
  node.style.setProperty("-webkit-touch-callout", "none");

  return {
    update(next: string): void {
      current = next;
    },
    destroy(): void {
      long.cancel();
      node.removeEventListener("contextmenu", contextmenu);
      node.removeEventListener("pointerdown", pointerdown);
      node.removeEventListener("pointermove", pointermove);
      node.removeEventListener("pointerup", cancel);
      node.removeEventListener("pointercancel", cancel);
      node.removeEventListener("pointerleave", cancel);
      node.removeEventListener("click", click, true);
      node.style.userSelect = previousSelect;
      node.style.removeProperty("-webkit-touch-callout");
    },
  };
}
