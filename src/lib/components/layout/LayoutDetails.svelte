<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { requestStateConfig } from "#lib/pages.js";
  import {
    patchPage,
    patchPlacement,
    patchSection,
    tileTitleTaken,
    type LayoutSelection,
    type PlacementAnchor,
  } from "#lib/config/layout-ops.ts";
  import OptionTabs from "#lib/components/common/OptionTabs.svelte";
  import { resolveSection } from "#lib/config/pages-ops.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import {
    ensurePluginContributions,
    getPluginContributions,
  } from "#lib/stores/plugin-contributions.svelte.ts";
  import { getPluginsVersion } from "#lib/stores/plugins.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import {
    BREAKPOINTS,
    SIZE_MAX_H,
    SIZE_MAX_W,
    breakpointFor,
    type TileSpan,
  } from "#lib/config/size-ops.ts";
  import { effectiveUi, scaledTile } from "#lib/config/ui-settings.ts";
  import { getSettings } from "#lib/stores/settings.svelte.ts";
  import { effectiveSpan, slotVisible } from "#lib/config/template-ops.ts";
  import {
    addRule,
    applyPoolIcon,
    clearRuleIcons,
    detailSpan,
    editTile,
    evalActive,
    inDetail,
    moveRule,
    moveSlot,
    onTile,
    patchIcon,
    patchRule,
    patchSlot,
    patchSpark,
    removeRule,
    removeSlot,
    setLook,
    setSlotDetail,
    setSlotTile,
    slotTileMode,
  } from "#lib/config/tile-ops.ts";
  import { setMainSlotSource } from "#lib/config/tile-main.ts";
  import {
    chartLayout,
    tileHeadlineSlot,
    tileSourceControls,
  } from "#lib/config/tile-parts.ts";
  import { resolveTile } from "#lib/config/tile-resolve.ts";
  import {
    resolveSlotSource,
    sourceKey,
    type SourceLook,
  } from "#lib/config/slot-source.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { frameUrl, safeFrameUrl } from "#lib/config/frame-url.ts";
  import { renderHtmlTemplate } from "#lib/config/html-template.ts";
  import { placeholderValue } from "#lib/slot-placeholders.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import {
    getDerived,
    getOverrideRegistry,
    createOverrideEnsurer,
  } from "#lib/stores/overrides.svelte.ts";
  import { ruleScope } from "#lib/config/rule-ops.ts";
  import { isValidPin } from "#lib/config/pin.svelte.ts";
  import { evaluateVirtual, sanitizeLabel } from "#lib/config/virtual-ops.ts";
  import { sourceRuleName } from "#lib/config/source-overrides.ts";
  import { getVirtualPool } from "#lib/stores/state-pool.svelte.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import { copyText } from "#lib/utils/clipboard.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { sparklineFor } from "#lib/stores/sparklines.svelte.ts";
  import { historyKeys } from "#lib/config/state-settings.ts";
  import GroupSection from "#lib/components/display/GroupSection.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import ColorSelect from "#lib/components/common/ColorSelect.svelte";
  import IconPicker from "#lib/components/common/IconPicker.svelte";
  import { iconTitle } from "#lib/config/icon-html.ts";
  import BackgroundEditor from "#lib/components/common/BackgroundEditor.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import ContextMenu from "#lib/components/common/ContextMenu.svelte";
  import WhereButton from "#lib/components/layout/WhereButton.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import UrlTemplatePreview from "#lib/components/display/UrlTemplatePreview.svelte";
  import SaveTemplateModal from "#lib/components/templates/SaveTemplateModal.svelte";
  import ApplyTemplateModal from "#lib/components/templates/ApplyTemplateModal.svelte";
  import {
    inferTemplateType,
    tileSourceCount,
  } from "#lib/config/tile-template.ts";
  import { planSaveTileTemplate } from "#lib/config/tile-template-save.ts";
  import {
    autoFillRoles,
    materializeTemplateTileFromFills,
    materializeTemplateTileFromState,
    materializedTileConfig,
    templateBindingRows,
  } from "#lib/config/slot-create.ts";
  import { PRESETS } from "#lib/config/presets.ts";
  import {
    commitTemplates,
    getTemplateRegistry,
    isTemplatesWritable,
  } from "#lib/stores/templates.svelte.ts";
  import { newId } from "#lib/utils/ids.ts";
  import type {
    ActiveCondition,
    ActiveOp,
    Background,
    Group,
    PageRegistry,
    Placement,
    Rule,
    Size,
    Slot,
    SlotIcon,
    SlotKind,
    SlotSource,
    SlotSpark,
    SlotTile,
    StateLook,
    Template,
    TileChartConfig,
    TileConfig,
  } from "#lib/types/display.ts";
  import type { DeviceType } from "#lib/types/device.ts";
  import type { Snippet } from "svelte";

  let {
    registry,
    selection,
    onChange,
    onAddSlot,
    hasDetail = false,
    detailShown = false,
    onDetailToggle,
  }: {
    registry: PageRegistry;
    selection: LayoutSelection;
    onChange: (next: PageRegistry) => void;
    /** Add slot: the route owns the picker. `at` inserts there instead of
     * appending (the list-end `+`). */
    onAddSlot?: (anchor: PlacementAnchor, at?: number) => void;
    /** The sheet's detail-page preview: whether this tile has one (A47), and
     *  whether it is shown over the display right now. The sheet owns the
     *  preview tile — this pane only draws the line's controls. */
    hasDetail?: boolean;
    detailShown?: boolean;
    onDetailToggle?: (shown: boolean) => void;
  } = $props();

  // The preview renders at the real breakpoint, so what you see is what the
  // display will make of it.
  /** The tile editor's groups, as a tab strip (one open at a time). */
  const TILE_TABS = [
    {
      id: "size",
      label: "Size",
      hint: "How many grid modules the tile spans, and whether it starts a new line.",
    },
    {
      id: "view",
      label: "ViewState",
      hint: "What makes the tile active: a state, an operator and a value.",
    },
    {
      id: "look",
      label: "Look",
      hint: "The base tile icon plus per-state glyph, glow, icon colour, dim and background — a state look wins over the base icon.",
    },
    {
      id: "pin",
      label: "Pin",
      hint: "A PIN that guards the tile's detail page in view mode.",
    },
  ] as const;

  /** Local-only tab: a secured tile is hidden everywhere outside the LAN. */
  const SECURITY_TAB = {
    id: "security",
    label: "Security",
    hint: "Hide this tile from the UI outside the local network.",
  } as const;
  const local = $derived(isLocalUi());

  $effect(() => {
    getPluginsVersion();
    void ensurePluginContributions();
  });

  const pluginTiles = $derived(
    getPluginContributions().tiles.map((entry) => ({
      ...entry.value,
      name: `${entry.value.name} — ${entry.plugin.name}`,
    })),
  );
  const tileTabs = $derived(local ? [...TILE_TABS, SECURITY_TAB] : TILE_TABS);

  let width = $state(1400);
  onMount(() => {
    const onResize = () => (width = window.innerWidth);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });
  /** Which icon field the picker is open for, if any. */
  let iconPicker = $state<null | "page" | "section">(null);
  /** The source picker for the tile's active condition. */
  let activePicker = $state(false);
  /** Slot UI: which row is expanded, which rule is open, pickers. */
  let expandedSlot = $state<number | null>(null);
  /** The tile editor's option tab: one group open at a time, none by default. */
  let tileTab = $state<"size" | "view" | "look" | "pin" | "security" | null>(
    null,
  );
  /** The open rule, by slot and rule index. */
  let openRule = $state<{ slot: number; rule: number } | null>(null);
  /** Which slot's rules help is open, if any. */
  let rulesHelpFor = $state<number | null>(null);
  let sourcePickerFor = $state<number | null>(null);
  /** The state picker for an HTML slot's document or a frame's URL. */
  let htmlSourceFor = $state<number | null>(null);
  let frameSourceFor = $state<number | null>(null);
  let ruleIconFor = $state<{ slot: number; rule: number } | null>(null);
  /** The slot icon's own picker (A57). */
  let iconPickerFor = $state<number | null>(null);
  /** The active look's glyph picker (A71). */
  let lookIconFor = $state<"active" | "inactive" | null>(null);
  /** The tile's own icon picker (A72): separate from every slot's icon. */
  let tileIconPicker = $state(false);
  /** The slot whose trash button was pressed; the modal decides. */
  let pendingSlotDelete = $state<number | null>(null);
  /** The state-id copy menu opened from a right-clicked state field. */
  let copyMenu = $state<{ x: number; y: number; id: string } | null>(null);
  /** Save/apply a template from the Slots line. */
  let saveTemplateOpen = $state(false);
  let saveTemplateError = $state("");
  let saveTemplateNote = $state("");
  let applyTemplateOpen = $state(false);
  let applyTemplateError = $state("");
  const bp = $derived(breakpointFor(width));
  const def = $derived(
    BREAKPOINTS.find((b) => b.name === bp) ?? BREAKPOINTS[0],
  );
  /** The preview shows the display's real module, scale included. */
  const previewModule = $derived(
    scaledTile(def, effectiveUi(getSettings()).tileScale),
  );

  const page = $derived(registry.pages.find((p) => p.id === selection.pageId));
  const section = $derived(
    selection.kind === "page"
      ? undefined
      : page?.groups.find((g) => g.id === selection.sectionId),
  );
  const tile = $derived(
    selection.kind === "tile"
      ? (section?.tiles ?? []).find((t) => t.id === selection.placementId)
      : undefined,
  );
  /** The title input duplicates another tile in this section. */
  const duplicateTileTitle = $derived(
    !!tile?.title?.trim() && tileTitleTaken(section, tile.title, tile.id),
  );
  // The source picker's StateBrowser keeps its own search/filter/tree. An
  // override saved in another tab must remount an open picker, or it opens
  // empty until the editor is left and reopened.
  const overrideVersion = $derived(getOverrideRegistry().updatedAt);

  const sourceLook = $derived<SourceLook>({
    states: (ioBroker.states ?? new Map()) as Map<string, any>,
    objects: (ioBroker.objects ?? new Map()) as Map<string, any>,
    variables: getVariables(),
    overrides: getOverrideRegistry().overrides,
    sparkline: sparklineFor,
    derived: getDerived,
  });
  /** The tile's synthetic control bag: what its slots read, nothing more. */
  const device = $derived(
    resolveTile(tile?.tile, tile?.title, sourceLook).device,
  );

  const activeCond = $derived(tile?.tile?.active);
  const activeResolved = $derived(
    activeCond?.source && typeof activeCond.source === "object"
      ? resolveSlotSource(activeCond.source, sourceLook)
      : undefined,
  );
  const activeSource = $derived(
    typeof activeCond?.source === "string" ? activeCond.source : undefined,
  );
  const activeFound = $derived(
    !activeCond?.source ||
      (activeResolved ? activeResolved.available !== false : false) ||
      !!sourceLook.objects.get(activeSource ?? ""),
  );
  const activeValue = $derived(
    activeResolved
      ? activeResolved.value
      : (ioBroker.states as Map<string, any>)?.get?.(activeSource ?? "")?.val,
  );
  const readingText = $derived.by(() => {
    const raw = activeValue;
    if (raw === undefined || raw === null) return "—";
    return typeof raw === "object" ? JSON.stringify(raw) : String(raw);
  });

  const OPS: { op: ActiveOp; label: string }[] = [
    { op: "truthy", label: "on / truthy" },
    { op: "falsy", label: "off / falsy" },
    { op: "gt", label: ">" },
    { op: "gte", label: "≥" },
    { op: "lt", label: "<" },
    { op: "lte", label: "≤" },
    { op: "eq", label: "=" },
    { op: "ne", label: "≠" },
  ];

  /** The rows the pane lists: the tile's own slots (v2: always these). */
  const shownSlots = $derived(tile?.tile?.slots ?? []);
  /** The headline slot: the first value slot, whose icon is the tile's big glyph. */
  const mainSlotIndex = $derived(
    shownSlots.findIndex((slot) => slot.kind === "value"),
  );

  /** The tile's face source: the one-click default for the active condition. */
  const mainSource = $derived(tileHeadlineSlot(shownSlots)?.source);
  const mainUsable = $derived(
    !!mainSource &&
      (typeof mainSource === "string" || mainSource.kind === "state"),
  );
  const usesMainState = $derived(
    mainUsable && sourceKey(activeCond?.source) === sourceKey(mainSource),
  );

  /** The states the look block edits (A71): the inactive one is also the
   *  tile's default, so a tile with no active condition edits just that. */
  const lookStates = $derived(
    activeCond ? (["active", "inactive"] as const) : (["inactive"] as const),
  );

  /** What the headline icon shows while the look sets no glyph (A67). */
  const defaultGlyph = $derived(
    tile?.tile?.icon ?? tileHeadlineSlot(shownSlots)?.icon?.glyph,
  );

  /** How many of them still live on the tile — the guard for A34. */
  const tileVisibleCount = $derived(shownSlots.filter(onTile).length);

  /** The tile's active reading, and the scope the rules' live dots evaluate in:
   *  the same list the display builds, so a dot honours an override's name. */
  const tileActive = $derived(evalActive(activeCond, activeValue));
  const scope = $derived.by(() => {
    if (!device) return undefined;
    const controls = tileSourceControls(shownSlots, {
      device,
      states: sourceLook.states,
      objects: sourceLook.objects,
      variables: getVariables(),
      overrides: getOverrideRegistry().overrides,
      derived: getDerived,
      watchOverrides: tile?.tile?.watchOverrides,
    });
    const base = ruleScope(controls, getVirtualPool());
    return { ...base, locals: { ...base.locals, active: tileActive } };
  });

  function toggleSlot(i: number) {
    expandedSlot = expandedSlot === i ? null : i;
  }

  /** The whole slot line toggles it, except the actions and any control. */
  function onSlotLineClick(event: MouseEvent, i: number) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    toggleSlot(i);
  }

  /** The slot kind as a word for the icon's tooltip ("history-list" -> "History list"). */
  function kindLabel(kind: SlotKind): string {
    const text = String(kind).replace(/-/g, " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  const KIND_GLYPH: Record<SlotKind, string> = {
    value: "numbers",
    switch: "toggle_on",
    level: "tune",
    color: "palette",
    enum: "list",
    button: "smart_button",
    badge: "label",
    "history-list": "history",
    frame: "web_asset",
    link: "link",
    html: "code",
  };

  /** The kinds the Icon block is offered on (A57). Every rendered slot can
   *  carry its own icon, including switches, raw states, history lists and
   *  frames; only badges get their glyph from the badge renderer (rule/icon),
   *  so the block would be a no-op there. */
  const ICON_KINDS: SlotKind[] = [
    "value",
    "switch",
    "level",
    "color",
    "enum",
    "button",
    "history-list",
    "frame",
    "link",
    "html",
  ];

  /** The kinds whose body the Value toggle can hide. A frame/html is a surface
   *  and a badge is its own chip — neither has a reading or a widget. */
  const VALUE_KINDS: SlotKind[] = [
    "value",
    "switch",
    "level",
    "color",
    "enum",
    "button",
    "history-list",
  ];

  /** Kinds that can write a state; only they get the read-only switch. */
  const WRITABLE_KINDS: SlotKind[] = [
    "switch",
    "level",
    "color",
    "enum",
    "button",
  ];

  /** The three homes a slot can have (A34), in click order, and their icons. */
  const WHERE_GLYPH = {
    tile: "crop_square",
    both: "splitscreen",
    modal: "open_in_full",
  } as const;
  const WHERE_LABEL = {
    tile: "tile",
    both: "tile + modal",
    modal: "modal only",
  } as const;

  /** The three visibility states (A30), in click order, and their icons. */
  const SHOW_GLYPH = {
    both: "all_inclusive",
    active: "toggle_on",
    inactive: "toggle_off",
  } as const;
  const SHOW_LABEL = {
    both: "always",
    active: "active only",
    inactive: "inactive only",
  } as const;

  const DETAIL_GLYPH = {
    hidden: "visibility_off",
    half: "sync_alt",
    full: "view_agenda",
  } as const;

  const DETAIL_LABEL = {
    hidden: "not shown",
    half: "small (half)",
    full: "full line",
  } as const;

  const TILE_GLYPH = {
    hidden: "grid_off",
    normal: "grid_view",
    badge: "label",
  } as const;

  const TILE_LABEL = {
    hidden: "not shown",
    normal: "value / button",
    badge: "badge",
  } as const;

  function nextDetail(slot: Slot): "full" | "half" | "hidden" {
    const cur = detailSpan(slot);
    return cur === "hidden" ? "half" : cur === "half" ? "full" : "hidden";
  }

  function nextTileMode(slot: Slot): SlotTile {
    // A badge-kind slot has no body form: badge → hidden → badge.
    const modes: SlotTile[] =
      slot.kind === "badge"
        ? ["badge", "hidden"]
        : ["normal", "badge", "hidden"];
    const cur = slotTileMode(slot);
    return modes[(modes.indexOf(cur) + 1) % modes.length];
  }

  function tileTitle(slot: Slot): string {
    const cur = slotTileMode(slot);
    const next = nextTileMode(slot);
    const base = `Tile: ${TILE_LABEL[cur]} — click for ${TILE_LABEL[next]}`;
    return next === "hidden" && cur !== "hidden" && tileVisibleCount <= 1
      ? `${base} (one slot must stay on the tile)`
      : base;
  }

  function detailTitle(slot: Slot): string {
    return `Detail: ${DETAIL_LABEL[detailSpan(slot)]} — click for ${
      DETAIL_LABEL[nextDetail(slot)]
    }`;
  }

  function nextShow(slot: Slot): "both" | "active" | "inactive" {
    const cur = slot.showWhen ?? "both";
    return cur === "both" ? "active" : cur === "active" ? "inactive" : "both";
  }

  function cycleShowWhen(i: number, slot: Slot): void {
    const next = nextShow(slot);
    edit((t) =>
      patchSlot(t, i, { showWhen: next === "both" ? undefined : next }),
    );
  }

  function setTileMode(i: number, mode: SlotTile): void {
    edit((t) => setSlotTile(t, i, mode));
  }

  function setDetailWidth(i: number, detail: "full" | "half" | "hidden"): void {
    edit((t) => setSlotDetail(t, i, detail));
  }

  function showTitle(slot: Slot): string {
    const cur = slot.showWhen ?? "both";
    return `Shown: ${SHOW_LABEL[cur]} — click for ${SHOW_LABEL[nextShow(slot)]}`;
  }

  // The preview resolves through the display's own resolver.

  /** Page fields: an empty value removes the property. */
  function setPage(
    patch: Partial<{
      title: string;
      icon: string;
      background: Background | undefined;
    }>,
  ): void {
    if (!page) return;
    const next: Record<string, unknown> = {};
    if ("title" in patch) next.title = patch.title?.trim() || undefined;
    if ("icon" in patch) next.icon = patch.icon?.trim() || undefined;
    if ("background" in patch) next.background = patch.background;
    onChange(patchPage(registry, page.id, next));
  }

  /**
   * Section fields. `appearance` is rebuilt field by field so clearing the last
   * one removes the object instead of leaving `{}` behind.
   */
  function setSection(
    patch: Partial<{
      title: string;
      icon: string;
      border: boolean;
      newLine: boolean;
      background: Background | undefined;
    }>,
  ): void {
    if (!page || !section) return;
    const next: Partial<Group> = {};
    if ("title" in patch) next.title = patch.title?.trim() || undefined;
    if ("icon" in patch) next.icon = patch.icon?.trim() || undefined;
    if ("newLine" in patch) next.newLine = patch.newLine ? true : undefined;
    if ("border" in patch || "background" in patch) {
      const appearance = { ...(section.appearance ?? {}) };
      if ("border" in patch) {
        appearance.border = patch.border ? true : undefined;
      }
      if ("background" in patch) appearance.background = patch.background;
      next.appearance = Object.values(appearance).some((v) => v !== undefined)
        ? appearance
        : undefined;
    }
    onChange(patchSection(registry, page.id, section.id, next));
  }

  /** Placement fields that are not the tile's own config (title, newLine). */
  function setTile(patch: Partial<Placement>): void {
    if (!page || !section || !tile) return;
    onChange(patchPlacement(registry, page.id, section.id, tile.id, patch));
  }

  /** The title stays stored while the face hides it: typing converts the legacy
   *  empty-name form to `hideTitle` so a later unhide can bring the text back. */
  function setDisplayTitle(value: string): void {
    if (!tile) return;
    const hidden = tile.hideTitle === true || tile.title === "";
    setTile({
      title: value.trim() || undefined,
      ...(hidden ? { hideTitle: true } : {}),
    });
  }

  function setHideTitle(hidden: boolean): void {
    if (!tile) return;
    setTile({
      hideTitle: hidden ? true : undefined,
      // A legacy `""` has no text to restore; unhiding it shows the device name.
      ...(hidden || tile.title !== "" ? {} : { title: undefined }),
    });
  }

  /** The pane's one way to edit the tile's own config: materialise, then `fn`. */
  function edit(fn: (tile: TileConfig) => TileConfig): void {
    if (!page || !section || !tile) return;
    onChange(
      editTile(
        registry,
        { pageId: page.id, sectionId: section.id, placementId: tile.id },
        fn,
      ),
    );
  }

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
  const tileTemplateType = $derived(inferTemplateType(tile?.tile, sourceLook));
  const tileTemplateName = $derived(`${tileTemplateType} template`);
  const chartMode = $derived(chartLayout(tile?.tile?.chart));
  const CHART_MODES = ["band", "full", "header"] as const;
  const CHART_GLYPH = {
    band: "align_vertical_bottom",
    full: "fullscreen",
    header: "view_headline",
  } as const;
  const CHART_LABEL = {
    band: "band",
    full: "full",
    header: "icon + name",
  } as const;
  const nextChartMode = $derived(
    CHART_MODES[(CHART_MODES.indexOf(chartMode) + 1) % CHART_MODES.length],
  );
  const chartTitle = $derived(
    `Sparkline: ${CHART_LABEL[chartMode]} — click for ${CHART_LABEL[nextChartMode]}`,
  );
  /** The tile actually draws a sparkline: a slot has one enabled and the
   *  state's sparkline is switched on. */
  const hasSparkline = $derived(
    shownSlots.some(
      (slot, index) =>
        !!slot.spark && slot.spark.enabled !== false && sparkConfigured(index),
    ),
  );

  /** The source a template materialises against: the tile's active source,
   *  else its first bound slot. */
  function templateAnchor(config: TileConfig): SlotSource | undefined {
    const active = config.active?.source;
    if (active && typeof active === "object") return active;
    for (const slot of config.slots ?? []) {
      if (slot.source && typeof slot.source === "object") return slot.source;
    }
    return undefined;
  }

  /** The anchor as the user knows it: the state's name. */
  function sourceName(source: SlotSource | undefined): string {
    if (!source) return "the tile's source";
    if (source.kind === "state") {
      const label = String(
        sourceLook.objects.get(source.stateId)?.common?.name ?? "",
      ).trim();
      return label ? `“${label}”` : `“${source.stateId}”`;
    }
    return source.kind === "control"
      ? `“${source.control}”`
      : "the tile's source";
  }

  const applyTemplateWarning = $derived.by(() => {
    const config = tile?.tile;
    if (!config || tileSourceCount(config) < 2) return "";
    return `This tile reads more than one source. Applying a template keeps ${sourceName(templateAnchor(config))} as the anchor and replaces the other bindings.`;
  });

  function saveTileTemplate(
    name: string,
    type: DeviceType,
    hint: string,
  ): void {
    saveTemplateError = "";
    const config = tile?.tile;
    if (!config) return;
    const plan = planSaveTileTemplate(
      getTemplateRegistry(),
      config,
      sourceLook,
      { id: newId(), name, type, hint },
    );
    if (plan.error || !plan.next) {
      saveTemplateError =
        plan.error ?? "The template document could not be saved.";
      return;
    }
    if (!isTemplatesWritable() || !commitTemplates(plan.next)) {
      saveTemplateError = "The template document could not be saved.";
      return;
    }
    saveTemplateOpen = false;
    saveTemplateNote = plan.note ?? "";
  }

  async function applyTemplate(template: Template): Promise<void> {
    applyTemplateError = "";
    const config = tile?.tile;
    if (!config) return;
    if (templateBindingRows(template).length === 0) {
      edit(() => ({
        ...config,
        slots: structuredClone($state.snapshot(template.slots)),
        ...(template.size ? { size: template.size } : {}),
        ...(template.background ? { background: template.background } : {}),
        ...(template.active ? { active: template.active } : {}),
        ...(template.look ? { look: template.look } : {}),
        ...(template.border !== undefined ? { border: template.border } : {}),
        ...(template.padding !== undefined
          ? { padding: template.padding }
          : {}),
        template: template.id,
      }));
      applyTemplateOpen = false;
      return;
    }
    const anchor = templateAnchor(config);
    if (!anchor || anchor.kind !== "state") {
      applyTemplateError = "This tile has no state to anchor the template.";
      return;
    }
    let materialized;
    {
      const resolved = resolveSlotSource(anchor, sourceLook);
      if (!resolved?.stateId || !resolved.object) {
        applyTemplateError = "The tile's source state is gone.";
        return;
      }
      const override = resolved.overrideId
        ? getOverrideRegistry().overrides.find(
            (entry) => entry.id === resolved.overrideId,
          )
        : undefined;
      const reference = {
        ref: anchor.stateId,
        stateId: resolved.stateId,
        object: resolved.object,
        ...(override
          ? { overrideId: override.id, overrideName: override.name }
          : {}),
      };
      if (template.roles?.length) {
        const ensurer = createOverrideEnsurer();
        materialized = materializeTemplateTileFromFills(
          template,
          autoFillRoles(
            template,
            reference,
            sourceLook.objects,
            undefined,
            getOverrideRegistry().overrides,
          ),
          reference,
          (stateId, repair) => ensurer.ensure(stateId, repair),
        );
        const saved = await ensurer.save();
        if (saved === "conflict" || saved === "failed") {
          applyTemplateError =
            "The template was not applied — its new overrides could not be saved.";
          return;
        }
      } else {
        materialized = materializeTemplateTileFromState(
          template,
          reference,
          sourceLook.objects,
          undefined,
          getOverrideRegistry().overrides,
        );
      }
    }
    if (materialized.slots.length === 0) {
      applyTemplateError = `“${template.name}” fits no source on this tile.`;
      return;
    }
    edit(() => ({
      ...materializedTileConfig(materialized),
      template: template.id,
    }));
    applyTemplateOpen = false;
  }

  /** This tile's address, or null when the selection drifted (deleted tile). */
  function anchor(): PlacementAnchor | null {
    if (!page || !section || !tile) return null;
    return { pageId: page.id, sectionId: section.id, placementId: tile.id };
  }

  /** The detail page's PIN: the field shows a draft, and only an empty or
   *  valid draft is written — a half-typed PIN must not disarm the lock, and
   *  must not be committed to the document either. */
  let pinDraft = $state("");
  let pinShown = $state(false);
  let pinDraftFor: string | null = null;
  // The draft belongs to one tile: selecting another re-seeds it from that
  // tile's stored PIN. Commits do not (they land on the same value).
  $effect(() => {
    const id = selection.kind === "tile" ? selection.placementId : null;
    if (id === pinDraftFor) return;
    pinDraftFor = id;
    pinShown = false;
    pinDraft = tile?.tile?.pin ?? "";
  });

  const pinInvalid = $derived(pinDraft !== "" && !isValidPin(pinDraft));

  function setPin(raw: string): void {
    pinDraft = raw;
    if (raw === "") edit((t) => ({ ...t, pin: undefined }));
    else if (isValidPin(raw)) edit((t) => ({ ...t, pin: raw }));
  }

  /**
   * The size the tile actually renders at: its placement's own size when set,
   * else its template's — the same calculation the display and the section pass
   * use. The fields must never show (or write back) a size other than this, or
   * editing one axis silently changes the other.
   */
  function effectiveTileSpan(): TileSpan {
    if (!tile) return { w: 2, h: 2 };
    return effectiveSpan(tile.tile, bp);
  }

  function setSize(axis: "w" | "h", raw: string): void {
    const value = Math.trunc(Number(raw));
    if (!Number.isFinite(value) || value < 1) return;
    // The document keeps the hint as typed, bounded by the axis cap (A2); each
    // breakpoint clamps it to what it can show while rendering.
    const size = { ...effectiveTileSpan() } as Size;
    if (axis === "w") {
      size.w = Math.min(value, SIZE_MAX_W) as Size["w"];
    } else {
      size.h = Math.min(value, SIZE_MAX_H) as Size["h"];
    }
    edit((t) => ({ ...t, size }));
  }

  function setActiveSource(source: SlotSource | string): void {
    activePicker = false;
    edit((t) => ({
      ...t,
      active: { ...(t.active ?? { op: "truthy" as const }), source },
    }));
  }

  function setActiveOp(op: ActiveOp): void {
    edit((t) => {
      if (!t.active) return t;
      const active: ActiveCondition = { ...t.active, op };
      if (op === "truthy" || op === "falsy") delete active.value;
      return { ...t, active };
    });
  }

  function setActiveValue(value: string): void {
    edit((t) => (t.active ? { ...t, active: { ...t.active, value } } : t));
  }

  function clearActive(): void {
    edit((t) => ({ ...t, active: undefined }));
  }

  /** The checkbox shortcut: use the tile's main state, or clear the condition. */
  function toggleMainState(useMain: boolean): void {
    if (useMain && mainSource) setActiveSource(mainSource);
    else clearActive();
  }

  /** One state's look field (A71): `undefined` clears it. */
  function patchLook(
    state: "active" | "inactive",
    patch: Partial<StateLook>,
  ): void {
    edit((t) => setLook(t, state, patch));
  }

  /** The tile's sparkline layout (full / band height / area). */
  function patchChart(patch: Partial<TileChartConfig>): void {
    edit((t) => {
      const chart = { ...(t.chart ?? {}), ...patch };
      for (const [key, value] of Object.entries(chart)) {
        if (value === undefined) delete chart[key as keyof TileChartConfig];
      }
      return {
        ...t,
        chart: Object.keys(chart).length ? chart : undefined,
      };
    });
  }

  // ------------------------------------------------------------------- slots

  /**
   * A source's own label, for the active-condition line: the state id (with
   * its override), or a legacy control reference.
   */
  function sourceLabel(source: SlotSource | string): string {
    return slotLabel({ kind: "value", source });
  }

  /**
   * The name a rule uses for this source: the slot's local label (sanitized)
   * when it has one, else the source's rule name (override name, control
   * feature, state-id leaf). The editor shows it after the id so a rule can be
   * written without opening the state editor.
   */
  function ruleHint(
    source: SlotSource | string,
    label?: string,
  ): string | undefined {
    const local = label?.trim();
    if (local) return sanitizeLabel(local, new Set());
    if (typeof source !== "object") return undefined;
    const override =
      source.kind === "state" && source.override
        ? getOverrideRegistry().overrides.find((o) => o.id === source.override)
        : undefined;
    const resolved = resolveSlotSource(source, sourceLook);
    return sourceRuleName({
      overrideName: override?.name,
      controlFeature: resolved?.control?.feature,
      stateId: resolved?.stateId,
    });
  }

  /**
   * What a slot row shows next to its kind: the state id (with its override)
   * for a state, a legacy control reference, or the URL for a frame (S3). The
   * parenthesized hint is the name its rules use.
   */
  function slotLabel(slot: Slot): string {
    if (slot.kind === "frame") {
      if (
        slot.source &&
        typeof slot.source === "object" &&
        slot.source.kind === "state"
      ) {
        return slot.label || slot.source.stateId;
      }
      return String(slot.options?.url ?? "") || "no page";
    }
    if (slot.kind === "html") {
      if (
        slot.source &&
        typeof slot.source === "object" &&
        slot.source.kind === "state"
      ) {
        return slot.label || slot.source.stateId;
      }
      return slot.label || "HTML";
    }
    if (slot.kind === "link") {
      return slot.label || String(slot.options?.url ?? "") || "Web link";
    }
    const source = slot.source;
    if (!source) return "no source";
    const hint = ruleHint(source, slot.label);
    if (typeof source === "string")
      return hint && hint !== source ? `${source} (${hint})` : source;
    if (source.kind === "state") {
      const override = source.override
        ? getOverrideRegistry().overrides.find((o) => o.id === source.override)
        : undefined;
      if (override) return `${source.stateId} (${hint ?? override.name})`;
      if (source.override) return `${source.stateId} (override deleted)`;
      return hint && hint !== source.stateId
        ? `${source.stateId} (${hint})`
        : source.stateId;
    }
    if (source.kind === "device")
      return hint && hint !== source.device
        ? `${source.device} (${hint})`
        : source.device;
    const reference = `${source.device}.${source.control}`;
    return hint && hint !== reference ? `${reference} (${hint})` : reference;
  }

  /** The URL held by the selected state, or "" when it is empty/not a string. */
  function linkStateValue(slot: Slot): string {
    const source = slot.source;
    const stateId =
      source && typeof source === "object" && source.kind === "state"
        ? stateIdFor(source.stateId, getVariables())
        : "";
    const value = stateId ? ioBroker.states.get(stateId)?.val : undefined;
    return typeof value === "string" ? value.trim() : "";
  }

  /** The configured link URL before placeholders: the state's string wins. */
  function linkRawUrl(slot: Slot): string {
    return (
      linkStateValue(slot) ||
      (typeof slot.options?.url === "string" ? slot.options.url : "")
    );
  }

  /** The link exactly as the tile would open it, or "" when it is unsafe. */
  function linkTestUrl(slot: Slot): string {
    const raw = renderHtmlTemplate(linkRawUrl(slot), placeholderValue).trim();
    if (!raw) return "";
    const checked = safeFrameUrl(raw);
    return checked
      ? frameUrl(checked, {
          dev: import.meta.env.DEV,
          origin:
            import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
          pageOrigin: globalThis.location?.origin ?? "",
        })
      : "";
  }

  /** Follow the link in a new tab so the editor stays where it is. */
  function openLinkTest(slot: Slot): void {
    const url = linkTestUrl(slot);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  /** The state an HTML slot or frame reads from, or the picker's prompt. */
  function stateSourceLabel(slot: Slot): string {
    const source = slot.source;
    return source && typeof source === "object" && source.kind === "state"
      ? source.stateId
      : "Choose a state…";
  }

  /** The broker state behind a source, for the picker's opening position. */
  function sourceStateId(source: SlotSource | string | undefined): string {
    if (!source) return "";
    if (typeof source === "string") return stateIdFor(source, getVariables());
    return resolveSlotSource(source, sourceLook)?.stateId ?? "";
  }

  /** A right-clicked field that holds a state offers its id on the clipboard. */
  function openStateCopy(event: MouseEvent, id: string): void {
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    copyMenu = { x: event.clientX, y: event.clientY, id };
  }

  async function copyStateId(id: string): Promise<void> {
    if (await copyText(id)) {
      toast.success(`Copied ${id}`, { key: "state-id-copy" });
    } else {
      toast.error("Could not copy the state id");
    }
  }

  /** Open the States page with this state selected in its editor. */
  function openStateEditor(id: string): void {
    requestStateConfig(id);
    void goto("#/tool/workbench?tab=states");
  }

  /** The text a frame's URL really comes from: its state while that holds a
   *  string, else the fixed URL. */
  function framePreviewText(slot: Slot): string {
    if (
      slot.source &&
      typeof slot.source === "object" &&
      slot.source.kind === "state"
    ) {
      const id = stateIdFor(slot.source.stateId, getVariables());
      const value = ioBroker.states.get(id)?.val;
      if (typeof value === "string" && value.trim()) return value;
    }
    return String(slot.options?.url ?? "");
  }

  /** The slot's source names an override that no longer exists. */
  function slotOverrideMissing(slot: Slot): boolean {
    const source = slot.source;
    return (
      !!source &&
      typeof source === "object" &&
      source.kind === "state" &&
      !!source.override &&
      !getOverrideRegistry().overrides.some((o) => o.id === source.override)
    );
  }

  /**
   * A source that resolves to nothing is dormant on the display, so the pane
   * marks it and offers to bind it. A control that merely is offline is not
   * dormant: it exists, its state is just unavailable right now.
   */
  function slotUnresolved(slot: Slot): boolean {
    if (slot.kind === "frame" || slot.kind === "html" || slot.kind === "link") {
      return false;
    }
    const source = slot.source;
    if (!source) return true;
    if (slotOverrideMissing(slot)) return true;
    if (typeof source === "string") {
      // The derived ago/offline badges name their source in `options.of` (or
      // fall back to the tile's own controls), not in the slot source.
      if (source === "ago" || source === "offline") {
        const of = typeof slot.options?.of === "string" ? slot.options.of : "";
        if (!of) return true;
        const id = stateIdFor(of, getVariables());
        return !sourceLook.objects.get(id) && !sourceLook.states.get(id);
      }
      const id = stateIdFor(source, getVariables());
      return !sourceLook.objects.get(id) && !sourceLook.states.get(id);
    }
    if (source.kind === "state") {
      const id = stateIdFor(source.stateId, getVariables());
      return !sourceLook.objects.get(id) && !sourceLook.states.get(id);
    }
    // A legacy control/device source has no device registry to resolve.
    return true;
  }

  /** A rule's live dot: green when `when` evaluates to true, red on error. */
  function ruleDot(when: string, slotIndex: number): "true" | "error" | "idle" {
    if (!when.trim() || !scope) return "idle";
    const slot = shownSlots[slotIndex];
    const own =
      device && slot
        ? tileSourceControls([slot], {
            device,
            states: sourceLook.states,
            objects: sourceLook.objects,
            variables: getVariables(),
            overrides: getOverrideRegistry().overrides,
            derived: getDerived,
          })[0]?.liveValue
        : undefined;
    const result = evaluateVirtual(when, {
      ...scope,
      locals: { ...scope.locals, self: own },
    });
    if (result.error) return "error";
    return result.value === true ? "true" : "idle";
  }

  /** A number input's reading; an empty field removes the option. */
  function num(raw: string): number | undefined {
    const text = raw.trim();
    if (!text) return undefined;
    const value = Number(text);
    return Number.isFinite(value) ? value : undefined;
  }

  /** The slot value's homes; widening the slot keeps a detail home reachable. */
  function setValueWhere(
    i: number,
    where: "tile" | "both" | "modal" | undefined,
  ): void {
    edit((t) => {
      const slot = (t.slots ?? [])[i];
      if (!slot) return t;
      const options = { ...(slot.options ?? {}) };
      if (where === undefined) delete options.valueWhere;
      else options.valueWhere = where;
      let next = patchSlot(t, i, { options });
      if (where && where !== "tile" && !inDetail(slot)) {
        next = setSlotDetail(next, i, "full");
      }
      return next;
    });
  }

  /** The slot value's three homes, in click order. */
  function valueWhereOf(slot: Slot): "tile" | "both" | "modal" {
    return slot.options?.valueWhere === "tile" ||
      slot.options?.valueWhere === "modal"
      ? slot.options.valueWhere
      : "both";
  }

  function nextValueWhere(slot: Slot): "tile" | "both" | "modal" {
    const cur = valueWhereOf(slot);
    return cur === "tile" ? "both" : cur === "both" ? "modal" : "tile";
  }

  function valueWhereTitle(slot: Slot): string {
    return `Value shows: ${WHERE_LABEL[valueWhereOf(slot)]} — click for ${
      WHERE_LABEL[nextValueWhere(slot)]
    }`;
  }

  function cycleValueWhere(i: number, slot: Slot): void {
    const next = nextValueWhere(slot);
    setValueWhere(i, next === "both" ? undefined : next);
  }

  /** The name's homes; absent puts every name in the detail view. */
  function labelWhereOf(slot: Slot): "tile" | "both" | "modal" {
    return slot.labelWhere ?? "modal";
  }

  function nextLabelWhere(slot: Slot): "tile" | "both" | "modal" {
    const cur = labelWhereOf(slot);
    return cur === "modal" ? "both" : cur === "both" ? "tile" : "modal";
  }

  function labelWhereTitle(slot: Slot): string {
    return `Label shows: ${WHERE_LABEL[labelWhereOf(slot)]} — click for ${
      WHERE_LABEL[nextLabelWhere(slot)]
    }`;
  }

  function cycleLabelWhere(i: number, slot: Slot): void {
    const next = nextLabelWhere(slot);
    edit((t) =>
      patchSlot(t, i, { labelWhere: next === "modal" ? undefined : next }),
    );
  }

  function badgeShows(slot: Slot): "value" | "ago" | "offline" {
    const derive = slot.options?.derive;
    return derive === "ago" || derive === "offline" ? derive : "value";
  }

  function patchOptions(
    slotIndex: number,
    patch: Record<string, unknown>,
  ): void {
    edit((t) => {
      const slot = (t.slots ?? [])[slotIndex];
      if (!slot) return t;
      const options: Record<string, unknown> = {
        ...(slot.options ?? {}),
        ...patch,
      };
      for (const key of Object.keys(options)) {
        if (options[key] === undefined) delete options[key];
      }
      return patchSlot(t, slotIndex, {
        options: Object.keys(options).length ? options : undefined,
      });
    });
  }

  function setIcon(i: number, patch: Partial<SlotIcon>): void {
    edit((t) => patchIcon(t, i, patch));
  }

  /** Enabling an icon with no glyph asks for one first: no glyph, no icon, so
   *  the checkbox never sits checked on an empty descriptor. */
  function enableIcon(i: number): void {
    if (shownSlots[i]?.icon?.glyph) setIcon(i, { enabled: true });
    else iconPickerFor = i;
  }

  function setSpark(i: number, patch: Partial<SlotSpark>): void {
    edit((t) => patchSpark(t, i, patch));
  }

  /** The chart's homes cycle both → tile → modal → both (A59). Its own home is
   *  independent of the slot's (A60), so no choice is ever skipped. */
  function nextSparkWhere(i: number): "tile" | "both" | "modal" {
    const cur = shownSlots[i]?.spark?.where ?? "both";
    return cur === "both" ? "tile" : cur === "tile" ? "modal" : "both";
  }

  function sparkWhereTitle(i: number): string {
    const cur = shownSlots[i]?.spark?.where ?? "both";
    return `Chart shows: ${WHERE_LABEL[cur]} — click for ${
      WHERE_LABEL[nextSparkWhere(i)]
    }`;
  }

  /** The slot points at a broker state, so it can carry a chart. */
  function sparkAvailable(i: number): boolean {
    const source = shownSlots[i]?.source;
    if (!source || typeof source === "string" || source.kind !== "state") {
      return false;
    }
    return !!resolveSlotSource(source, sourceLook)?.stateId;
  }

  /** The state-level sparkline is on: the source resolves to a chart feed —
   *  its own history adapter or a `config.sparkList` source. */
  function sparkConfigured(i: number): boolean {
    const source = shownSlots[i]?.source;
    if (!source || typeof source === "string" || source.kind !== "state") {
      return false;
    }
    const override = source.override
      ? getOverrideRegistry().overrides.find((o) => o.id === source.override)
      : undefined;
    // A derived value is computed, not stored: its chart would show the anchor
    // state's raw history instead of the derived curve, so it stays off.
    if (override?.kind === "derived") return false;
    return !!resolveSlotSource(source, sourceLook)?.history;
  }

  /** The unit a slot inherits when its own `unit` is empty. */
  function inheritedUnit(i: number): string {
    const source = shownSlots[i]?.source;
    if (!source || typeof source === "string") return "";
    return resolveSlotSource(source, sourceLook)?.unit ?? "";
  }

  /** The editor's toggle: configured, or already on so it can be switched off. */
  function sparkReady(i: number): boolean {
    if (sparkConfigured(i)) return true;
    const spark = shownSlots[i]?.spark;
    return !!spark && spark.enabled !== false;
  }

  /** The icon's homes cycle both → tile → modal → both (A57); a modal-only
   *  slot has no tile to show on, so "tile" is skipped for it. */
  function nextIconWhere(i: number): "tile" | "both" | "modal" {
    const slot = shownSlots[i];
    const cur = slot?.icon?.where ?? "both";
    const next = cur === "both" ? "tile" : cur === "tile" ? "modal" : "both";
    return next === "tile" && slot && !onTile(slot) ? "modal" : next;
  }

  function iconWhereTitle(i: number): string {
    const cur = shownSlots[i]?.icon?.where ?? "both";
    return `Icon shows: ${WHERE_LABEL[cur]} — click for ${
      WHERE_LABEL[nextIconWhere(i)]
    }`;
  }

  function removeSlotAt(slotIndex: number): void {
    edit((t) => removeSlot(t, slotIndex));
    if (expandedSlot === slotIndex) expandedSlot = null;
    if (openRule?.slot === slotIndex) openRule = null;
  }

  /** Append a rule and open it, the way every other list's + does. */
  function addRuleAt(slotIndex: number): void {
    const at = shownSlots[slotIndex]?.rules?.length ?? 0;
    edit((t) => addRule(t, slotIndex, { when: "active" }));
    openRule = { slot: slotIndex, rule: at };
  }

  function toggleRule(slotIndex: number, ruleIndex: number): void {
    const open = openRule?.slot === slotIndex && openRule.rule === ruleIndex;
    openRule = open ? null : { slot: slotIndex, rule: ruleIndex };
  }

  /** Moving or deleting keeps the open editor on the rule it was on. */
  function moveRuleAt(slotIndex: number, from: number, to: number): void {
    edit((t) => moveRule(t, slotIndex, from, to));
    if (openRule?.slot === slotIndex && openRule.rule === from) {
      openRule = { slot: slotIndex, rule: to };
    }
  }

  function removeRuleAt(slotIndex: number, ruleIndex: number): void {
    edit((t) => removeRule(t, slotIndex, ruleIndex));
    if (openRule?.slot !== slotIndex) return;
    if (openRule.rule === ruleIndex) openRule = null;
    else if (openRule.rule > ruleIndex) {
      openRule = { slot: slotIndex, rule: openRule.rule - 1 };
    }
  }

  /** The whole rule line opens the rule, except its actions and editor. */
  function onRuleLineClick(
    event: MouseEvent,
    slotIndex: number,
    ruleIndex: number,
  ): void {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    toggleRule(slotIndex, ruleIndex);
  }

  function slotDeleteTitle(index: number): string {
    const slot = shownSlots[index];
    const name = slot?.label || slot?.kind || "slot";
    const tileName = String(tile?.title ?? "").trim();
    return tileName
      ? `Delete slot “${name}” from tile “${tileName}”`
      : `Delete slot “${name}”`;
  }

  function requestAddSlot(at?: number): void {
    const a = anchor();
    if (a) onAddSlot?.(a, at);
  }
</script>

{#snippet lookColor(
  label: string,
  value: string | undefined,
  aria: string,
  set: (v: string | undefined) => void,
)}
  <div class="small">
    <span class="label-mono">{label}</span>
    <ColorSelect label={aria} {value} onChange={set} />
  </div>
{/snippet}

<div class="details">
  {#if page && selection.kind === "page"}
    <h3>{page.title || "Page"}</h3>
    <label class="field">
      <span class="label-mono">Title</span>
      <input
        type="text"
        value={page.title ?? ""}
        placeholder="Page title"
        oninput={(e) => setPage({ title: e.currentTarget.value })}
      />
    </label>
    <label class="field">
      <span class="label-mono">Icon</span>
      <div class="row">
        <input
          type="text"
          value={page.icon ?? ""}
          placeholder="material symbol, e.g. home"
          oninput={(e) => setPage({ icon: e.currentTarget.value })}
        />
        <button
          type="button"
          class="btn btn-sm"
          onclick={() => (iconPicker = "page")}
          ><span class="material-symbols-outlined" aria-hidden="true"
            >search</span
          >Choose…</button
        >
        {#if page.icon}<span class="glyph"
            ><Icon value={page.icon} size={20} /></span
          >{/if}
      </div>
    </label>
    <div class="field">
      <span class="label-mono">Background</span>
      <BackgroundEditor
        background={page.background}
        onChange={(bg) => setPage({ background: bg })}
      />
    </div>
  {:else if selection.kind === "section" && section}
    <h3>{section.title || "Section"}</h3>
    <label class="field">
      <span class="label-mono">Title</span>
      <input
        type="text"
        value={section.title ?? ""}
        placeholder="no title (header-less)"
        oninput={(e) => setSection({ title: e.currentTarget.value })}
      />
    </label>
    <label class="field">
      <span class="label-mono">Icon</span>
      <div class="row">
        <input
          type="text"
          value={section.icon ?? ""}
          placeholder="material symbol"
          oninput={(e) => setSection({ icon: e.currentTarget.value })}
        />
        <button
          type="button"
          class="btn btn-sm"
          onclick={() => (iconPicker = "section")}
          ><span class="material-symbols-outlined" aria-hidden="true"
            >search</span
          >Choose…</button
        >
        {#if section.icon}<span class="glyph"
            ><Icon value={section.icon} size={20} /></span
          >{/if}
      </div>
    </label>
    <label class="check">
      <input
        type="checkbox"
        checked={section.appearance?.border === true}
        onchange={(e) => setSection({ border: e.currentTarget.checked })}
      />
      <span>Draw a border around this section</span>
    </label>
    <div class="field">
      <span class="label-mono">Background</span>
      <BackgroundEditor
        background={section.appearance?.background}
        onChange={(bg) => setSection({ background: bg })}
      />
    </div>

    <label class="check">
      <input
        type="checkbox"
        checked={section.newLine === true}
        onchange={(e) => setSection({ newLine: e.currentTarget.checked })}
      />
      <span>Start a new line before this section</span>
    </label>

    <div
      class="preview"
      style={`--tile-w: ${previewModule.w}px; --tile-h: ${previewModule.h}px;`}
    >
      <GroupSection
        group={section}
        tiles={resolveSection(section)}
        {bp}
        pageId={page?.id ?? ""}
        preview
      />
    </div>
  {:else if selection.kind === "tile" && tile}
    <div class="field">
      <span class="label-mono">Tile title</span>
      <div class="row">
        <input
          type="text"
          class="tile-title"
          value={tile.title ?? ""}
          placeholder={device?.name ?? "defaults to the device name"}
          oninput={(e) => setDisplayTitle(e.currentTarget.value)}
        />
        <label
          class="check"
          title="Hide the name on the tile face only — the stored title still names the sheet and the detail page."
        >
          <input
            type="checkbox"
            checked={tile.hideTitle === true || tile.title === ""}
            onchange={(e) => setHideTitle(e.currentTarget.checked)}
          />
          <span>no name</span>
        </label>
      </div>
      {#if duplicateTileTitle}
        <p class="note warn">
          This name is already used by another tile in this section — the Tile
          picker shows a short id to tell them apart.
        </p>
      {/if}
    </div>
    <OptionTabs bind:value={tileTab} label="Tile options" tabs={tileTabs}>
      {#snippet children(id)}
        {#if id === "size"}
          <div class="field">
            <div class="row">
              {#each ["w", "h"] as axis (axis)}
                <label class="small">
                  <span class="label-mono">{axis}</span>
                  <input
                    type="number"
                    class="num-input"
                    min="1"
                    max={axis === "w" ? SIZE_MAX_W : SIZE_MAX_H}
                    step="1"
                    aria-label={`Size ${axis}`}
                    value={String(
                      axis === "w"
                        ? effectiveTileSpan().w
                        : effectiveTileSpan().h,
                    )}
                    oninput={(e) =>
                      setSize(axis as "w" | "h", e.currentTarget.value)}
                  />
                </label>
              {/each}
              <label class="check">
                <input
                  type="checkbox"
                  checked={tile.newLine === true}
                  onchange={(e) =>
                    setTile({ newLine: e.currentTarget.checked })}
                />
                <span>New line start</span>
              </label>
            </div>
          </div>
        {/if}

        {#if id === "view"}
          <div class="field">
            <div class="row wrap">
              <label
                class="check"
                title="Use the tile's main state as the active condition."
              >
                <input
                  type="checkbox"
                  checked={usesMainState}
                  disabled={!mainUsable}
                  onchange={(e) => toggleMainState(e.currentTarget.checked)}
                />
                <span>Main state</span>
              </label>
              <button
                type="button"
                class="icon-btn"
                title="Choose another active source"
                aria-label="Choose another active source"
                onclick={() => (activePicker = true)}
              >
                <span class="material-symbols-outlined">edit</span>
              </button>
              {#if activeCond?.source && !usesMainState}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <span
                  class="source-name"
                  title={sourceLabel(activeCond.source)}
                  oncontextmenu={(e) =>
                    openStateCopy(e, sourceStateId(activeCond.source))}
                  >{sourceLabel(activeCond.source)}</span
                >
              {/if}
              {#if activeCond}
                <select
                  aria-label="Active operator"
                  value={activeCond.op}
                  onchange={(e) =>
                    setActiveOp(e.currentTarget.value as ActiveOp)}
                >
                  {#each OPS as o (o.op)}
                    <option value={o.op}>{o.label}</option>
                  {/each}
                </select>
                {#if activeCond.op !== "truthy" && activeCond.op !== "falsy"}
                  <input
                    type="text"
                    placeholder="value"
                    value={activeCond.value ?? ""}
                    oninput={(e) => setActiveValue(e.currentTarget.value)}
                  />
                {/if}
                <span class="live text-muted"
                  >{activeFound ? readingText : "source not found"}</span
                >
                <span class="row-actions end">
                  <button
                    type="button"
                    class="icon-btn"
                    title="Clear the active condition"
                    aria-label="Clear the active condition"
                    onclick={clearActive}
                  >
                    <span class="material-symbols-outlined">delete</span>
                  </button>
                </span>
              {/if}
            </div>
          </div>
        {/if}

        {#if id === "look"}
          <div class="field">
            <div class="row wrap">
              {#if hasSparkline}
                <span class="small">
                  <span class="label-mono">Sparkline</span>
                  <button
                    type="button"
                    class="icon-btn"
                    title={chartTitle}
                    aria-label={chartTitle}
                    onclick={() =>
                      patchChart({
                        mode: nextChartMode,
                        full: undefined,
                        separate: undefined,
                      })}
                  >
                    <span class="material-symbols-outlined"
                      >{CHART_GLYPH[chartMode]}</span
                    >
                  </button>
                </span>
                {#if chartMode === "band"}
                  <label class="small">
                    <span class="label-mono">Chart height (px)</span>
                    <input
                      type="number"
                      class="num-input"
                      min="8"
                      max="200"
                      step="1"
                      value={String(tile.tile.chart?.height ?? 56)}
                      oninput={(e) => {
                        const value = Math.trunc(Number(e.currentTarget.value));
                        if (Number.isFinite(value)) {
                          patchChart({
                            height: Math.min(200, Math.max(8, value)),
                          });
                        }
                      }}
                    />
                  </label>
                {/if}
                <label class="small">
                  <span class="label-mono">Chart decimals</span>
                  <input
                    type="number"
                    class="num-input"
                    min="0"
                    max="4"
                    step="1"
                    placeholder="auto"
                    value={tile?.tile?.chart?.decimals === undefined
                      ? ""
                      : String(tile.tile.chart.decimals)}
                    oninput={(e) => {
                      const raw = e.currentTarget.value.trim();
                      const value =
                        raw === "" ? undefined : Math.trunc(Number(raw));
                      if (value === undefined)
                        patchChart({ decimals: undefined });
                      else if (Number.isFinite(value)) {
                        patchChart({
                          decimals: Math.min(4, Math.max(0, value)),
                        });
                      }
                    }}
                  />
                </label>
                <label
                  class="check"
                  title="Fill each line with a soft gradient"
                >
                  <input
                    type="checkbox"
                    checked={tile?.tile?.chart?.area === true}
                    onchange={(e) =>
                      patchChart({
                        area: e.currentTarget.checked ? true : undefined,
                      })}
                  />
                  <span>Area</span>
                </label>
              {/if}
              <label class="check" title="Draw the tile's border">
                <input
                  type="checkbox"
                  checked={tile?.tile?.border !== false}
                  onchange={(e) =>
                    edit((t) => ({
                      ...t,
                      border: e.currentTarget.checked ? undefined : false,
                    }))}
                />
                <span>Border</span>
              </label>
              <label class="check" title="Keep padding around the tile content">
                <input
                  type="checkbox"
                  checked={tile?.tile?.padding !== false}
                  onchange={(e) =>
                    edit((t) => ({
                      ...t,
                      padding: e.currentTarget.checked ? undefined : false,
                    }))}
                />
                <span>Padding</span>
              </label>
            </div>
            <div class="row">
              <span class="label-mono">Tile icon</span>
              <button
                type="button"
                class="btn btn-sm glyph-pick"
                title={tile?.tile?.icon
                  ? `Tile icon: ${tile.tile.icon} — click to change`
                  : "Choose the tile's own icon"}
                onclick={() => (tileIconPicker = true)}
              >
                {#if tile?.tile?.icon}
                  <Icon value={tile.tile.icon} size={18} />
                {:else}
                  Choose glyph…
                {/if}
              </button>
              {#if tile?.tile?.icon}
                <button
                  type="button"
                  class="icon-btn"
                  title="Clear tile icon"
                  aria-label="Clear tile icon"
                  onclick={() => edit((t) => ({ ...t, icon: undefined }))}
                >
                  <span class="material-symbols-outlined">delete</span>
                </button>
              {/if}
            </div>
            <p class="note text-muted">
              The tile's face. Without an active condition it is the main icon;
              with one, the state look icons below win. Slot icons are separate.
            </p>
            <div class="look">
              {#each lookStates as state (state)}
                {@const lk = tile?.tile?.look?.[state] ?? {}}
                <div class="look-block">
                  <div class="look-state">
                    <span class="look-name"
                      >{activeCond ? state : "default"}</span
                    >
                    {#if activeCond}
                      <button
                        type="button"
                        class="btn btn-sm glyph-pick"
                        title={lk.glyph
                          ? `Glyph: ${iconTitle(lk.glyph)} — click to change`
                          : defaultGlyph
                            ? `Default glyph: ${defaultGlyph} — click to change`
                            : "Choose a glyph"}
                        onclick={() => (lookIconFor = state)}
                      >
                        {#if lk.glyph}
                          <Icon value={lk.glyph} size={16} />
                        {:else if defaultGlyph}
                          <span class="glyph-default"
                            ><Icon value={defaultGlyph} size={16} /></span
                          >
                        {:else}
                          icon…
                        {/if}
                      </button>
                    {:else}
                      <span class="note text-muted"
                        >State icons need an active condition.</span
                      >
                    {/if}
                    {@render lookColor(
                      "glow",
                      lk.glow,
                      `${state} glow colour`,
                      (v) => patchLook(state, { glow: v }),
                    )}
                    {@render lookColor(
                      "icon",
                      lk.color,
                      `${state} icon colour`,
                      (v) => patchLook(state, { color: v }),
                    )}
                    <label
                      class="check"
                      title="Dim the whole tile in this state (opt-in)"
                    >
                      <input
                        type="checkbox"
                        checked={lk.disabled === true}
                        onchange={(e) =>
                          patchLook(state, {
                            disabled: e.currentTarget.checked
                              ? true
                              : undefined,
                          })}
                      />
                      <span>Dim</span>
                    </label>
                    <div
                      class="look-bg"
                      title="Tile Background"
                      aria-label="Tile Background"
                    >
                      <span class="label-mono">BG</span>
                      <div class="look-bg-body">
                        <BackgroundEditor
                          background={lk.background ?? tile?.tile?.background}
                          onChange={(bg) =>
                            patchLook(state, { background: bg })}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        {#if id === "pin"}
          <div class="field">
            <div class="row">
              <input
                class="pin-input"
                type={pinShown ? "text" : "password"}
                inputmode="numeric"
                autocomplete="off"
                value={pinDraft}
                placeholder="no PIN"
                aria-label="Detail page PIN"
                title="Ask for this PIN before the detail page opens (view mode). Empty = no lock."
                disabled={!hasDetail}
                oninput={(e) => setPin(e.currentTarget.value)}
              />
              <span class="row-actions">
                <button
                  type="button"
                  class="icon-btn"
                  title={pinShown ? "Hide the PIN" : "Show the PIN"}
                  aria-label={pinShown ? "Hide the PIN" : "Show the PIN"}
                  disabled={!hasDetail || pinDraft === ""}
                  onclick={() => (pinShown = !pinShown)}
                >
                  <span class="material-symbols-outlined"
                    >{pinShown ? "visibility" : "visibility_off"}</span
                  >
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  title="Clear the PIN — the detail page opens freely again"
                  aria-label="Clear the PIN"
                  disabled={!hasDetail || pinDraft === ""}
                  onclick={() => setPin("")}
                >
                  <span class="material-symbols-outlined">close</span>
                </button>
              </span>
            </div>
            {#if pinInvalid}
              <p class="note text-muted">4-6 digits, numbers only.</p>
            {/if}
          </div>
        {/if}

        {#if id === "security"}
          <div class="field">
            <div class="row wrap">
              <p class="note text-muted">
                Secured tile, not visible externally.
              </p>
              <label
                class="check"
                class:check-danger={tile?.tile?.secured === true}
                title="Hidden from every list and from the display when iHome is opened through external access (https)."
              >
                <input
                  type="checkbox"
                  checked={tile?.tile?.secured === true}
                  onchange={(e) =>
                    edit((t) => ({
                      ...t,
                      secured: e.currentTarget.checked ? true : undefined,
                    }))}
                />
                <span>Secured</span>
              </label>
            </div>
          </div>
        {/if}
      {/snippet}
    </OptionTabs>

    <div class="field">
      <div class="row between">
        <span class="label-mono">Slots ({shownSlots.length})</span>
        <span class="row-actions">
          <button
            type="button"
            class="icon-btn"
            title="Add slot"
            aria-label="Add slot"
            onclick={() => requestAddSlot()}
          >
            <span class="material-symbols-outlined">add</span>
          </button>
          <button
            type="button"
            class="icon-btn"
            title="Apply a template to this tile"
            aria-label="Apply a template to this tile"
            disabled={!tile?.tile?.slots?.length}
            onclick={() => {
              applyTemplateError = "";
              applyTemplateOpen = true;
            }}
          >
            <span class="material-symbols-outlined">folder_open</span>
          </button>
          <!-- The detail page's eye (A47) rides the slots line: it shows the page
               over the display and never asks for the PIN; it dims when nothing of
               this tile lives in the detail page. -->
          <button
            type="button"
            class="icon-btn"
            class:on={detailShown}
            title={hasDetail
              ? detailShown
                ? "Hide the detail page"
                : "Show the detail page over the display"
              : "Nothing of this tile lives in the detail page"}
            aria-label={detailShown
              ? "Hide the detail page"
              : "Show the detail page"}
            aria-pressed={detailShown}
            disabled={!hasDetail}
            onclick={() => onDetailToggle?.(!detailShown)}
          >
            <span class="material-symbols-outlined">visibility</span>
          </button>
          <button
            type="button"
            class="icon-btn"
            title="Save this tile as a template"
            aria-label="Save this tile as a template"
            disabled={!tile?.tile?.slots?.length}
            onclick={() => {
              saveTemplateError = "";
              saveTemplateNote = "";
              saveTemplateOpen = true;
            }}
          >
            <span class="material-symbols-outlined">save</span>
          </button>
        </span>
      </div>
      {#if saveTemplateNote}
        <p class="note text-muted">{saveTemplateNote}</p>
      {/if}
      <div class="slot-list">
        {#each shownSlots as slot, i (i)}
          <div
            class="item slot-item"
            class:not-now={!slotVisible(slot, tileActive)}
            class:open={expandedSlot === i}
          >
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="item-line" onclick={(e) => onSlotLineClick(e, i)}>
              <button
                type="button"
                class="name slot-head"
                aria-expanded={expandedSlot === i}
                onclick={() => toggleSlot(i)}
              >
                <span class="slot-kind-icon" title={kindLabel(slot.kind)}>
                  <Icon value={KIND_GLYPH[slot.kind]} size={17} />
                </span>
                {#if slot.icon && slot.icon.enabled !== false && slot.icon.glyph}
                  <Icon value={slot.icon.glyph} size={15} />
                {/if}
                {#if slot.spark && slot.spark.enabled !== false}
                  <Icon value="show_chart" size={15} />
                {/if}
                <span
                  class="slot-summary"
                  title={slotLabel(slot)}
                  oncontextmenu={(e) =>
                    openStateCopy(e, sourceStateId(slot.source))}
                >
                  <span class="slot-name">{slotLabel(slot)}</span>
                </span>
                {#if slot === tileHeadlineSlot(shownSlots)}
                  <span
                    class="hint-badge"
                    title="The tile's face: its icon is the big one, the detail header's and the accent's."
                    >headline</span
                  >
                {/if}
              </button>
              <span class="item-actions">
                <button
                  type="button"
                  class="icon-btn"
                  class:on={slotTileMode(slot) !== "hidden"}
                  title={tileTitle(slot)}
                  aria-label={tileTitle(slot)}
                  onclick={() => setTileMode(i, nextTileMode(slot))}
                >
                  <span class="material-symbols-outlined"
                    >{TILE_GLYPH[slotTileMode(slot)]}</span
                  >
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  title={detailTitle(slot)}
                  aria-label={detailTitle(slot)}
                  onclick={() => setDetailWidth(i, nextDetail(slot))}
                >
                  <span class="material-symbols-outlined"
                    >{DETAIL_GLYPH[detailSpan(slot)]}</span
                  >
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  class:on={!!slot.showWhen}
                  title={showTitle(slot)}
                  aria-label={showTitle(slot)}
                  onclick={() => cycleShowWhen(i, slot)}
                >
                  <span class="material-symbols-outlined"
                    >{SHOW_GLYPH[slot.showWhen ?? "both"]}</span
                  >
                </button>
                {#if i === 0}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Add slot above"
                    aria-label="Add slot above"
                    onclick={() => requestAddSlot(0)}
                  >
                    <span class="material-symbols-outlined">add</span>
                  </button>
                {:else}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Move up"
                    aria-label="Move slot up"
                    onclick={() => edit((t) => moveSlot(t, i, i - 1))}
                  >
                    <span class="material-symbols-outlined">arrow_upward</span>
                  </button>
                {/if}
                {#if i === shownSlots.length - 1}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Add slot below"
                    aria-label="Add slot below"
                    onclick={() => requestAddSlot()}
                  >
                    <span class="material-symbols-outlined">add</span>
                  </button>
                {:else}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Move down"
                    aria-label="Move slot down"
                    onclick={() => edit((t) => moveSlot(t, i, i + 1))}
                  >
                    <span class="material-symbols-outlined">arrow_downward</span
                    >
                  </button>
                {/if}
                <button
                  type="button"
                  class="icon-btn danger"
                  title={shownSlots.length <= 1
                    ? "One slot must stay — a tile is never empty"
                    : "Remove slot"}
                  aria-label="Remove slot"
                  disabled={shownSlots.length <= 1}
                  onclick={() => (pendingSlotDelete = i)}
                >
                  <span class="material-symbols-outlined">delete</span>
                </button>
              </span>
            </div>
            {#if slotOverrideMissing(slot)}
              <div class="slot-line">
                <span class="warn"
                  >override deleted — the tile shows the raw state</span
                >
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => (sourcePickerFor = i)}>Bind…</button
                >
              </div>
            {:else if slotUnresolved(slot)}
              <div class="slot-line">
                <span class="warn">not assigned — bind or remove</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => (sourcePickerFor = i)}>Bind…</button
                >
              </div>
            {/if}
            {#if !activeCond && slot.showWhen}
              <div class="slot-line">
                <span class="note text-muted"
                  >only when {slot.showWhen} — no active condition set</span
                >
              </div>
            {/if}
            {#if expandedSlot === i}
              <div class="item-editor slot-editor">
                <div class="row wrap">
                  <label class="small">
                    <span class="label-mono">Kind</span>
                    <select
                      value={slot.kind}
                      onchange={(e) =>
                        edit((t) =>
                          patchSlot(t, i, {
                            kind: e.currentTarget.value as SlotKind,
                          }),
                        )}
                    >
                      {#each Object.keys(KIND_GLYPH) as k (k)}
                        <option value={k}>{k}</option>
                      {/each}
                    </select>
                  </label>
                  {#if slot.kind === "link"}
                    {@const testUrl = linkTestUrl(slot)}
                    {@const sourceUrl = linkStateValue(slot)}
                    {@const hasSource = !!slot.source}
                    <label class="small grow">
                      <span class="label-mono">URL</span>
                      <input
                        type="text"
                        disabled={hasSource}
                        placeholder={hasSource
                          ? "state has no string value — fixed URL fallback"
                          : "https://… or {{Constant}}"}
                        title={hasSource
                          ? "The selected state supplies the link URL; the fixed URL is only the fallback when the state is empty."
                          : "A fixed address, or a template with {{Constant}}/{{Variable}}. A state source wins while it holds a string."}
                        value={hasSource
                          ? sourceUrl
                          : String(slot.options?.url ?? "")}
                        oninput={(e) =>
                          patchOptions(i, {
                            url: e.currentTarget.value.trim() || undefined,
                          })}
                      />
                    </label>
                    <div class="small grow">
                      <span class="label-mono">From state</span>
                      <button
                        type="button"
                        class="btn btn-sm source-pick"
                        title="Read the link URL from a state's string value"
                        onclick={() => (frameSourceFor = i)}
                        oncontextmenu={(e) =>
                          openStateCopy(e, sourceStateId(slot.source))}
                      >
                        <Icon value="edit" size={15} />
                        <span class="source-name">{stateSourceLabel(slot)}</span
                        >
                      </button>
                    </div>
                    {#if slot.source}
                      <button
                        type="button"
                        class="icon-btn"
                        title="Use the fixed URL again"
                        aria-label="Clear the link state"
                        onclick={() =>
                          edit((t) => patchSlot(t, i, { source: undefined }))}
                      >
                        <span class="material-symbols-outlined">delete</span>
                      </button>
                    {/if}
                    <div class="row wrap link-actions">
                      <button
                        type="button"
                        class="btn btn-sm link-test"
                        disabled={!testUrl}
                        title={testUrl || "Set a safe URL or a URL state first"}
                        onclick={() => openLinkTest(slot)}
                      >
                        <Icon value="open_in_new" size={15} />
                        <span>Test link</span>
                      </button>
                      <label
                        class="check"
                        title="Open the link in a new browser tab"
                      >
                        <input
                          type="checkbox"
                          checked={slot.options?.newTab === true}
                          onchange={(e) =>
                            patchOptions(i, {
                              newTab: e.currentTarget.checked
                                ? true
                                : undefined,
                            })}
                        />
                        <span>new window</span>
                      </label>
                    </div>
                    {#if hasSource && !sourceUrl}
                      <p class="hint text-muted">
                        The selected state has no string value;
                        {#if slot.options?.url}
                          using the fixed URL
                          <span class="mono">{slot.options.url}</span>.
                        {:else}
                          clear the state or set a URL after clearing it.
                        {/if}
                      </p>
                    {/if}
                  {:else if slot.kind === "frame"}
                    <label class="small grow">
                      <span class="label-mono">URL</span>
                      <input
                        type="text"
                        placeholder="samsung.html or /echarts/index.html?preset=…"
                        title={"Use a path relative to /ihome/ so it also works through ioBroker Pro. {{origin}}, {{base}} and //path are substituted; a full http://LAN URL works only at home."}
                        value={String(slot.options?.url ?? "")}
                        oninput={(e) =>
                          patchOptions(i, {
                            url: e.currentTarget.value.trim() || undefined,
                          })}
                      />
                    </label>
                    <label
                      class="check"
                      title="Presses fall through to the tile — its long-press opens the modal, and the page can no longer be clicked or scrolled."
                    >
                      <input
                        type="checkbox"
                        checked={slot.options?.inert === true}
                        onchange={(e) =>
                          patchOptions(i, {
                            inert: e.currentTarget.checked ? true : undefined,
                          })}
                      />
                      <span>ignore pointer</span>
                    </label>
                    <div class="small grow">
                      <span class="label-mono">From state</span>
                      <button
                        type="button"
                        class="btn btn-sm source-pick"
                        title="Read the frame URL from a state's string value"
                        onclick={() => (frameSourceFor = i)}
                        oncontextmenu={(e) =>
                          openStateCopy(e, sourceStateId(slot.source))}
                      >
                        <Icon value="edit" size={15} />
                        <span class="source-name">{stateSourceLabel(slot)}</span
                        >
                      </button>
                    </div>
                    {#if slot.source}
                      <button
                        type="button"
                        class="icon-btn"
                        title="Use the fixed URL again"
                        aria-label="Clear the frame state"
                        onclick={() =>
                          edit((t) => patchSlot(t, i, { source: undefined }))}
                      >
                        <span class="material-symbols-outlined">delete</span>
                      </button>
                    {/if}
                  {:else if slot.kind === "html"}
                    <div class="small grow html-block">
                      <label class="small grow">
                        <span class="label-mono">HTML</span>
                        <textarea
                          class="html-input"
                          rows="8"
                          placeholder="<!doctype html>…"
                          value={String(slot.options?.html ?? "")}
                          oninput={(e) =>
                            patchOptions(i, { html: e.currentTarget.value })}
                        ></textarea>
                      </label>
                      <p class="url-help text-muted">
                        Use <span class="mono">{"{{base}}"}</span> or
                        <span class="mono">{"{{origin}}"}</span> for local links:
                        base is relative in production (works locally and through
                        ioBroker Pro), the broker URL in dev; origin is the page/broker
                        origin.
                      </p>
                      <div class="row">
                        <div class="small grow">
                          <span class="label-mono">From state</span>
                          <button
                            type="button"
                            class="btn btn-sm source-pick"
                            title="Read the HTML from a state's string value"
                            onclick={() => (htmlSourceFor = i)}
                            oncontextmenu={(e) =>
                              openStateCopy(e, sourceStateId(slot.source))}
                          >
                            <Icon value="edit" size={15} />
                            <span class="source-name"
                              >{stateSourceLabel(slot)}</span
                            >
                          </button>
                        </div>
                        {#if slot.source}
                          <button
                            type="button"
                            class="icon-btn"
                            title="Use the inline HTML again"
                            aria-label="Clear the HTML state"
                            onclick={() =>
                              edit((t) =>
                                patchSlot(t, i, { source: undefined }),
                              )}
                          >
                            <span class="material-symbols-outlined">delete</span
                            >
                          </button>
                        {/if}
                      </div>
                    </div>
                  {:else}
                    <div class="small grow">
                      <span class="label-mono">Source</span>
                      <button
                        type="button"
                        class="btn btn-sm source-pick"
                        title={slot.source
                          ? `Change source — now ${slotLabel(slot)}`
                          : "Choose a source"}
                        onclick={() => (sourcePickerFor = i)}
                        oncontextmenu={(e) =>
                          openStateCopy(e, sourceStateId(slot.source))}
                      >
                        <Icon value="edit" size={15} />
                        <span class="source-name">{slotLabel(slot)}</span>
                      </button>
                    </div>
                  {/if}
                </div>
                <div class="row placement">
                  <label class="small grow">
                    <span class="label-mono">Tile</span>
                    <select
                      value={slotTileMode(slot)}
                      title="Value/button in the tile body, a corner badge, or no tile entry"
                      onchange={(e) =>
                        setTileMode(i, e.currentTarget.value as SlotTile)}
                    >
                      <option value="hidden">not shown</option>
                      {#if slot.kind !== "badge"}
                        <option value="normal">value / button</option>
                      {/if}
                      <option value="badge">badge</option>
                    </select>
                  </label>
                  <label class="small grow">
                    <span class="label-mono">Detail</span>
                    <select
                      value={detailSpan(slot)}
                      title="Full line, a small half line (pairs with the next small one), or no row"
                      onchange={(e) =>
                        setDetailWidth(
                          i,
                          e.currentTarget.value as "full" | "half" | "hidden",
                        )}
                    >
                      <option value="hidden">not shown</option>
                      <option value="half">small (half)</option>
                      <option value="full">full line</option>
                    </select>
                  </label>
                </div>
                {#if slot.kind === "frame"}
                  <UrlTemplatePreview text={framePreviewText(slot)} />
                {/if}
                <div class="row">
                  <label class="small grow">
                    <span class="label-mono">Label</span>
                    <input
                      type="text"
                      value={slot.label ?? ""}
                      oninput={(e) =>
                        edit((t) =>
                          patchSlot(t, i, {
                            label: e.currentTarget.value.trim() || undefined,
                          }),
                        )}
                    />
                  </label>
                  {#if slot.kind === "value"}
                    <label
                      class="check"
                      title="Show the unit (off saves width)"
                    >
                      <input
                        type="checkbox"
                        checked={slot.options?.hideUnit !== true}
                        onchange={(e) =>
                          patchOptions(i, {
                            hideUnit: e.currentTarget.checked
                              ? undefined
                              : true,
                          })}
                      />
                      <span>unit</span>
                    </label>
                  {/if}
                  {#if slot.kind !== "value" || slot.options?.hideUnit !== true}
                    <label class="small">
                      {#if slot.kind !== "value"}
                        <span class="label-mono">Unit</span>
                      {/if}
                      <input
                        type="text"
                        class="unit-input"
                        aria-label="Unit"
                        value={slot.unit ?? ""}
                        placeholder={inheritedUnit(i) || "— none —"}
                        title={`Display unit. ${
                          inheritedUnit(i)
                            ? `Empty inherits ${inheritedUnit(i)}. `
                            : "No unit on the source. "
                        }A date/time state also accepts ago, time, date, datetime or a pattern like HH:mm:ss.`}
                        oninput={(e) =>
                          edit((t) =>
                            patchSlot(t, i, {
                              unit: e.currentTarget.value.trim() || undefined,
                            }),
                          )}
                      />
                    </label>
                  {/if}
                </div>
                {#if slot.kind === "value"}
                  <div class="row">
                    <label class="small">
                      <span class="label-mono">decimals</span>
                      <input
                        type="number"
                        class="num-input"
                        value={String(slot.options?.decimals ?? "")}
                        oninput={(e) =>
                          patchOptions(i, {
                            decimals: num(e.currentTarget.value),
                          })}
                      />
                    </label>
                  </div>
                {/if}
                {#if sparkAvailable(i)}
                  <div class="row">
                    <label
                      class="check"
                      title="Off keeps the colour and its homes but draws nothing"
                    >
                      <input
                        type="checkbox"
                        checked={slot.spark !== undefined &&
                          slot.spark.enabled !== false}
                        disabled={!sparkReady(i)}
                        onchange={(e) =>
                          e.currentTarget.checked
                            ? setSpark(i, { enabled: true })
                            : setSpark(i, { enabled: false })}
                      />
                      <span>Sparkline</span>
                    </label>
                    {#if slot.spark}
                      <div class="small">
                        <span class="label-mono">chart</span>
                        <ColorSelect
                          label="Chart colour"
                          defaultLabel="auto"
                          value={slot.spark.color}
                          onChange={(v) => setSpark(i, { color: v })}
                        />
                      </div>
                      <button
                        type="button"
                        class="icon-btn"
                        class:on={slot.spark.where !== undefined}
                        title={sparkWhereTitle(i)}
                        aria-label={sparkWhereTitle(i)}
                        onclick={() =>
                          edit((t) =>
                            patchSpark(t, i, {
                              where:
                                nextSparkWhere(i) === "both"
                                  ? undefined
                                  : nextSparkWhere(i),
                            }),
                          )}
                      >
                        <span class="material-symbols-outlined"
                          >{WHERE_GLYPH[slot.spark.where ?? "both"]}</span
                        >
                      </button>
                    {/if}
                  </div>
                  {#if !sparkConfigured(i)}
                    <p class="note text-muted">
                      No history for this state yet — add a history source in
                      the state editor first.
                    </p>
                  {/if}
                {/if}
                {#if slot.kind === "level"}
                  <div class="row">
                    <label class="small">
                      <span class="label-mono">min</span>
                      <input
                        type="number"
                        class="num-input"
                        value={String(slot.options?.min ?? "")}
                        oninput={(e) =>
                          patchOptions(i, { min: num(e.currentTarget.value) })}
                      />
                    </label>
                    <label class="small">
                      <span class="label-mono">max</span>
                      <input
                        type="number"
                        class="num-input"
                        value={String(slot.options?.max ?? "")}
                        oninput={(e) =>
                          patchOptions(i, { max: num(e.currentTarget.value) })}
                      />
                    </label>
                    <label class="small">
                      <span class="label-mono">step</span>
                      <input
                        type="number"
                        class="num-input"
                        value={String(slot.options?.step ?? "")}
                        oninput={(e) =>
                          patchOptions(i, {
                            step: num(e.currentTarget.value),
                          })}
                      />
                    </label>
                  </div>
                {/if}
                {#if slot.kind === "badge" || slotTileMode(slot) === "badge"}
                  <div class="slot-group">
                    <span class="label-mono group-label">Badge</span>
                    <div class="row">
                      <label class="small">
                        <span class="label-mono">shows</span>
                      <select
                        value={badgeShows(slot)}
                        onchange={(e) =>
                          patchOptions(i, {
                            derive:
                              e.currentTarget.value === "value"
                                ? undefined
                                : e.currentTarget.value,
                            of: undefined,
                          })}
                      >
                        <option value="value">value</option>
                        <option value="ago">time since</option>
                        <option value="offline">offline</option>
                      </select>
                    </label>
                    {#if badgeShows(slot) === "ago"}
                      <label class="small">
                        <span class="label-mono">from</span>
                        <select
                          value={String(slot.options?.from ?? "ts")}
                          onchange={(e) =>
                            patchOptions(i, {
                              from:
                                e.currentTarget.value === "lc"
                                  ? "lc"
                                  : undefined,
                            })}
                        >
                          <option value="ts">update (ts)</option>
                          <option value="lc">change (lc)</option>
                        </select>
                      </label>
                    {/if}
                    <label
                      class="check"
                      title="Show the badge icon; off keeps only the reading"
                    >
                      <input
                        type="checkbox"
                        checked={slot.options?.hideIcon !== true}
                        onchange={(e) =>
                          patchOptions(i, {
                            hideIcon: e.currentTarget.checked
                              ? undefined
                              : true,
                          })}
                      />
                      <span>icon</span>
                    </label>
                    <label
                      class="check"
                      title="Show the reading next to the icon; off keeps a compact icon-only badge"
                    >
                      <input
                        type="checkbox"
                        checked={slot.options?.badgeLabel !== false}
                        onchange={(e) =>
                          patchOptions(i, {
                            badgeLabel: e.currentTarget.checked
                              ? undefined
                              : false,
                          })}
                      />
                      <span>value</span>
                    </label>
                  </div>
                  <div class="row">
                    <label class="small">
                      <span class="label-mono">x</span>
                      <select
                        value={String(slot.options?.x ?? "")}
                        onchange={(e) =>
                          patchOptions(i, {
                            x: e.currentTarget.value || undefined,
                          })}
                      >
                        <option
                          value=""
                          title="auto: first free of top-right, bottom-right, top-left, bottom-left"
                          >auto</option
                        >
                        <option value="left">left</option>
                        <option value="center">center</option>
                        <option value="right">right</option>
                      </select>
                    </label>
                    <label class="small">
                      <span class="label-mono">y</span>
                      <select
                        value={String(slot.options?.y ?? "")}
                        onchange={(e) =>
                          patchOptions(i, {
                            y: e.currentTarget.value || undefined,
                          })}
                      >
                        <option
                          value=""
                          title="auto: first free of top-right, bottom-right, top-left, bottom-left"
                          >auto</option
                        >
                        <option value="top">top</option>
                        <option value="middle">middle</option>
                        <option value="bottom">bottom</option>
                      </select>
                    </label>
                    <div class="small">
                      <span class="label-mono">colour</span>
                      <ColorSelect
                        label="Badge colour"
                        value={typeof slot.options?.color === "string"
                          ? slot.options.color
                          : undefined}
                        onChange={(v) => patchOptions(i, { color: v })}
                      />
                    </div>
                  </div>
                  <div class="row wrap">
                    <div class="small">
                      <span class="label-mono">bg</span>
                      <ColorSelect
                        label="Badge background"
                        value={typeof slot.options?.background === "string"
                          ? slot.options.background
                          : undefined}
                        onChange={(v) => patchOptions(i, { background: v })}
                      />
                    </div>
                    <label class="check" title="Use a heavier badge label">
                      <input
                        type="checkbox"
                        checked={slot.options?.bold === true}
                        onchange={(e) =>
                          patchOptions(i, {
                            bold: e.currentTarget.checked ? true : undefined,
                          })}
                      />
                      <span>Bold</span>
                    </label>
                  </div>
                  </div>
                {/if}
                {#if ICON_KINDS.includes(slot.kind)}
                  <div class="row slot-settings">
                    <span class="setting-group">
                      <label
                        class="check"
                        title="Off hides this slot's own icon; the tile Look and device icon still show"
                      >
                        <input
                          type="checkbox"
                          checked={slot.icon !== undefined &&
                            slot.icon.enabled !== false}
                          onchange={(e) =>
                            e.currentTarget.checked
                              ? enableIcon(i)
                              : setIcon(i, { enabled: false })}
                        />
                        <span>Icon</span>
                      </label>
                      {#if slot.icon && slot.icon.enabled !== false}
                        <button
                          type="button"
                          class="btn btn-sm glyph-pick"
                          title={slot.icon.glyph
                            ? `Glyph: ${iconTitle(slot.icon.glyph)} — click to change`
                            : "Choose a glyph"}
                          onclick={() => (iconPickerFor = i)}
                        >
                          {#if slot.icon.glyph}
                            <Icon value={slot.icon.glyph} size={18} />
                          {:else}
                            Choose glyph…
                          {/if}
                        </button>
                        <WhereButton
                          where={slot.icon.where ?? "both"}
                          title={iconWhereTitle(i)}
                          active={slot.icon.where !== undefined}
                          onCycle={() =>
                            edit((t) =>
                              patchIcon(t, i, {
                                where:
                                  nextIconWhere(i) === "both"
                                    ? undefined
                                    : nextIconWhere(i),
                              }),
                            )}
                        />
                      {/if}
                    </span>
                    <span class="setting-group name-group">
                      <span class="label-mono">Label</span>
                      <WhereButton
                        where={labelWhereOf(slot)}
                        title={labelWhereTitle(slot)}
                        active={labelWhereOf(slot) !== "modal"}
                        onCycle={() => cycleLabelWhere(i, slot)}
                      />
                    </span>
                    {#if VALUE_KINDS.includes(slot.kind)}
                      <span class="setting-group">
                        <label
                          class="check"
                          title="Off hides the value or widget; the slot and its icon stay"
                        >
                          <input
                            type="checkbox"
                            checked={slot.options?.hideValue !== true}
                            onchange={(e) =>
                              patchOptions(i, {
                                hideValue: e.currentTarget.checked
                                  ? undefined
                                  : true,
                              })}
                          />
                          <span>Value</span>
                        </label>
                        <WhereButton
                          where={valueWhereOf(slot)}
                          title={valueWhereTitle(slot)}
                          active={valueWhereOf(slot) !== "both"}
                          onCycle={() => cycleValueWhere(i, slot)}
                        />
                        {#if WRITABLE_KINDS.includes(slot.kind)}
                          <label
                            class="check"
                            title="Show the value but ignore taps and drags on the tile and in the detail page, even when the state is writable"
                          >
                            <input
                              type="checkbox"
                              checked={slot.readonly === true}
                              onchange={(e) =>
                                edit((t) =>
                                  patchSlot(t, i, {
                                    readonly: e.currentTarget.checked
                                      ? true
                                      : undefined,
                                  }),
                                )}
                            />
                            <span>Read-only</span>
                          </label>
                        {/if}
                      </span>
                    {/if}
                  </div>
                  {#if slot.icon && slot.icon.enabled !== false && !slot.icon.glyph && !(slot.rules ?? []).some((r) => r.icon)}
                    <p class="note text-muted">
                      No glyph yet — choose one, let a rule supply it, or use
                      the device icon.
                    </p>
                  {/if}
                  {#if i === mainSlotIndex && slot.icon?.enabled === false}
                    <p class="note text-muted">
                      The tile Look and device icon still show; this switch
                      hides only the slot's own fallback.
                    </p>
                  {/if}
                {/if}
                <div class="slot-rules">
                  <div class="row between">
                    <span class="label-mono"
                      >Rules ({slot.rules?.length ?? 0})</span
                    >
                    <span class="item-actions">
                      <button
                        type="button"
                        class="icon-btn"
                        title="How rules work"
                        aria-label="How rules work"
                        aria-expanded={rulesHelpFor === i}
                        onclick={() =>
                          (rulesHelpFor = rulesHelpFor === i ? null : i)}
                      >
                        <span class="material-symbols-outlined">help</span>
                      </button>
                      <button
                        type="button"
                        class="icon-btn"
                        title="Add rule"
                        aria-label="Add rule"
                        onclick={() => addRuleAt(i)}
                      >
                        <span class="material-symbols-outlined">add</span>
                      </button>
                    </span>
                  </div>
                  {#if rulesHelpFor === i}
                    <div class="rule-help text-muted">
                      <p>
                        Each rule has a <code>when</code> expression
                        (JavaScript, exact <code>true</code> only). Matching
                        rules apply in order, and the
                        <strong>last match wins</strong>
                        for each setting. The dot shows the live result: green = true,
                        red = error.
                      </p>
                      <p>
                        <strong>icon</strong> replaces the glyph,
                        <strong>colour</strong> tints it, <strong>glow</strong>
                        adds the glow, <strong>hidden</strong> hides the slot,
                        <strong>disabled</strong> makes the control inert,
                        <strong>background</strong> sets the cell background and
                        <strong>tone</strong> colours badges.
                        <strong>only</strong> is a visibility gate: with at
                        least one <code>only</code> rule the slot shows only while
                        one of them matches. Use the arrows to reorder.
                      </p>
                      <p>
                        Names are the control's feature or label, lowercased
                        with
                        <code>_</code>: a control labelled “Bewegung” is
                        <code>bewegung</code>. Controls that share a feature get
                        a suffix (<code>power</code>, <code>power2</code>, …).
                        <code>self</code> is this slot's own value, so a lamp
                        slot can react to
                        <code>self === true</code>; <code>active</code> is the
                        tile's active condition. Use
                        <code>get("state.id")</code> for a raw state.
                      </p>
                    </div>
                  {/if}
                  {#each slot.rules ?? [] as rule, ri (ri)}
                    {@const ruleOpen =
                      openRule?.slot === i && openRule.rule === ri}
                    <div class="item" class:open={ruleOpen}>
                      <!-- svelte-ignore a11y_click_events_have_key_events -->
                      <!-- svelte-ignore a11y_no_static_element_interactions -->
                      <div
                        class="item-line"
                        onclick={(e) => onRuleLineClick(e, i, ri)}
                      >
                        <span
                          class="dot"
                          class:true={ruleDot(rule.when, i) === "true"}
                          class:error={ruleDot(rule.when, i) === "error"}
                          title="Live result of this expression"
                        ></span>
                        <button
                          type="button"
                          class="name rule-when"
                          aria-expanded={ruleOpen}
                          onclick={() => toggleRule(i, ri)}
                        >
                          {rule.when || "(no condition)"}
                        </button>
                        <span class="item-actions">
                          <button
                            type="button"
                            class="icon-btn"
                            title="Move up"
                            aria-label="Move rule up"
                            disabled={ri === 0}
                            onclick={() => moveRuleAt(i, ri, ri - 1)}
                          >
                            <span class="material-symbols-outlined"
                              >arrow_upward</span
                            >
                          </button>
                          <button
                            type="button"
                            class="icon-btn"
                            title="Move down"
                            aria-label="Move rule down"
                            disabled={ri === (slot.rules?.length ?? 0) - 1}
                            onclick={() => moveRuleAt(i, ri, ri + 1)}
                          >
                            <span class="material-symbols-outlined"
                              >arrow_downward</span
                            >
                          </button>
                          <button
                            type="button"
                            class="icon-btn"
                            title="Remove rule"
                            aria-label="Remove rule"
                            onclick={() => removeRuleAt(i, ri)}
                          >
                            <span class="material-symbols-outlined">delete</span
                            >
                          </button>
                        </span>
                      </div>
                      {#if ruleOpen}
                        <div class="item-editor">
                          <div class="rule-line">
                            <input
                              type="text"
                              class="when"
                              placeholder="when… e.g. power == 1"
                              value={rule.when}
                              aria-label="Rule condition"
                              oninput={(e) =>
                                edit((t) =>
                                  patchRule(t, i, ri, {
                                    when: e.currentTarget.value,
                                  }),
                                )}
                            />
                          </div>
                          <div class="rule-line">
                            <button
                              type="button"
                              class="btn btn-sm rule-icon"
                              title={rule.icon
                                ? `Icon: ${rule.icon}`
                                : "Choose an icon"}
                              aria-label={rule.icon
                                ? "Change rule icon"
                                : "Choose rule icon"}
                              onclick={() =>
                                (ruleIconFor = { slot: i, rule: ri })}
                            >
                              {#if rule.icon}
                                <Icon value={rule.icon} size={16} />
                              {:else}
                                icon…
                              {/if}
                            </button>
                            {#if rule.icon}
                              <button
                                type="button"
                                class="btn btn-sm"
                                onclick={() =>
                                  edit((t) =>
                                    patchRule(t, i, ri, { icon: undefined }),
                                  )}>clear</button
                              >
                            {/if}
                            <div class="small">
                              <span class="label-mono">colour</span>
                              <ColorSelect
                                label="Rule colour"
                                value={rule.color}
                                onChange={(v) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, { color: v }),
                                  )}
                              />
                            </div>
                            {#if rule.color}
                              <button
                                type="button"
                                class="btn btn-sm"
                                onclick={() =>
                                  edit((t) =>
                                    patchRule(t, i, ri, { color: undefined }),
                                  )}>clear</button
                              >
                            {/if}
                            <label class="check">
                              <input
                                type="checkbox"
                                checked={rule.glow === true}
                                onchange={(e) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, {
                                      glow:
                                        e.currentTarget.checked || undefined,
                                    }),
                                  )}
                              />
                              <span>glow</span>
                            </label>
                            <label class="check">
                              <input
                                type="checkbox"
                                checked={rule.hidden === true}
                                onchange={(e) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, {
                                      hidden:
                                        e.currentTarget.checked || undefined,
                                    }),
                                  )}
                              />
                              <span>hidden</span>
                            </label>
                            <label
                              class="check"
                              title="Show the slot only while this rule matches"
                            >
                              <input
                                type="checkbox"
                                checked={rule.only === true}
                                onchange={(e) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, {
                                      only:
                                        e.currentTarget.checked || undefined,
                                    }),
                                  )}
                              />
                              <span>only</span>
                            </label>
                            <label class="check">
                              <input
                                type="checkbox"
                                checked={rule.disabled === true}
                                onchange={(e) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, {
                                      disabled:
                                        e.currentTarget.checked || undefined,
                                    }),
                                  )}
                              />
                              <span>disabled</span>
                            </label>
                          </div>
                          <div class="rule-line">
                            <div class="small grow">
                              <span class="label-mono">background</span>
                              <ColorSelect
                                label="Rule background colour"
                                value={rule.background}
                                onChange={(v) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, { background: v }),
                                  )}
                              />
                            </div>
                            <label class="small">
                              <span class="label-mono">tone</span>
                              <select
                                value={rule.tone ?? ""}
                                onchange={(e) =>
                                  edit((t) =>
                                    patchRule(t, i, ri, {
                                      tone: e.currentTarget.value || undefined,
                                    }),
                                  )}
                              >
                                <option value="">—</option>
                                <option value="info">info</option>
                                <option value="ok">ok</option>
                                <option value="warn">warn</option>
                                <option value="danger">danger</option>
                              </select>
                            </label>
                          </div>
                        </div>
                      {/if}
                    </div>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}

  {#if saveTemplateOpen && tile?.tile}
    <SaveTemplateModal
      suggestedName={tileTemplateName}
      suggestedType={tileTemplateType}
      error={saveTemplateError}
      onSave={saveTileTemplate}
      onClose={() => (saveTemplateOpen = false)}
    />
  {/if}
  {#if applyTemplateOpen && tile?.tile}
    <ApplyTemplateModal
      templates={allTemplates}
      error={applyTemplateError}
      warning={applyTemplateWarning}
      onPick={(template) => void applyTemplate(template)}
      onClose={() => (applyTemplateOpen = false)}
    />
  {/if}
  {#if iconPicker}
    <IconPicker
      icon={iconPicker === "page" ? page?.icon : section?.icon}
      onPick={(value) => {
        if (iconPicker === "page") setPage({ icon: value });
        else setSection({ icon: value });
        iconPicker = null;
      }}
      onClose={() => (iconPicker = null)}
    />
  {/if}

  {#if activePicker}
    {#key overrideVersion}
      <SourcePicker
        mode="source"
        title="Choose a source"
        slots={shownSlots}
        currentState={sourceStateId(activeCond?.source)}
        currentSource={activeCond?.source}
        onSource={setActiveSource}
        onClose={() => (activePicker = false)}
      />
    {/key}
  {/if}

  {#if sourcePickerFor !== null}
    {#key overrideVersion}
      <SourcePicker
        mode="source"
        title="Choose a source"
        slots={shownSlots}
        currentState={sourceStateId(shownSlots[sourcePickerFor]?.source)}
        currentSource={shownSlots[sourcePickerFor]?.source}
        onSource={(source) => {
          const slotIndex = sourcePickerFor;
          sourcePickerFor = null;
          if (slotIndex === null) return;
          edit((t) => setMainSlotSource(t, slotIndex, source));
        }}
        onClose={() => (sourcePickerFor = null)}
      />
    {/key}
  {/if}

  {#if htmlSourceFor !== null}
    <SourcePicker
      mode="state"
      title="Choose an HTML state"
      currentState={htmlSourceFor === null
        ? ""
        : sourceStateId(shownSlots[htmlSourceFor]?.source)}
      onState={(id) => {
        const slotIndex = htmlSourceFor;
        htmlSourceFor = null;
        if (slotIndex === null) return;
        edit((t) =>
          patchSlot(t, slotIndex, { source: { kind: "state", stateId: id } }),
        );
      }}
      onClose={() => (htmlSourceFor = null)}
    />
  {/if}

  {#if frameSourceFor !== null}
    <SourcePicker
      mode="state"
      title={shownSlots[frameSourceFor]?.kind === "link"
        ? "Choose a link URL state"
        : "Choose a frame state"}
      currentState={frameSourceFor === null
        ? ""
        : sourceStateId(shownSlots[frameSourceFor]?.source)}
      onState={(id) => {
        const slotIndex = frameSourceFor;
        frameSourceFor = null;
        if (slotIndex === null) return;
        edit((t) =>
          patchSlot(t, slotIndex, { source: { kind: "state", stateId: id } }),
        );
      }}
      onClose={() => (frameSourceFor = null)}
    />
  {/if}

  {#if ruleIconFor}
    <IconPicker
      icon={shownSlots[ruleIconFor.slot]?.rules?.[ruleIconFor.rule]?.icon}
      onPick={(value) => {
        const target = ruleIconFor;
        ruleIconFor = null;
        if (!target) return;
        edit((t) =>
          patchRule(t, target.slot, target.rule, {
            icon: value || undefined,
          }),
        );
      }}
      onClose={() => (ruleIconFor = null)}
    />
  {/if}

  {#if iconPickerFor !== null}
    <IconPicker
      icon={shownSlots[iconPickerFor]?.icon?.glyph}
      onPick={(value) => {
        const target = iconPickerFor;
        iconPickerFor = null;
        if (target === null) return;
        const glyph = value.trim();
        edit((t) => {
          const next = patchIcon(t, target, {
            glyph: glyph || undefined,
            enabled: glyph ? true : false,
          });
          // A chosen glyph is the face the user wants; a rule's glyph would hide
          // it, so the rules lose theirs (colours and `disabled` stay).
          return glyph ? clearRuleIcons(next, target) : next;
        });
      }}
      onClose={() => (iconPickerFor = null)}
    />
  {/if}

  {#if tileIconPicker}
    <IconPicker
      icon={tile?.tile?.icon}
      twins
      onPick={(value, meta) => {
        tileIconPicker = false;
        edit((t) => applyPoolIcon(t, value, meta?.active));
      }}
      onClose={() => (tileIconPicker = false)}
    />
  {/if}

  {#if lookIconFor !== null}
    <IconPicker
      icon={tile?.tile?.look?.[lookIconFor]?.glyph}
      onPick={(value, meta) => {
        const target = lookIconFor;
        lookIconFor = null;
        if (target === null) return;
        const glyph = (
          target === "active" ? (meta?.active ?? value) : value
        ).trim();
        patchLook(target, { glyph: glyph || undefined });
      }}
      onClose={() => (lookIconFor = null)}
    />
  {/if}

  {#if pendingSlotDelete !== null}
    <ConfirmModal
      title={slotDeleteTitle(pendingSlotDelete)}
      confirmLabel="Delete"
      onConfirm={() => {
        const index = pendingSlotDelete;
        pendingSlotDelete = null;
        if (index !== null) removeSlotAt(index);
      }}
      onCancel={() => (pendingSlotDelete = null)}
    />
  {/if}

  {#if copyMenu}
    {@const id = copyMenu.id}
    <ContextMenu
      x={copyMenu.x}
      y={copyMenu.y}
      heading={id}
      label="State id"
      items={[
        {
          id: "copy",
          label: "Copy state ID",
          icon: "content_copy",
          run: () => {
            void copyStateId(id);
          },
        },
        {
          id: "open",
          label: "Open in States",
          icon: "database",
          run: () => openStateEditor(id),
        },
      ]}
      onclose={() => (copyMenu = null)}
    />
  {/if}
</div>

<style>
  /* The tile's title is the panel's heading now (no separate name line). */
  .tile-title {
    font-size: var(--body-lg);
    font-weight: 600;
  }

  .details {
    /* the sheet's own background, so the open tab joins it */
    --option-tab-bg: var(--surface-container-lowest);
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
  }

  .details h3 {
    margin: 0;
    font-size: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .field .glyph {
    display: inline-flex;
    color: var(--text-muted);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .row.wrap {
    flex-wrap: wrap;
  }

  /* Icon and value each get their own group: the value's sits right and is
     fenced off, so a home button clearly belongs to its own switch. */
  .slot-settings {
    flex-wrap: wrap;
  }

  /* The badge's own settings get a caption and a hairline, so the reading's
     sparkline and the slot's Icon/Value switches never read as badge rows. */
  .slot-group {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--border-color);
  }

  .group-label {
    color: var(--text-muted);
  }

  .setting-group {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  /* The name sits between the icon and the value, fenced on both sides; its
     auto margins centre it in the free space, which also keeps the value at
     the row's right end. */
  .name-group {
    margin-inline: auto;
    padding-inline: 0.6rem;
    border-left: 1px solid var(--border-color);
    border-right: 1px solid var(--border-color);
  }

  .row input[type="text"] {
    flex: 1 1 auto;
    min-width: 0;
  }

  .row textarea.html-input {
    flex: 1 1 100%;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
    font-family: var(--font-code);
    font-size: 0.75rem;
    line-height: 1.35;
    resize: vertical;
  }

  .html-block {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    flex: 1 1 auto;
    min-width: 0;
    width: 100%;
  }

  .row.between {
    justify-content: space-between;
  }

  /* The detail page's PIN field is only as wide as its six digits. */
  .row input.pin-input {
    flex: 0 0 auto;
    width: 8ch;
    text-align: center;
  }

  .small {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .live {
    font-size: 0.75rem;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .slot-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  /* The slot list is the dense variant of the shared .item shell (UI-DESIGN
     §5.1): same box, line and editor, tighter padding and gap. */
  .slot-item {
    gap: 3px;
    padding: 2px 5px;
  }

  /* De-emphasis by colour, never opacity (house rule). */
  .slot-item.not-now .name {
    color: var(--text-muted);
  }

  .slot-line {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  /* Shrink to the free space instead of forcing the actions onto a second line;
     the slot name ellipsizes (its tail stays visible, see .slot-name). */
  .slot-head {
    flex: 1 1 0;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .slot-summary {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25rem;
    min-width: 0;
  }

  .slot-kind-icon {
    display: inline-flex;
    flex: 0 0 auto;
  }

  /* The tail of a state id carries the difference; a left ellipsis keeps it
     visible (the full name is the row's title). */
  .slot-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
  }

  .hint-badge {
    flex: 0 0 auto;
    font-size: 0.7rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-pill);
    padding: 0 6px;
  }

  .row-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex: 0 0 auto;
  }

  .row-actions.end {
    margin-left: auto;
  }

  /* A destination or visibility away from its default (A34) reads at a glance. */

  /* Normal surface inside the darker frame, so the fold-out's scope is visible:
     everything on the dark band belongs to this item, the card is its editor. */
  .slot-editor {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .slot-editor .small input,
  .slot-editor .small select {
    min-width: 0;
  }

  .url-help {
    margin: 0;
    font-size: var(--body-sm);
  }

  .source-pick {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-start;
  }

  /* The link's test button, new-window tick and source picker sit on their
     own line under the URL. */
  .link-actions {
    flex: 1 1 100%;
  }

  .link-test {
    flex: 0 0 auto;
  }

  .source-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .grow {
    flex: 1 1 auto;
    min-width: 0;
  }

  .grow input:not([type="color"]) {
    width: 100%;
  }

  .num-input {
    width: 4.5rem;
  }

  .unit-input {
    width: 3.5rem;
  }

  .rule-icon {
    flex: 0 0 auto;
    min-inline-size: 2.2rem;
  }

  .rule-help {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius);
    background: var(--surface-container-low);
    font-size: var(--body-sm);
  }

  .rule-help p {
    margin: 0;
  }

  .slot-rules {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .rule-when {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-code);
    font-size: var(--body-sm);
    font-weight: 400;
  }

  .rule-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .rule-line .when {
    flex: 1 1 auto;
    min-width: 0;
  }

  .dot {
    flex: 0 0 auto;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border-color);
  }

  .dot.true {
    background: var(--success-color);
  }

  .dot.error {
    background: var(--danger-color);
  }

  /* The active look (A71): glyph, colours and background per state. */
  .look {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.1rem 0 0 0.5rem;
    border-left: 2px solid var(--border-color);
  }

  .look-block {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .look-block + .look-block {
    padding-top: 0.45rem;
    border-top: 1px solid var(--border-color);
  }

  .look-bg {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .look-bg-body {
    display: flex;
    flex: 1;
    min-width: 0;
  }

  .look-state {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.15rem;
  }

  .look-name {
    min-width: 4.2rem;
  }

  .glyph-default {
    display: inline-flex;
    opacity: 0.5;
  }

  .note {
    font-size: 0.75rem;
    margin: 0;
  }

  .warn {
    color: var(--warning-color);
    font-size: var(--body-sm);
  }

  /* The section preview is a real tile grid at the current breakpoint's module
     size, so a tile shows at the width and height the display will give it. */
  .preview {
    margin-top: 0.25rem;
    padding: 0.5rem;
    border: 1px dashed var(--border-color);
    border-radius: var(--border-radius-md, 12px);
    /* A tile wider than the pane (a big hint, previewed on a narrow column)
       keeps its real width and scrolls here instead of bleeding out (A2). */
    overflow-x: auto;
  }
</style>
