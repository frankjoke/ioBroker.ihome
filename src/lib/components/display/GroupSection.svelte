<script lang="ts">
  import { backgroundCss } from "#lib/config/appearance.ts";
  import type { Group } from "#lib/types/display.ts";
  import type { ResolvedTile } from "#lib/config/pages-ops.ts";
  import type { Breakpoint } from "#lib/config/size-ops.ts";
  import { requestLayoutConfig, wantsTileConfig } from "#lib/pages.js";
  import { openSheetGated, sheet } from "#lib/stores/sheet.svelte.js";
  import EditingOutline from "./EditingOutline.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import Tile from "./Tile.svelte";

  let {
    group,
    tiles,
    modules = 0,
    bp,
    pageId,
    bare = false,
    preview = false,
  }: {
    group: Group;
    tiles: ResolvedTile[];
    /** The section's width in tile modules from the layout pass; 0 → fluid. */
    modules?: number;
    bp: Breakpoint;
    pageId: string;
    /** The page has one populated section: render its tiles without chrome. */
    bare?: boolean;
    /** Preview only: never paints the editor's selection outline. */
    preview?: boolean;
  } = $props();

  /** The layout editor's selected section: `app.css` paints the marching outline. */
  const editingTarget = $derived(
    sheet.open &&
      !preview &&
      sheet.selection?.kind === "section" &&
      sheet.selection.pageId === pageId &&
      sheet.selection.sectionId === group.id,
  );

  /**
   * The section is exactly as wide as its tiles need (the pass decided), plus
   * its own decoration: every section reserves the border/padding box, so a
   * bordered section's tiles start at the same y as an unbordered one's. The
   * width calc adds the same 14px (`box-sizing: border-box`).
   */
  // The section's horizontal padding/border box: narrower on a phone, so the
  // page's column count (PageView) has to use the same number.
  const decoration = $derived(bp === "phone" ? 10 : 14);
  const width = $derived(
    !bare && modules > 0
      ? `width: calc(${modules} * var(--tile-w, 57px) + ${modules - 1} * 6px + ${decoration}px);`
      : "",
  );
  const background = $derived(
    !bare && group.appearance?.background
      ? backgroundCss(group.appearance.background)
      : "",
  );

  /** Ctrl/Cmd+click the section header → open this section in the layout
   *  editor. A gated entrance: the pencil lock asks for the PIN first. */
  function onTitleClick(event: MouseEvent) {
    if (!wantsTileConfig(event)) return;
    event.preventDefault();
    event.stopPropagation();
    requestLayoutConfig({ pageId, sectionId: group.id });
    openSheetGated();
  }
</script>

<section
  class="group"
  data-section-box=""
  data-page-id={pageId}
  data-section-id={group.id}
  class:bordered={group.appearance?.border === true}
  class:new-line={group.newLine === true}
  class:phone={bp === "phone"}
  class:bare
  class:editing-selected={editingTarget}
  style="{background} {width}"
>
  {#if editingTarget}
    <EditingOutline />
  {/if}
  {#if group.title && !bare}
    <!-- Ctrl/Cmd+click is a power-user shortcut on a heading, not a control; the
         layout editor stays reachable via the AppBar pencil, so no key handler. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <h2
      class="group-title"
      data-section-title=""
      data-page-id={pageId}
      data-section-id={group.id}
      onclick={onTitleClick}
    >
      {#if group.icon}<span class="group-icon"
          ><Icon value={group.icon} size={18} /></span
        >{/if}
      <span>{group.title}</span>
    </h2>
  {/if}

  <div
    class="grid"
    style={!bare && modules > 0
      ? `grid-template-columns: repeat(${modules}, var(--tile-w, 57px));`
      : ""}
  >
    {#each tiles as t (t.placement.id)}
      <Tile
        placement={t.placement}
        {bp}
        limit={modules}
        newLine={t.placement.newLine === true}
        anchor={{ pageId, sectionId: group.id, placementId: t.placement.id }}
        {preview}
      />
    {/each}
  </div>
</section>

<style>
  .group {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    /* A flow item: as wide as its tiles need and no wider, so the next section
       starts right after it. No grow — a section never stretches to fill the
       space beside it. */
    flex: 0 1 auto;
    min-width: min(100%, var(--tile-w, 57px));
    max-width: 100%;
    /* Every section reserves the same border/padding box, so tiles in bordered
       and unbordered sections start at the same y. */
    box-sizing: border-box;
    padding: 4px 6px 6px;
    border: 1px solid transparent;
    border-radius: var(--border-radius-md, 12px);
    /* A User Interface default (ui-settings.ts); an explicit background is
       inline and wins. */
    background-color: var(--ui-section-bg, transparent);
  }

  /* `appearance.border: true` draws the section's box; absent is today's look. */
  .group.bordered {
    border-color: var(--border-color);
  }

  /* A page with one populated section skips the section box entirely. */
  .group.bare {
    flex: 1 1 100%;
    min-width: 0;
    max-width: 100%;
    padding: 0;
    border: none;
    background: transparent;
  }

  .group.bare .grid {
    /* Fixed module columns: a narrow display wraps tiles onto the next line
       instead of squeezing every tile's predefined width. */
    grid-template-columns: repeat(auto-fill, var(--tile-w, 57px));
  }

  /* A phone gives the tiles the margin (see PageView's pagePad). */
  .group.phone {
    padding-left: 4px;
    padding-right: 4px;
  }

  .group-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.25rem 0 0;
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .group-icon {
    display: inline-flex;
    color: var(--text-muted);
  }

  .grid {
    display: grid;
    gap: 6px;
    /* Fixed module columns: a tile keeps its predefined width; when the view
       narrows, the grid wraps instead of squeezing the columns. */
    grid-template-columns: repeat(auto-fill, var(--tile-w, 57px));
    /* The row height is a *minimum*: a tile with more content grows rather than
       clipping its values (font and icon sizes never shrink). */
    grid-auto-rows: minmax(var(--tile-h, 54px), auto);
  }
</style>
