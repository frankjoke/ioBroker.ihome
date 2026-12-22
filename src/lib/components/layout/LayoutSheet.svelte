<script lang="ts">
  import { onMount, untrack } from "svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import NameModal from "#lib/components/common/NameModal.svelte";
  import Tile from "#lib/components/display/Tile.svelte";
  import { breakpointFor, type Breakpoint } from "#lib/config/size-ops.ts";
  import LayoutDetails from "#lib/components/layout/LayoutDetails.svelte";
  import MoveSectionModal from "#lib/components/layout/MoveSectionModal.svelte";
  import MoveTileModal from "#lib/components/layout/MoveTileModal.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import TemplateSuggestionModal from "#lib/components/templates/TemplateSuggestionModal.svelte";
  import TemplateTileModal from "#lib/components/templates/TemplateTileModal.svelte";
  import { takeRequestedLayout } from "#lib/pages.js";
  import {
    addPage,
    addSection,
    appendPlacement,
    appendTile,
    deletePage,
    deletePlacement,
    deleteSection,
    duplicatePlacement,
    duplicateSection,
    movePlacement,
    movePage,
    moveSection,
    moveSectionToPage,
    pageTitleTaken,
    patchPlacement,
    sectionTitleTaken,
    uniqueTileTitle,
    type LayoutSelection,
    type PlacementAnchor,
  } from "#lib/config/layout-ops.ts";
  import {
    addSlot,
    editTile,
    withPlacementDefaults,
  } from "#lib/config/tile-ops.ts";
  import {
    applyTileSeed,
    autoFillRoles,
    materializeTemplateTileFromFills,
    materializeTemplateTileFromState,
    materializedTileConfig,
    type MaterializedTile,
    slotFromState,
    slotKindForWidget,
    templateTileSeed,
    tileSeed,
  } from "#lib/config/slot-create.ts";
  import { widgetForState } from "#lib/config/slot-source.ts";
  import {
    resolveTemplateReference,
    type TemplateReference,
  } from "#lib/config/template-reference.ts";
  import {
    suggestTemplatesForState,
    type TemplateSuggestion,
  } from "#lib/config/template-suggest.ts";
  import { PRESETS } from "#lib/config/presets.ts";
  import { getLogicDocument } from "#lib/stores/logics.svelte.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { newId } from "#lib/utils/ids.ts";
  import { nextAfterRemoval } from "#lib/utils/list-selection.ts";
  import {
    sheetCursor,
    restoreSelection,
    tileLabel,
  } from "#lib/config/sheet-cursor.ts";
  import {
    commitLayout,
    getLayoutSaveFailed,
    getPageRegistry,
    isLayoutWritable,
  } from "#lib/stores/pages.svelte.js";
  import { getTemplateRegistry } from "#lib/stores/templates.svelte.js";
  import ContextMenu from "#lib/components/common/ContextMenu.svelte";
  import {
    layoutMenuItems,
    layoutMenuTargetKind,
    type LayoutMenuId,
  } from "#lib/config/layout-menu.ts";
  import {
    ensurePluginContributions,
    getPluginContributions,
    pluginContributionsProblem,
  } from "#lib/stores/plugin-contributions.svelte.ts";
  import { getPluginsVersion } from "#lib/stores/plugins.svelte.ts";
  import {
    createOverrideEnsurer,
    getOverrideRegistry,
    type OverrideEnsurer,
  } from "#lib/stores/overrides.svelte.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import { sheet } from "#lib/stores/sheet.svelte.ts";
  import { readLastLayout, writeLastLayout } from "#lib/stores/last-layout.ts";
  import type { PageRegistry, Placement, Slot } from "#lib/types/display.ts";
  import type { Template } from "#lib/types/display.ts";

  let {
    pageId = "",
    onPage,
    onClose,
    picked,
  }: {
    /** The display's page: the sheet's cursor page is the display's page (A45). */
    pageId?: string;
    onPage: (id: string) => void;
    onClose: () => void;
    /** The tile or section a click in the display landed on (A48). */
    picked?: LayoutSelection | null;
  } = $props();

  let selection = $state<LayoutSelection | null>(sheet.selection);
  /** Read before the save effect can overwrite it with the display's page. */
  const rememberedSelection = readLastLayout();
  /** While a remembered/requested target is being applied, the display page
   *  must not pull the cursor back to the page it was on. */
  let restoring = $state(!!(sheet.selection ?? rememberedSelection));
  let pendingDelete = $state<LayoutSelection | null>(null);
  /** The edit-mode pointer menu, positioned in viewport coordinates. */
  let menu = $state<{
    x: number;
    y: number;
    target: LayoutSelection | null;
  } | null>(null);
  /** The '+' asks for a name first; nothing is created until it is submitted. */
  let pendingCreate = $state<
    { kind: "page" } | { kind: "section"; pageId: string } | null
  >(null);
  let tileMoveOpen = $state(false);
  let pickerFor = $state<
    | { kind: "slot"; anchor: PlacementAnchor; at?: number }
    | { kind: "newTile"; pageId: string; sectionId: string; at?: number }
    | null
  >(null);
  let pendingTileState = $state<{
    reference: TemplateReference;
    suggestions: TemplateSuggestion[];
    pageId: string;
    sectionId: string;
    at?: number;
  } | null>(null);
  let pendingTemplate = $state<{
    template: Template;
    pageId: string;
    sectionId: string;
    at?: number;
  } | null>(null);
  let actionError = $state("");

  const registry = $derived(getPageRegistry());
  const saveFailed = $derived(getLayoutSaveFailed());
  // No document has been read (or it is unreadable): every write is refused, so
  // the editor says so rather than looking like it works.
  const writable = $derived(isLayoutWritable());
  const local = $derived(isLocalUi());

  $effect(() => {
    getPluginsVersion();
    void ensurePluginContributions();
  });

  /** Plugin tiles carry their plugin name so the picker's label is clear. */
  const pluginTiles = $derived(
    getPluginContributions().tiles.map((entry) => ({
      ...entry.value,
      name: `${entry.value.name} — ${entry.plugin.name}`,
    })),
  );
  const pluginProblems = $derived(pluginContributionsProblem());
  /** A secured tile is local-only, in the sheet as on the display. */
  const visibleTile = (_placement: Placement) => true;
  const allTemplates = $derived(
    withoutSecured(
      [
        ...Object.values(PRESETS),
        ...(getTemplateRegistry().templates ?? []),
        ...pluginTiles,
      ],
      local,
    ),
  );

  // ------------------------------------------------ the drill-down (spike B)
  // Page → section → the section's tiles. The selection leads: the selectors
  // follow it and picking in one sets it. No tree and no second pane.
  let pageOpen = $state(false);
  let sectionOpen = $state(false);
  /** The section line's move button shows the page destination at the pane's end. */
  let sectionModalOpen = $state(false);

  // The cursor itself is a pure module (A45): page → section → tile, each with
  // its fallback, and its page is the display's (the `pageId` prop).
  const cursor = $derived(
    sheetCursor(registry, selection, pageId, visibleTile),
  );
  const page = $derived(cursor.page);
  const pageIndex = $derived(registry.pages.findIndex((p) => p.id === pageId));
  const section = $derived(cursor.section);
  const sectionId = $derived(cursor.sectionId);
  const sectionIndex = $derived(
    (page?.groups ?? []).findIndex((group) => group.id === sectionId),
  );
  const tiles = $derived(cursor.tiles);
  const tileId = $derived(cursor.tileId);
  const tileIndex = $derived(cursor.tileIndex);
  const tileAnchor = $derived(
    tileId ? { pageId, sectionId, placementId: tileId } : null,
  );
  const tileSelection = $derived(
    tileAnchor ? { kind: "tile" as const, ...tileAnchor } : null,
  );

  function selectPage(id: string): void {
    onPage(id);
  }

  // A page change (here or in the app bar) moves the cursor with it — but only
  // when the selection is on another page, so a handoff that set both survives.
  $effect(() => {
    if (restoring) return;
    if (selection?.pageId !== pageId) {
      selection = { kind: "page", pageId };
    }
  });

  // The restored target is in place once the display has moved to its page.
  $effect(() => {
    if (restoring && selection?.pageId === pageId) restoring = false;
  });

  // The eye/pencil toggle unmounts the sheet: remember the cursor so the
  // return lands on the tile that was being edited, not the page's first tile.
  // The browser copy survives a reload.
  $effect(() => {
    sheet.selection = selection;
    if (selection?.pageId) writeLastLayout(selection);
  });

  // A click in the display points the cursor at its tile (A48). The page moves
  // with it, but that already happened at the click (+page.svelte): calling
  // back into the display's page state from here would track it, and every
  // later page change would drag the cursor back to this tile.
  $effect(() => {
    const hit = picked;
    if (!hit) return;
    pageOpen = false;
    sectionOpen = false;
    selection = hit;
  });

  function selectSection(id: string): void {
    selection = { kind: "section", pageId, sectionId: id };
  }

  function selectTile(id: string): void {
    pageOpen = false;
    sectionOpen = false;
    selection = { kind: "tile", pageId, sectionId, placementId: id };
  }

  /** The Tile selector's label: add a short placement id when a sibling has
   *  the same visible name, so two “Helligkeit” tiles stay distinguishable. */
  function tileOptionLabel(t: Placement): string {
    const label = tileLabel(t);
    const twin = tiles.some(
      (other) => other.id !== t.id && tileLabel(other) === label,
    );
    return twin ? `${label} · #${t.id.slice(0, 8)}` : label;
  }

  /** Create the named page and move the cursor onto it (and its first section). */
  function createPage(title: string): void {
    const next = addPage(registry, title);
    const created = next.pages[next.pages.length - 1]; // addPage appends here
    if (!commitLayout(next)) return;
    onPage(created.id);
    const first = created.groups?.[0];
    selection = first
      ? { kind: "section", pageId: created.id, sectionId: first.id }
      : { kind: "page", pageId: created.id };
    pendingCreate = null;
  }

  /** Create the named section in this page and select it (the device picker follows). */
  function createSection(title: string): void {
    if (!pageId) return;
    const next = addSection(registry, pageId, title);
    const created = next.pages.find((p) => p.id === pageId)?.groups?.at(-1);
    if (!created || !commitLayout(next)) return;
    selection = { kind: "section", pageId, sectionId: created.id };
    pendingCreate = null;
  }

  /** Reorder the current section and keep it selected, so repeated clicks walk it. */
  function moveSectionBy(delta: number): void {
    if (!section || sectionIndex < 0) return;
    const target = sectionIndex + delta;
    if (target < 0 || target >= (page?.groups?.length ?? 0)) return;
    const movedId = section.id;
    if (!commitLayout(moveSection(registry, pageId, sectionIndex, target))) {
      return;
    }
    selection = { kind: "section", pageId, sectionId: movedId };
  }

  /** The move-section modal: keep the section selected and follow its new page. */
  function moveSectionToPageAndFollow(toPageId: string): void {
    if (!page || !section || toPageId === page.id) return;
    const movedId = section.id;
    const next = moveSectionToPage(registry, page.id, movedId, toPageId);
    if (next === registry) {
      sectionModalOpen = false;
      return;
    }
    if (!commitLayout(next)) return;
    sectionModalOpen = false;
    selection = { kind: "section", pageId: toPageId, sectionId: movedId };
    if (toPageId !== pageId) onPage(toPageId);
  }

  /** The move-tile modal: append the tile to the target section and follow it. */
  function moveTileToSection(toPageId: string, toSectionId: string): void {
    const anchor = tileAnchor;
    if (!anchor || tileIndex < 0) return;
    if (toPageId === anchor.pageId && toSectionId === anchor.sectionId) return;
    const target = registry.pages
      .find((p) => p.id === toPageId)
      ?.groups?.find((g) => g.id === toSectionId);
    if (!target) return;
    const next = movePlacement(
      registry,
      {
        pageId: anchor.pageId,
        sectionId: anchor.sectionId,
        index: tileIndex,
      },
      {
        pageId: toPageId,
        sectionId: toSectionId,
        index: (target.tiles ?? []).length,
      },
    );
    if (!commitLayout(next)) return;
    tileMoveOpen = false;
    selection = {
      kind: "tile",
      pageId: toPageId,
      sectionId: toSectionId,
      placementId: anchor.placementId,
    };
    if (toPageId !== pageId) onPage(toPageId);
  }

  // The "modal view": a checkbox on the Tile title's line asks the sheet's own
  // Tile to open its modal — non-modally, so it appears over the display and
  // nothing is blocked. The display behind cannot show it by itself: a modal
  // needs a press, and the stage is inert by design.
  let modalShown = $state(false);
  const modalRequest = $derived({ inline: true });
  /** The docked panel's Tile call wants a breakpoint; the modal's rows do not
   *  use it, so the window's is fine (the sheet is not the tile's surface). */
  let previewBp = $state<Breakpoint>(breakpointFor(1400));
  const currentTile = $derived(tiles.find((t) => t.id === tileId));

  // The modal view belongs to the tile it was opened for (A50): move to another
  // tile and it closes, rather than showing the new tile's preview.
  $effect(() => {
    void tileId;
    untrack(() => {
      modalShown = false;
      tileMoveOpen = false;
    });
  });

  /** Whether anything of this tile lives in the detail page. The hidden Tile
   *  below reports its own resolution (A47), so the checkbox cannot lie about
   *  raw slots, active rules or badge chips. */
  let hasDetail = $state(false);
  function noteDetail(has: boolean): void {
    hasDetail = has;
    if (!has) modalShown = false;
  }

  // A tile (or a section/page) on the display handed us its address (Ctrl/Cmd+
  // click): select it, so the drill-down opens on what was clicked. Otherwise
  // resume the last edited node only when it is on this display page: a
  // remembered node on another page must not drag the display away from the
  // page the pencil was used on.
  onMount(() => {
    const requested = takeRequestedLayout();
    if (requested) {
      onPage(requested.pageId);
      selection = requested;
    } else {
      const remembered = sheet.selection ?? rememberedSelection;
      const restored = remembered
        ? restoreSelection(registry, remembered, visibleTile)
        : null;
      if (restored && restored.pageId === pageId) {
        selection = restored;
      } else {
        restoring = false;
      }
    }
    const onResize = () => (previewBp = breakpointFor(window.innerWidth));
    onResize();
    window.addEventListener("resize", onResize);
    const addTarget = sheet.addTileAt;
    if (addTarget) {
      sheet.addTileAt = null;
      openNewTile(addTarget.pageId, addTarget.sectionId, addTarget.at);
    }
    return () => window.removeEventListener("resize", onResize);
  });

  /** The panel's Add slot: the source picker decides what is read. `at`
   *  inserts the new slot there instead of appending (the row's `+`). */
  function openSlotPicker(anchor: PlacementAnchor, at?: number): void {
    pickerFor = { kind: "slot", anchor, at };
  }

  /** A new tile starts with the picker's first slot (S8): never an empty tile. */
  function openNewTile(pageId: string, sectionId: string, at?: number): void {
    if (!pageId || !sectionId) return;
    pickerFor = { kind: "newTile", pageId, sectionId, at };
  }

  /** The display's pointer menu: show the actions without moving the sheet.
   *  Only the menu's Edit item selects the target. */
  export function openContext(event: {
    x: number;
    y: number;
    hit: LayoutSelection | null;
  }): void {
    pageOpen = false;
    sectionOpen = false;
    menu = { x: event.x, y: event.y, target: event.hit };
  }

  function runMenu(id: LayoutMenuId, target: LayoutSelection | null): void {
    if (id === "edit") {
      if (target) selection = target;
      return;
    }
    if (id === "delete" && target) {
      pendingDelete = target;
      return;
    }
    if (id === "duplicate" && target?.kind === "tile") {
      commitLayout(
        duplicatePlacement(
          registry,
          target.pageId,
          target.sectionId,
          target.placementId,
        ),
      );
      return;
    }
    if (id === "move" && target?.kind === "tile") {
      tileMoveOpen = true;
      return;
    }
    if (id === "add-tile") {
      const atPage = target && "pageId" in target ? target.pageId : pageId;
      const atSection =
        target?.kind === "tile" || target?.kind === "section"
          ? target.sectionId
          : sectionId;
      openNewTile(atPage, atSection);
      return;
    }
    if (id === "add-section") {
      const atPage = target && "pageId" in target ? target.pageId : pageId;
      if (atPage) pendingCreate = { kind: "section", pageId: atPage };
      return;
    }
    if (id === "delete-page" && pageId) {
      pendingDelete = { kind: "page", pageId };
      return;
    }
    if (id === "add-page") pendingCreate = { kind: "page" };
  }

  function createBlankTile(
    pageId: string,
    sectionId: string,
    reference: TemplateReference,
    at?: number,
  ): void {
    const kind = slotKindForWidget(widgetForState(reference.object));
    addTileWith(
      pageId,
      sectionId,
      [
        slotFromState(
          reference.ref,
          reference.object,
          kind,
          reference.overrideId,
        ),
      ],
      at,
    );
  }

  function onTileStatePicked(
    id: string,
    object: any,
    overrideId?: string,
  ): void {
    const target = pickerFor;
    if (!target || target.kind !== "newTile") return;
    if (!writable) {
      actionError = "The page document is not editable — nothing was created.";
      return;
    }
    const resolved = resolveTemplateReference(
      id,
      ioBroker.objects as Map<string, any>,
      getVariables(),
    );
    pickerFor = null;
    actionError = "";
    if ("problem" in resolved) {
      actionError = resolved.problem;
      return;
    }
    const override = overrideId
      ? getOverrideRegistry().overrides.find((entry) => entry.id === overrideId)
      : undefined;
    const reference: TemplateReference = {
      ...resolved.reference,
      ...(override
        ? { overrideId: override.id, overrideName: override.name }
        : {}),
    };
    const suggestions = suggestTemplatesForState(reference, allTemplates);
    if (suggestions.length === 0) {
      createBlankTile(target.pageId, target.sectionId, reference, target.at);
      return;
    }
    pendingTileState = {
      reference,
      suggestions,
      pageId: target.pageId,
      sectionId: target.sectionId,
      at: target.at,
    };
  }

  function commitMaterializedTile(
    pageId: string,
    sectionId: string,
    materialized: MaterializedTile,
    at?: number,
  ): void {
    const tile = materializedTileConfig(materialized);
    const placement: Placement = {
      id: newId(),
      ...(materialized.title
        ? {
            title: uniqueTileTitle(
              registry,
              pageId,
              sectionId,
              materialized.title,
            ),
          }
        : {}),
      tile,
    };
    if (
      !commitLayout(appendPlacement(registry, pageId, sectionId, placement, at))
    ) {
      actionError = "The tile was created but the page could not be saved.";
      return;
    }
    pickerFor = null;
    selection = { kind: "tile", pageId, sectionId, placementId: placement.id };
  }

  /** A tile picked for a state: no device is created, only the tile. Missing
   *  overrides the template repairs are created once, before the tile saves. */
  async function addStateTile(
    pageId: string,
    sectionId: string,
    template: Template,
    reference: TemplateReference,
    anchorKey: string | undefined,
    at?: number,
  ): Promise<void> {
    const objects = ioBroker.objects as Map<string, any>;
    let materialized;
    if (template.roles?.length) {
      const ensurer = createOverrideEnsurer();
      materialized = materializeTemplateTileFromFills(
        template,
        autoFillRoles(
          template,
          reference,
          objects,
          anchorKey,
          getOverrideRegistry().overrides,
        ),
        reference,
        (stateId, repair) => ensurer.ensure(stateId, repair),
      );
      const saved = await ensurer.save();
      if (saved === "conflict" || saved === "failed") {
        actionError =
          "The tile was not created — its new overrides could not be saved.";
        return;
      }
    } else {
      materialized = materializeTemplateTileFromState(
        template,
        reference,
        objects,
        anchorKey,
        getOverrideRegistry().overrides,
      );
    }
    if (materialized.slots.length === 0) {
      materialized.slots = [
        slotFromState(
          reference.ref,
          reference.object,
          slotKindForWidget(widgetForState(reference.object)),
          reference.overrideId,
        ),
      ];
    }
    commitMaterializedTile(pageId, sectionId, materialized, at);
  }

  /** A new tile from a saved template, bound to the chosen states. */
  async function addTemplateTile(
    pageId: string,
    sectionId: string,
    template: Template,
    fills: Map<string, TemplateReference>,
    main: TemplateReference,
    at?: number,
  ): Promise<void> {
    const ensurer: OverrideEnsurer = createOverrideEnsurer();
    const materialized = materializeTemplateTileFromFills(
      template,
      fills,
      main,
      (stateId, repair) => ensurer.ensure(stateId, repair),
    );
    const saved = await ensurer.save();
    if (saved === "conflict" || saved === "failed") {
      pendingTemplate = null;
      actionError =
        "The tile was not created — its new overrides could not be saved.";
      return;
    }
    if (materialized.slots.length === 0) {
      materialized.slots = [
        slotFromState(
          main.ref,
          main.object,
          slotKindForWidget(widgetForState(main.object)),
          main.overrideId,
        ),
      ];
    }
    pendingTemplate = null;
    commitMaterializedTile(pageId, sectionId, materialized, at);
  }

  function addSlotsTo(
    anchor: PlacementAnchor,
    slots: Slot[],
    at?: number,
  ): void {
    if (!slots.length) return;
    commitLayout(
      editTile(registry, anchor, (t) =>
        slots.reduce(
          (tile, slot, i) =>
            addSlot(
              tile,
              withPlacementDefaults(tile, slot),
              at === undefined ? undefined : at + i,
            ),
          t,
        ),
      ),
    );
    pickerFor = null;
  }

  function addTileWith(
    pageId: string,
    sectionId: string,
    slots: Slot[],
    at?: number,
    template?: Template,
  ): void {
    if (!slots.length) return;
    const sectionIn = (reg: PageRegistry) =>
      reg.pages
        .find((p) => p.id === pageId)
        ?.groups.find((g) => g.id === sectionId);
    const before = new Set((sectionIn(registry)?.tiles ?? []).map((t) => t.id));
    // A new tile takes its name and default glyph from its first slot once
    // (S11) — a frozen offer, not a live link. A template's own defaults win.
    const seed = template
      ? { ...tileSeed(slots), ...templateTileSeed(template) }
      : tileSeed(slots);
    let next = appendTile(registry, pageId, sectionId, slots[0], at);
    const added = sectionIn(next)?.tiles.find((t) => !before.has(t.id));
    if (!added) {
      pickerFor = null;
      return;
    }
    const anchor = { pageId, sectionId, placementId: added.id };
    const seedSize = seed.size;
    if (seedSize) {
      next = editTile(next, anchor, (t) => ({ ...t, size: seedSize }));
    }
    const seedTitle = seed.title
      ? uniqueTileTitle(next, pageId, sectionId, seed.title)
      : undefined;
    if (seedTitle) {
      next = patchPlacement(next, pageId, sectionId, added.id, {
        title: seedTitle,
      });
    }
    // The type's glyph is the tile's face even when the headline slot is a
    // value or another slot: the first slot offers it once (S11).
    // The tile icon is frozen once: the template's default look when it has
    // one, else the first slot/type glyph. The slot keeps its own icon, so
    // editing either never changes the other.
    const seedMainIcon = seed.look?.inactive?.glyph ?? seed.icon;
    if (seedMainIcon) {
      next = editTile(next, anchor, (t) =>
        t.icon ? t : { ...t, icon: seedMainIcon },
      );
    }
    next = editTile(next, anchor, (t) => applyTileSeed(t, seed));
    if (slots.length > 1) {
      next = editTile(next, { pageId, sectionId, placementId: added.id }, (t) =>
        slots
          .slice(1)
          .reduce(
            (tile, slot) => addSlot(tile, withPlacementDefaults(tile, slot)),
            t,
          ),
      );
    }
    commitLayout(next);
    pickerFor = null;
    selection = { kind: "tile", pageId, sectionId, placementId: added.id };
  }

  function confirmDelete(): void {
    const target = pendingDelete;
    pendingDelete = null;
    if (!target) return;
    if (target.kind === "page") {
      const neighbor = nextAfterRemoval(
        registry.pages,
        target.pageId,
        (page) => page.id,
      );
      if (!commitLayout(deletePage(registry, target.pageId))) return;
      if (!neighbor) return;
      onPage(neighbor.id);
      selection = { kind: "page", pageId: neighbor.id };
    } else if (target.kind === "section") {
      const page = registry.pages.find((p) => p.id === target.pageId);
      const neighbor = nextAfterRemoval(
        page?.groups ?? [],
        target.sectionId,
        (group) => group.id,
      );
      if (
        !commitLayout(deleteSection(registry, target.pageId, target.sectionId))
      ) {
        return;
      }
      selection = neighbor
        ? {
            kind: "section",
            pageId: target.pageId,
            sectionId: neighbor.id,
          }
        : { kind: "page", pageId: target.pageId };
    } else if (target.kind === "tile") {
      const section = registry.pages
        .find((p) => p.id === target.pageId)
        ?.groups.find((g) => g.id === target.sectionId);
      const neighbor = nextAfterRemoval(
        section?.tiles ?? [],
        target.placementId,
        (tile) => tile.id,
      );
      if (
        !commitLayout(
          deletePlacement(
            registry,
            target.pageId,
            target.sectionId,
            target.placementId,
          ),
        )
      ) {
        return;
      }
      selection = neighbor
        ? {
            kind: "tile",
            pageId: target.pageId,
            sectionId: target.sectionId,
            placementId: neighbor.id,
          }
        : {
            kind: "section",
            pageId: target.pageId,
            sectionId: target.sectionId,
          };
    }
  }

  function deleteTitle(target: LayoutSelection | null): string {
    if (target?.kind === "page") {
      const page = registry.pages.find((p) => p.id === target.pageId);
      return `Delete page “${page?.title || "page"}”`;
    }
    if (target?.kind === "section") {
      const page = registry.pages.find((p) => p.id === target.pageId);
      const section = page?.groups.find((g) => g.id === target.sectionId);
      return `Delete section “${section?.title || "section"}” from page “${page?.title || "page"}”`;
    }
    if (target?.kind === "tile") {
      const page = registry.pages.find((p) => p.id === target.pageId);
      const section = page?.groups.find((g) => g.id === target.sectionId);
      const tile = section?.tiles.find((t) => t.id === target.placementId);
      return `Delete tile “${tile?.title || "tile"}” from section “${section?.title || "section"}”`;
    }
    return "Delete";
  }
</script>

<aside class="sheet" aria-label="Layout editor">
  {#if actionError}
    <p class="text-danger hint">{actionError}</p>
  {/if}
  {#if saveFailed || !writable || registry.pages.length === 0}
    <header class="sheet-head">
      {#if saveFailed}
        <span
          class="badge badge-danger"
          title="The last write to pageList failed">not saved</span
        >
      {:else if !writable}
        <span
          class="badge badge-danger"
          title="The page document could not be read from the broker, so nothing is written back. Check the connection, then reload."
          >not editable</span
        >
      {/if}
      {#if registry.pages.length === 0}
        <button
          type="button"
          class="icon-btn primary"
          title={writable
            ? "Add page"
            : "Not editable: the page document did not load"}
          aria-label="Add page"
          disabled={!writable}
          onclick={() => (pendingCreate = { kind: "page" })}
        >
          <span class="material-symbols-outlined">add</span>
        </button>
      {/if}
    </header>
  {/if}

  <!-- Page: a selector; its own attributes live behind the fold-out. -->
  <div class="line">
    <span class="label-mono">Page</span>
    <select
      value={pageId}
      aria-label="Page"
      onchange={(e) => selectPage(e.currentTarget.value)}
    >
      {#each registry.pages as p (p.id)}
        <option value={p.id}>{p.title || p.id}</option>
      {/each}
    </select>
    <button
      type="button"
      class="icon-btn"
      class:on={pageOpen}
      title="Page settings"
      aria-label="Page settings"
      aria-expanded={pageOpen}
      onclick={() => {
        pageOpen = !pageOpen;
        if (pageOpen) {
          sectionOpen = false;
        }
      }}
    >
      <span class="material-symbols-outlined"
        >{pageOpen ? "close" : "edit"}</span
      >
    </button>
    <button
      type="button"
      class="icon-btn"
      title="Add page"
      aria-label="Add page"
      onclick={() => (pendingCreate = { kind: "page" })}
    >
      <span class="material-symbols-outlined">add</span>
    </button>
    <button
      type="button"
      class="icon-btn"
      title="Move page up"
      aria-label="Move page up"
      disabled={pageIndex <= 0}
      onclick={() => commitLayout(movePage(registry, pageIndex, pageIndex - 1))}
    >
      <span class="material-symbols-outlined">arrow_upward</span>
    </button>
    <button
      type="button"
      class="icon-btn"
      title="Move page down"
      aria-label="Move page down"
      disabled={pageIndex < 0 || pageIndex >= registry.pages.length - 1}
      onclick={() => commitLayout(movePage(registry, pageIndex, pageIndex + 1))}
    >
      <span class="material-symbols-outlined">arrow_downward</span>
    </button>
    <button
      type="button"
      class="icon-btn danger"
      title="Delete page"
      aria-label="Delete page"
      onclick={() => (pendingDelete = { kind: "page", pageId })}
    >
      <span class="material-symbols-outlined">delete</span>
    </button>
  </div>
  {#if pageOpen && page}
    <div>
      <LayoutDetails
        {registry}
        selection={{ kind: "page", pageId }}
        onChange={commitLayout}
      />
    </div>
  {/if}

  {#if !pageOpen}
    <!-- Section: the same, scoped to the page above. -->
    <div class="line">
      <span class="label-mono">Section</span>
      <select
        value={sectionId}
        aria-label="Section"
        onchange={(e) => selectSection(e.currentTarget.value)}
      >
        {#each page?.groups ?? [] as g (g.id)}
          <option value={g.id}>{g.title || g.id}</option>
        {/each}
      </select>
      <button
        type="button"
        class="icon-btn"
        class:on={sectionOpen}
        title="Section settings"
        aria-label="Section settings"
        aria-expanded={sectionOpen}
        onclick={() => {
          sectionOpen = !sectionOpen;
          if (sectionOpen) {
            pageOpen = false;
          }
        }}
      >
        <span class="material-symbols-outlined"
          >{sectionOpen ? "close" : "edit"}</span
        >
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Add section"
        aria-label="Add section"
        onclick={() => (pendingCreate = { kind: "section", pageId })}
      >
        <span class="material-symbols-outlined">add</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move to another page"
        aria-label="Move to another page"
        aria-haspopup="dialog"
        disabled={!section}
        onclick={() => (sectionModalOpen = true)}
      >
        <span class="material-symbols-outlined">drive_file_move</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Duplicate section"
        aria-label="Duplicate section"
        onclick={() =>
          commitLayout(duplicateSection(registry, pageId, sectionId))}
      >
        <span class="material-symbols-outlined">content_copy</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move section up"
        aria-label="Move section up"
        disabled={!section || sectionIndex <= 0}
        onclick={() => moveSectionBy(-1)}
      >
        <span class="material-symbols-outlined">arrow_upward</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move section down"
        aria-label="Move section down"
        disabled={!section ||
          sectionIndex < 0 ||
          sectionIndex >= (page?.groups?.length ?? 0) - 1}
        onclick={() => moveSectionBy(1)}
      >
        <span class="material-symbols-outlined">arrow_downward</span>
      </button>
      <button
        type="button"
        class="icon-btn danger"
        title="Delete section"
        aria-label="Delete section"
        onclick={() => (pendingDelete = { kind: "section", pageId, sectionId })}
      >
        <span class="material-symbols-outlined">delete</span>
      </button>
    </div>
    {#if sectionOpen && section}
      <div>
        <LayoutDetails
          {registry}
          selection={{ kind: "section", pageId, sectionId }}
          onChange={commitLayout}
        />
      </div>
    {/if}
  {/if}

  {#if !pageOpen && !sectionOpen}
    <!-- Tile: the same shape a third time — pick one, and its editor is the
         sheet's body. No list: the display behind shows the tiles. -->
    <div class="line">
      <span class="label-mono">Tile</span>
      <select
        value={tileId}
        aria-label="Tile"
        onchange={(e) => selectTile(e.currentTarget.value)}
      >
        {#if tiles.length === 0}
          <option value="">no tiles yet</option>
        {/if}
        {#each tiles as t (t.id)}
          <option value={t.id}>{tileOptionLabel(t)}</option>
        {/each}
      </select>
      <button
        type="button"
        class="icon-btn"
        title="Add tile"
        aria-label="Add tile"
        disabled={!sectionId}
        onclick={() => openNewTile(pageId, sectionId)}
      >
        <span class="material-symbols-outlined">add</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move to another section"
        aria-label="Move to another section"
        aria-haspopup="dialog"
        disabled={!tileAnchor}
        onclick={() => (tileMoveOpen = true)}
      >
        <span class="material-symbols-outlined">drive_file_move</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Duplicate tile"
        aria-label="Duplicate tile"
        disabled={!tileAnchor}
        onclick={() =>
          commitLayout(duplicatePlacement(registry, pageId, sectionId, tileId))}
      >
        <span class="material-symbols-outlined">content_copy</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move up"
        aria-label="Move up"
        disabled={!tileAnchor || tileIndex <= 0}
        onclick={() =>
          commitLayout(
            movePlacement(
              registry,
              { pageId, sectionId, index: tileIndex },
              { pageId, sectionId, index: tileIndex - 1 },
            ),
          )}
      >
        <span class="material-symbols-outlined">arrow_upward</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        title="Move down"
        aria-label="Move down"
        disabled={!tileAnchor || tileIndex === tiles.length - 1}
        onclick={() =>
          commitLayout(
            movePlacement(
              registry,
              { pageId, sectionId, index: tileIndex },
              { pageId, sectionId, index: tileIndex + 1 },
            ),
          )}
      >
        <span class="material-symbols-outlined">arrow_downward</span>
      </button>
      <button
        type="button"
        class="icon-btn danger"
        title="Remove tile"
        aria-label="Remove tile"
        disabled={!tileAnchor}
        onclick={() =>
          (pendingDelete = {
            kind: "tile",
            pageId,
            sectionId,
            placementId: tileId,
          })}
      >
        <span class="material-symbols-outlined">delete</span>
      </button>
    </div>
  {/if}

  <!-- The sheet's own hidden Tile: it answers whether there is a detail page
         (A47, via `noteDetail`) and opens that modal for real when the box is
         ticked — only the tile resolves its rows. Non-modal, so it appears over
         the display and the sheet stays usable. -->
  {#if currentTile}
    <div class="modal-view">
      <Tile
        placement={currentTile}
        bp={previewBp}
        openModal={modalShown ? modalRequest : null}
        onModalClose={() => (modalShown = false)}
        onDetail={noteDetail}
        preview
      />
    </div>
  {/if}

  <!-- One editor at a time: the selected tile's layout. Page/section edits
       fold out under their own line and close the tile editor. -->
  {#if tileSelection && !pageOpen && !sectionOpen}
    <div class="tile-editor">
      <LayoutDetails
        {registry}
        selection={tileSelection}
        onChange={commitLayout}
        onAddSlot={openSlotPicker}
        {hasDetail}
        detailShown={modalShown}
        onDetailToggle={(shown) => (modalShown = shown)}
      />
    </div>
  {/if}
</aside>

{#if pickerFor}
  {@const target = pickerFor}
  <SourcePicker
    mode="slot"
    templates={withoutSecured(
      [...(getTemplateRegistry().templates ?? []), ...pluginTiles],
      local,
    )}
    warning={pluginProblems}
    slots={target.kind === "slot" ? (currentTile?.tile?.slots ?? []) : []}
    title={target.kind === "newTile" ? "Add a tile" : "Add a slot"}
    showBadge={target.kind !== "newTile"}
    logics={getLogicDocument().logics}
    logicPick="state"
    suggestTemplates={target.kind === "newTile"}
    onStatePicked={onTileStatePicked}
    onTemplate={target.kind === "newTile"
      ? (template) => {
          pendingTemplate = {
            template,
            pageId: target.pageId,
            sectionId: target.sectionId,
            at: target.at,
          };
          pickerFor = null;
        }
      : undefined}
    onSlots={(slots) => {
      // Snapshot before closing: `target` reads the reactive value, which
      // becomes null the moment `pickerFor` is cleared.
      if (target.kind === "newTile") {
        addTileWith(target.pageId, target.sectionId, slots, target.at);
      } else {
        addSlotsTo(target.anchor, slots, target.at);
      }
    }}
    onClose={() => (pickerFor = null)}
  />
{/if}

{#if pendingTemplate}
  {@const target = pendingTemplate}
  <TemplateTileModal
    template={target.template}
    logics={getLogicDocument().logics}
    onCreate={(fills, main) => {
      if (!main) {
        addTileWith(
          target.pageId,
          target.sectionId,
          target.template.slots,
          target.at,
          target.template,
        );
        pendingTemplate = null;
        return;
      }
      void addTemplateTile(
        target.pageId,
        target.sectionId,
        target.template,
        fills,
        main,
        target.at,
      );
    }}
    onClose={() => (pendingTemplate = null)}
  />
{/if}

{#if pendingTileState}
  <TemplateSuggestionModal
    state={pendingTileState.reference}
    templates={allTemplates}
    onPick={(template, key) => {
      const target = pendingTileState!;
      void addStateTile(
        target.pageId,
        target.sectionId,
        template,
        target.reference,
        key,
        target.at,
      );
      pendingTileState = null;
    }}
    onBlank={() => {
      const target = pendingTileState!;
      createBlankTile(
        target.pageId,
        target.sectionId,
        target.reference,
        target.at,
      );
      pendingTileState = null;
    }}
    onClose={() => (pendingTileState = null)}
  />
{/if}

{#if sectionModalOpen && section}
  <MoveSectionModal
    title={`Move “${section.title || "section"}”`}
    pages={registry.pages.map((p) => ({ id: p.id, title: p.title }))}
    current={page?.id ?? pageId}
    onMove={moveSectionToPageAndFollow}
    onClose={() => (sectionModalOpen = false)}
  />
{/if}

{#if tileMoveOpen && tileAnchor && currentTile}
  <MoveTileModal
    title={`Move “${tileLabel(currentTile)}”`}
    pages={registry.pages.map((p) => ({
      id: p.id,
      title: p.title,
      sections: (p.groups ?? []).map((g) => ({ id: g.id, title: g.title })),
    }))}
    currentPageId={tileAnchor.pageId}
    currentSectionId={tileAnchor.sectionId}
    onMove={moveTileToSection}
    onClose={() => (tileMoveOpen = false)}
  />
{/if}

{#if menu}
  {@const target = menu.target}
  {@const kind = layoutMenuTargetKind(target)}
  {@const targetPage =
    target && "pageId" in target
      ? registry.pages.find((p) => p.id === target.pageId)
      : page}
  {@const targetSection =
    target?.kind === "tile" || target?.kind === "section"
      ? targetPage?.groups.find((g) => g.id === target.sectionId)
      : undefined}
  {@const targetTile =
    target?.kind === "tile"
      ? targetSection?.tiles.find((t) => t.id === target.placementId)
      : undefined}
  {@const heading =
    target?.kind === "tile"
      ? targetTile?.title?.trim() || "Tile"
      : target?.kind === "section"
        ? targetSection?.title?.trim() || "Section"
        : targetPage?.title?.trim() || "Page"}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    {heading}
    label={kind === "tile"
      ? "Tile actions"
      : kind === "section"
        ? "Section actions"
        : "Page actions"}
    items={layoutMenuItems(kind, {
      writable,
      hasSection: kind === "empty" ? !!sectionId : true,
      hasPage: !!pageId,
    }).map((entry) => ({
      ...entry,
      run: () => runMenu(entry.id, target),
    }))}
    onclose={() => (menu = null)}
  />
{/if}

{#if pendingDelete}
  <ConfirmModal
    title={deleteTitle(pendingDelete)}
    confirmLabel="Delete"
    onConfirm={confirmDelete}
    onCancel={() => (pendingDelete = null)}
  />
{/if}

{#if pendingCreate}
  {@const target = pendingCreate}
  <NameModal
    title={target.kind === "page" ? "New page" : "New section"}
    label={target.kind === "page" ? "Page name" : "Section name"}
    validate={(value) => {
      if (!value) return "Enter a name";
      const taken =
        target.kind === "page"
          ? pageTitleTaken(registry, value)
          : sectionTitleTaken(page, value);
      return taken ? "That name is already used" : null;
    }}
    onSubmit={(name) =>
      target.kind === "page" ? createPage(name) : createSection(name)}
    onCancel={() => (pendingCreate = null)}
  />
{/if}

<style>
  /* Spike B: the editor is a sheet over the display, not a page of its own. */
  .sheet {
    position: fixed;
    top: 44px;
    right: 0;
    bottom: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    width: min(440px, 100vw);
    padding: 0.5rem;
    padding-bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    background-color: var(--surface-container-lowest);
    border-left: 1px solid var(--border-color);
    color: var(--text-color);
  }

  /* A phone has no room for a sheet beside the display: it takes the screen. */
  @media (max-width: 820px) {
    .sheet {
      top: auto;
      width: 100%;
      height: 62vh;
      height: 62dvh;
      border-top: 1px solid var(--border-color);
      border-left: 0;
    }
  }

  /* Phones keep half the display visible: 2×2 tiles stay in reach, both sides
     scroll on their own. */
  @media (max-width: 640px) {
    .sheet {
      height: 50vh;
      height: 50dvh;
    }
  }

  .sheet-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 1.6rem;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }

  /* Keep the label off the select while the icons sit 2px apart, like the
     slot rows' action buttons. */
  .line > .label-mono {
    margin-right: 2.8px;
  }

  .line select {
    flex: 1 1 auto;
    min-width: 0;
  }

  .sheet-head,
  .line,
  .tile-editor {
    /* Keep the scrolling sheet's content at full height: a shrinking
       .tile-editor clips the last slot row below the sheet's scroll range. */
    flex: 0 0 auto;
  }

  .tile-editor {
    margin-bottom: 0.4rem;
  }

  /* The modal view: only the dialog, the tile in this call is hidden — the
     display behind is where the tile itself is judged. */
  .modal-view :global(.tile) {
    display: none;
  }

  /* The non-modal dialog places itself; here it belongs over the display, not
     over the sheet: the strip the sheet leaves on the left. */
  .sheet :global(dialog.modal.inline) {
    right: 440px;
    top: 44px;
  }

  @media (max-width: 820px) {
    .sheet :global(dialog.modal.inline) {
      right: 0;
      top: 44px;
      bottom: 62vh;
    }
  }
</style>
