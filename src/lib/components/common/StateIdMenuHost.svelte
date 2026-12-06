<script lang="ts">
  import ContextMenu from "./ContextMenu.svelte";
  import {
    closeStateIdMenu,
    copyStateId,
    openStateEditor,
    stateIdMenu,
  } from "./state-id-menu.svelte.ts";
</script>

{#if stateIdMenu.target}
  {@const target = stateIdMenu.target}
  <ContextMenu
    x={target.x}
    y={target.y}
    heading={target.id}
    label="State id"
    items={[
      {
        id: "copy",
        label: "Copy state ID",
        icon: "content_copy",
        run: () => void copyStateId(target.id),
      },
      {
        id: "open",
        label: "Open in state editor",
        icon: "database",
        run: () => openStateEditor(target.id),
      },
      {
        id: "cancel",
        label: "Cancel",
        icon: "close",
        run: () => {},
      },
    ]}
    onclose={closeStateIdMenu}
  />
{/if}
