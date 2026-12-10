import type { DeviceType } from "#lib/types/device.ts";
import type { FeatureDef } from "#lib/config/features.ts";
import type { SourceOverride } from "#lib/types/overrides.ts";

/** Tile size hint, 1–40 fine modules wide and 1–20 high. Clamped per breakpoint — never a coordinate. */
export type SizeW =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28
  | 29
  | 30
  | 31
  | 32
  | 33
  | 34
  | 35
  | 36
  | 37
  | 38
  | 39
  | 40;
export type SizeH =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20;
export type Size = {
  w: SizeW;
  h: SizeH;
};

/**
 * Group contents. Every field is optional and they are ANDed; an empty member
 * matches nothing (a fresh group must be configured before it shows devices).
 */
export interface Member {
  ids?: string[]; // explicit device ids
  room?: string; // enum.rooms.* id
  function?: string; // enum.functions.* id
  favorite?: string; // enum.favorites.* id
  type?: DeviceType;
  tags?: string[];
}

export interface Background {
  kind: "gradient" | "image" | "solid";
  value: string;
}

/** How a section looks: its own background and whether it draws a border. */
export interface SectionAppearance {
  border?: boolean;
  background?: Background;
}

/**
 * A tile's own config. Absent → resolved from the device → its template →
 * the preset; on the first edit it is materialised (complete, not a patch).
 */
/** Tile chart layout: a band after the tile name, or the whole tile face. */
export interface TileChartConfig {
  /** Where the chart sits: a band after the header, the whole content area, or
   *  only behind the icon and name. */
  mode?: "band" | "full" | "header";
  /** Legacy: fill the content area (reads as `mode: "full"`). */
  full?: boolean;
  /** Legacy name for `full`; read when `full` is absent. */
  separate?: boolean;
  /** Band height in px; absent → 56. Ignored unless `mode` is `band`. */
  height?: number;
  /** Precision of the min/max labels; absent → the slot's decimals, else 1. */
  decimals?: number;
  /** Fill each line with a 30% → 0% gradient. */
  area?: boolean;
}

export interface TileConfig {
  template?: string;
  size?: Size;
  /** The tile's CSS background (solid/gradient/image), behind its content. */
  background?: Background;
  /** Draw the tile's edge (A30); absent means yes. */
  border?: boolean;
  /** Keep the tile's content padding; absent means yes. */
  padding?: boolean;
  /** Sparkline layout for this tile. */
  chart?: TileChartConfig;
  /** What "active" means for this tile (A30): evaluated live per render. */
  active?: ActiveCondition;
  /** How the tile looks in each active state (A71): read only while `active`
   *  is set, and each field wins over what the rules resolved. */
  look?: TileLook;
  /** The tile's own icon (A72): the face default and the glyph before the tile
   *  name on its detail page. Independent of every slot's icon; a state look
   *  glyph still overrides it. */
  icon?: string;
  /** `icon` was copied from a template/preset, not picked by the user: a pool
   *  default may dress the face instead, and the icon stays as its fallback. */
  iconAuto?: boolean;
  /** The tile's own PIN (digits, 4-6): every open of its detail page asks for
   *  it. Absent, empty or malformed → the page opens freely, and a tile with no
   *  detail page ignores it entirely (`tileNeedsPin`). Not part of a template. */
  pin?: string;
  /** Overrides a rule names although no slot binds them (spec §3.3): their
   *  names join the tile's rule scope. Written by the device migration. */
  watchOverrides?: string[];
  /** Hidden from every list and from the display outside the local network.
   *  A visibility layer, not an authorisation boundary. */
  secured?: boolean;
  slots?: Slot[];
}

/** One state's overrides (A71): absent fields keep the rules' values. */
export interface StateLook {
  /** A CSS colour; set → the state glows, in this colour. */
  glow?: string;
  /** The headline icon's colour. */
  color?: string;
  /** The headline icon's glyph. */
  glyph?: string;
  /** Dim the whole tile in this state — an explicit opt-in (absent = no dim). */
  disabled?: boolean;
  /** The tile's painted background in this state, over its own and the rules'. */
  background?: Background;
}

export interface TileLook {
  active?: StateLook;
  inactive?: StateLook;
}

/** The basic logic an active condition offers. */
export type ActiveOp =
  "truthy" | "falsy" | "gt" | "gte" | "lt" | "lte" | "eq" | "ne";

export interface ActiveCondition {
  /** A device control (feature → id → stateId → label), a placeholder hint, or a raw state id. */
  source: string | SlotSource;
  op: ActiveOp;
  /** The right-hand side; unused by `truthy`. Stored as text, compared loosely. */
  value?: string;
}

/** One tile on one section: which device, what it is called there, how it looks. */
export interface Placement {
  id: string;
  /** Legacy v1 only: the device a placement was built from. Never read by the
   *  v2 renderer; the migration removes it. */
  device?: string;
  /** This placement's own name. Absent → the device's name; `""` is the
   *  legacy "no name" form (A41), still read as hidden. */
  title?: string;
  /** Hide the name on the tile face only; `title` and the sheet/modal names
   *  stay. Absent → shown. */
  hideTitle?: boolean;
  /** Start a new line before this tile even if it would still fit. */
  newLine?: boolean;
  tile?: TileConfig;
}

export interface Group {
  id: string;
  title?: string; // absent → header-less section
  icon?: string;
  /** Filter hint only (A8): a section's members are its `tiles`, not this. */
  member?: Member;
  appearance?: SectionAppearance;
  /** Start a new line before this section even if it would still fit. */
  newLine?: boolean;
  showEmpty?: boolean;
  /** The section's contents, in display order — the truth (A8/A9). */
  tiles?: Placement[];
}

export interface Page {
  id: string;
  title: string;
  icon?: string;
  background?: Background;
  groups: Group[];
}

export interface PageRegistry {
  version: number;
  updatedAt: number;
  seeded?: boolean;
  /** Present once the fine module (unit 2) has been applied to every size. */
  sizeUnit?: 2;
  pages: Page[];
}

/** The closed vocabulary the renderer knows how to draw (spec §6). */
export type SlotKind =
  | "value"
  | "switch"
  | "level"
  | "color"
  | "enum"
  | "button"
  | "badge"
  | "history-list"
  | "frame"
  | "link"
  | "html";

/** A conditional style, evaluated top-to-bottom; the last match wins. */
export interface Rule {
  when: string; // expression, same language as VirtualSpec.expr
  icon?: string; // material-symbols name
  color?: string;
  glow?: boolean;
  background?: string;
  hidden?: boolean;
  /** Show the slot *only* while this rule matches — a visibility gate, not a
   *  style. With gates present and none matching, the slot (or badge) hides. */
  only?: boolean;
  /** Render as switched-off: dimmed. The control stays usable. */
  disabled?: boolean;
  tone?: string; // badge tone: info | ok | warn | danger
}

/** One slot's icon (A51): presence gates rendering, `false` keeps it defined but
 *  invisible, and the slot's own rules dress it (a rule's `icon` swaps the glyph). */
export interface SlotIcon {
  /** One raw string (A23): a material-symbols name, image URL, data: URL or
   *  broker-relative path. */
  glyph?: string;
  /** Absent = enabled while the descriptor exists. */
  enabled?: boolean;
  /** The icon's own homes; absent = both. Narrowed by the slot's own `where`. */
  where?: "tile" | "both" | "modal";
}

/** A slot's chart (A59): presence gates drawing, `false` keeps it defined but
 *  off, and its own home is independent of the slot's (A60). */
export interface SlotSpark {
  /** Absent = enabled while the descriptor exists. */
  enabled?: boolean;
  /** The chart's own homes; absent = both, independent of the slot's `where`. */
  where?: "tile" | "both" | "modal";
  /** One raw colour; the palette at the slot's index when absent. */
  color?: string;
}

/** What a slot reads (v2): a device control, a raw state, or a device (badges).
 *  A v1 document still carries a string source; the migration converts it. */
export type SlotSource =
  | { kind: "control"; device: string; control: string }
  | { kind: "state"; stateId: string; override?: string }
  | { kind: "device"; device: string };

/** The override fields a template slot used, minus identity: applying the
 *  template recreates them as an override on the picked state (spec §3.4). */
export type TemplateRepair = Omit<SourceOverride, "id" | "stateId">;

/** How a slot appears in the detail page: a full line, half a line (pairs with
 *  the next half), or no row at all. */
export type SlotDetail = "full" | "half" | "hidden";

/** How a slot appears on the tile: its own body widget, a corner badge, or not
 *  at all. The boolean form of `Slot.tile` is the earlier on/off field. */
export type SlotTile = "normal" | "badge" | "hidden";

export interface Slot {
  kind: SlotKind;
  source?: string | SlotSource; // v1 string during the migration; v2 union
  /** Another device's control: a tile may show more than its own device (A11). */
  from?: string;
  label?: string;
  unit?: string; // overrides the control's unit when set
  options?: Record<string, unknown>; // per-kind knobs (min/max/step/decimals/…)
  rules?: Rule[];
  /** Render only while the tile is active / inactive (A30); absent = both. */
  showWhen?: "active" | "inactive";
  /** Where the row's name shows: the tile, the detail row, or both. Absent =
   *  the detail row only — the tile shows just its own title by default. */
  labelWhere?: "tile" | "both" | "modal";
  /** Where the slot lives (A34): tile by default, the detail page, or both.
   *  Legacy: read as a fallback by `onTile` / `detailSpan`, never written. */
  where?: "tile" | "both" | "modal";
  /** Show this slot on the tile: its own body widget (default), a corner
   *  badge, or not at all. A badge-kind slot cannot be a body widget. */
  tile?: SlotTile | boolean;
  /** The detail row's width (default hidden). `full` takes the whole line,
   *  `half` pairs with the next half, `hidden` leaves it out. */
  detail?: SlotDetail;
  /** The slot's own icon (A51); absent = no icon. */
  icon?: SlotIcon;
  /** The slot's chart (A59); absent = no chart. */
  spark?: SlotSpark;
  /** Template-only: the repair this slot's state used, so an apply can
   *  recreate it on the picked state. Never written to a tile. */
  repair?: TemplateRepair;
  /** Template-only: the state this role was captured from. Applying the
   *  template pre-binds the row when that state still exists. */
  origin?: string;
  /** Show the value but ignore writes on the tile and its detail page, even
   *  when the state is writable. */
  readonly?: boolean;
}

export interface Template {
  id: string;
  name: string;
  /** Short one-line description for the template list. */
  description?: string;
  /** Long-form Markdown help shown in the browser and apply dialog. */
  help?: string;
  /** One sentence shown above the main-state picker when a tile is created
   *  from this template, e.g. which state the tile needs. */
  stateHint?: string;
  builtin?: boolean;
  basedOn?: string; // preset id this was copied from
  /** Hidden outside the local network; absent = not secured. */
  secured?: boolean;
  type: DeviceType;
  /** Role-based tile templates: one role per bound source, in slot order
   *  (spec §3.4). Absent on legacy feature templates. */
  roles?: string[];
  /** An HTML-only template: it binds no state and needs no anchor. */
  bindings?: "none";
  size?: Size;
  /** The template's CSS background, applied with the tile's (A19). */
  background?: Background;
  /** A tile from this template draws its edge (absent = yes). */
  border?: boolean;
  /** A tile from this template keeps its content padding (absent = yes). */
  padding?: boolean;
  /** Defaults for a placement created from a device with this template. */
  active?: ActiveCondition;
  look?: TileLook;
  features: FeatureDef[]; // what a device of this type must supply
  slots: Slot[];
}

export interface TemplateRegistry {
  version: number;
  updatedAt: number;
  /** Present once the fine module (unit 2) has been applied to every size. */
  sizeUnit?: 2;
  templates: Template[];
}
