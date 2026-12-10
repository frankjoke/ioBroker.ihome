<script lang="ts">
  import { backgroundCss } from "#lib/config/appearance.ts";
  import { resolvePage, type ResolvedTile } from "#lib/config/pages-ops.ts";
  import { layoutSection, modulesFor } from "#lib/config/section-layout.ts";
  import { effectiveSpan } from "#lib/config/template-ops.ts";
  import {
    BREAKPOINTS,
    breakpointFor,
    type Breakpoint,
  } from "#lib/config/size-ops.ts";
  import { effectiveUi, scaledTile } from "#lib/config/ui-settings.ts";
  import { getSettings } from "#lib/stores/settings.svelte.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import GroupSection from "./GroupSection.svelte";
  import type { Page } from "#lib/types/display.ts";

  let { page, stable = false }: { page: Page; stable?: boolean } = $props();

  const local = $derived(isLocalUi());

  // The breakpoint follows the *container*, not the window: the display is the
  // whole window on the wall, but the layout sheet renders it beside/in front of
  // an editor, and it must reflow into what it actually gets. While the sheet
  // narrows the display, `stable` keeps the window's breakpoint so opening the
  // editor does not change the tiles' predefined size — the layout wraps into
  // the narrower area instead.
  let width = $state(1400);
  let windowWidth = $state(1400);
  $effect(() => {
    windowWidth = window.innerWidth;
    const onResize = () => (windowWidth = window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  const bp = $derived<Breakpoint>(
    breakpointFor(stable ? windowWidth : width),
  );
  const def = $derived(
    BREAKPOINTS.find((b) => b.name === bp) ?? BREAKPOINTS[0],
  );

  // A section renders its placements, in order — not the filter it came from (A8).
  const groups = $derived(
    resolvePage(page, (placement) => local || placement.tile?.secured !== true),
  );

  const ui = $derived(effectiveUi(getSettings()));
  /** The 1×1 module at the installation's scale (ui-settings.ts). */
  const moduleSize = $derived(scaledTile(def, ui.tileScale));

  // A phone spends as little room as it can on margins: 4px each side, and the
  // section's own box shrinks with it (GroupSection). Every other breakpoint
  // keeps 8px/14px.
  const phone = $derived(bp === "phone");
  const pagePad = $derived(phone ? 4 : 8);
  // How many tile modules fit on one line at this width — the page's padding,
  // the section's padding/border box and the grid gap (6px), matching the CSS
  // below.
  const maxModules = $derived(
    modulesFor(width, moduleSize.w, 6, pagePad * 2 + (phone ? 10 : 14)),
  );
  /** A tile's width in modules — the *same* calculation the tile renders with. */
  const spanOf = (t: ResolvedTile): number =>
    effectiveSpan(t.placement.tile, bp).w;
  // The pass interprets the tree: which row/column each tile gets, and how wide
  // each section is (as wide as its tiles need).
  const sections = $derived(
    groups.map((g) => layoutSection(g.group, g.tiles, spanOf, maxModules)),
  );
  /** A page with one populated section renders its tiles directly on the page. */
  const singleSection = $derived(
    sections.length === 1 && sections[0].tiles.length > 0,
  );
  /** The bare section has no border/padding decoration to subtract. */
  const bareModules = $derived(modulesFor(width, moduleSize.w, 6, pagePad * 2));

  const pageStyle = $derived(
    `--tile-w: ${moduleSize.w}px; --tile-h: ${moduleSize.h}px; --page-pad: ${pagePad}px; ${backgroundCss(page.background)}`,
  );
</script>

<div class="page" style={pageStyle} bind:clientWidth={width}>
  {#if groups.length === 0}
    <p class="empty text-muted">This page has no devices yet.</p>
  {/if}

  {#each sections as s (s.group.id)}
    {#if s.group.newLine}
      <!-- A full-width, zero-height item: it pushes everything after it onto a
           new line, and the section keeps its own width (review I6). -->
      <div class="break" aria-hidden="true"></div>
    {/if}
    <GroupSection
      group={s.group}
      tiles={s.tiles}
      modules={singleSection ? bareModules : s.modules}
      {bp}
      pageId={page.id}
      bare={singleSection}
    />
  {/each}
</div>

<style>
  .page {
    /* Sections flow at every width: as many per row as the width allows, the
       rest wrap. A phone is a narrow desktop, not a one-section column. */
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    /* Lines keep their content height instead of stretching to fill the page;
       a blank band would otherwise appear before the next row. */
    align-content: flex-start;
    gap: 1.25rem;
    flex: 1 1 auto;
    min-height: 0;
    /* A phone's margin is 4px (see pagePad above). */
    padding: var(--page-pad, 8px);
    /* A User Interface default (ui-settings.ts); an explicit page background
       is inline and wins. */
    background-color: var(--ui-page-bg, transparent);
  }

  /* A `newLine` section is preceded by this: full width, no height, so the
     section itself starts on a fresh line at its own width. */
  .break {
    flex-basis: 100%;
    height: 0;
    margin: 0;
  }

  .empty {
    padding: 2rem;
    text-align: center;
  }
</style>
