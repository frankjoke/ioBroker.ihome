import type { Rule, Slot } from "#lib/types/display.ts";
import { isHexColor } from "#lib/config/appearance.ts";
import {
  buildScope,
  newLocalTaken,
  sanitizeLabel,
  evaluateVirtual,
  type LocalControl,
  type PoolEntry,
  type Scope,
  type ScopeExtras,
} from "#lib/config/virtual-ops.ts";
import { formatAge, splitReading } from "#lib/config/format.ts";
import { normalizeStates, unitFor } from "#lib/config/state-meta.ts";
import { pickControl } from "#lib/config/template-ops.ts";
import type { ControlMeta } from "#lib/types/device.ts";

export type BadgeTone = "info" | "ok" | "warn" | "danger";

const TONES: BadgeTone[] = ["info", "ok", "warn", "danger"];

/**
 * The standard badge colours, as theme tokens so they follow the light/dark
 * palette instead of freezing a hex. `options.color` takes one of these names
 * or a hex (the pane's custom picker); anything else is ignored.
 */
export const BADGE_COLORS: Record<string, string> = {
  primary: "var(--primary-color)",
  secondary: "var(--secondary-color)",
  text: "var(--text-color)",
  muted: "var(--text-muted)",
  success: "var(--success-color)",
  warning: "var(--warning-color)",
  danger: "var(--danger-color)",
  surface: "var(--surface-color)",
};

/** A palette name or token → its theme token; anything else is not a palette
 *  colour. Stored values may use either form (older badges store names). */
export function resolveColorToken(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  if (value in BADGE_COLORS) return BADGE_COLORS[value];
  return Object.values(BADGE_COLORS).includes(value) ? value : undefined;
}

function badgeColor(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return resolveColorToken(value) ?? (isHexColor(value) ? value : undefined);
}

/** Where a badge sits: one of nine anchors on the tile's edge. */
export type BadgeX = "left" | "center" | "right";
export type BadgeY = "top" | "middle" | "bottom";

export interface BadgeAnchor {
  x: BadgeX;
  y: BadgeY;
}

export function anchorKey(anchor: BadgeAnchor): string {
  return `${anchor.y}-${anchor.x}`;
}

/** Every anchor, for rendering. */
export const BADGE_ANCHORS: BadgeAnchor[] = [
  { x: "left", y: "top" },
  { x: "center", y: "top" },
  { x: "right", y: "top" },
  { x: "left", y: "middle" },
  { x: "center", y: "middle" },
  { x: "right", y: "middle" },
  { x: "left", y: "bottom" },
  { x: "center", y: "bottom" },
  { x: "right", y: "bottom" },
];

/**
 * The corners unpositioned badges fill, in order: top-right first, then the
 * right column down, then the left. A corner claimed by an explicit position is
 * skipped, so empty badges fill the empty slots instead of piling up.
 */
const AUTO_CORNERS: BadgeAnchor[] = [
  { x: "right", y: "top" },
  { x: "right", y: "bottom" },
  { x: "left", y: "top" },
  { x: "left", y: "bottom" },
];

const XS: BadgeX[] = ["left", "center", "right"];
const YS: BadgeY[] = ["top", "middle", "bottom"];

function badgeX(value: unknown): BadgeX | undefined {
  return XS.includes(value as BadgeX) ? (value as BadgeX) : undefined;
}

function badgeY(value: unknown): BadgeY | undefined {
  return YS.includes(value as BadgeY) ? (value as BadgeY) : undefined;
}

/**
 * Where each badge slot's badges sit. A slot with both `options.x` and
 * `options.y` keeps that anchor; every other slot takes the next free corner
 * (wrapping once all are used). A half-set or junk value keeps the axis it
 * names and takes the other from the fill.
 */
export function badgePositions(slots: Slot[]): BadgeAnchor[] {
  const parts = slots.map((slot) => ({
    x: badgeX(slot.options?.x),
    y: badgeY(slot.options?.y),
  }));
  const claimed = new Set(
    parts.filter((p) => p.x && p.y).map((p) => `${p.y}-${p.x}`),
  );
  const free = AUTO_CORNERS.filter((c) => !claimed.has(anchorKey(c)));
  const order = free.length ? free : AUTO_CORNERS;
  let next = 0;
  return slots.map((_, i) => {
    const p = parts[i];
    if (p.x && p.y) return { x: p.x, y: p.y };
    const fill = order[next++ % order.length];
    return { x: p.x ?? fill.x, y: p.y ?? fill.y };
  });
}

/** An `ago` badge turns warn once a state is older than this. */
export const AGO_WARN_MS = 86_400_000;

/** Whatever the matching rules set. Absent keys mean "not specified". */
export interface ResolvedStyle {
  icon?: string;
  color?: string;
  glow?: boolean;
  background?: string;
  hidden?: boolean;
  disabled?: boolean;
  tone?: string;
}

/**
 * Where an `ago` badge reads its time from. The Tile builds it over the live
 * state map; a badge that names no control gets the device-wide newest `ts`.
 */
export interface TimeSource {
  at(source: string | undefined, from: "ts" | "lc"): number | undefined;
}

export interface ResolvedBadge {
  source: string;
  icon?: string;
  tone: BadgeTone;
  label: string;
  title?: string;
  /** An explicit colour (rule colour, or the slot's named/hex colour) — wins
   *  over the tone class. */
  color?: string;
  /** An explicit chip background (rule background or the slot's own). */
  background?: string;
  /** The slot asks for a heavier chip label. */
  bold?: boolean;
  /** The raw reading, for an HTML icon's `{{$value}}`. */
  value?: unknown;
  /** The chip shows its icon only; the reading stays in the title and the
   *  detail page. */
  labelHidden?: boolean;
}

/** The device shape a badge needs — `EnrichedDevice` satisfies it structurally. */
export interface BadgeDevice {
  available?: boolean;
  controls?: {
    id?: string;
    feature?: string;
    stateId?: string;
    available?: boolean;
    hidden?: boolean;
    liveValue?: unknown;
    unit?: string;
    label?: string;
    role?: string;
    rules?: Rule[];
  }[];
}

/**
 * Rule expressions see the device's controls under **feature** names
 * (`power`, `brightness`, …) — a preset must not depend on what a device's label
 * happens to say. A slot's own label is the readable name, and the source
 * label/feature stay aliases, so a formula already written against one keeps
 * working. The pool helpers (`get`, `values`, …) come along as in the
 * virtual-formula editor. One language, one skill.
 */
export function ruleScope(
  controls: LocalControl[],
  pool: PoolEntry[],
  extras: ScopeExtras = {},
): Scope {
  const base = buildScope(controls, pool, extras);
  const taken = newLocalTaken();
  const locals: Record<string, unknown> = {};
  // Features (virtual readings included) are reserved first, so a preset rule
  // naming a feature can never be shadowed by another control's label.
  for (const c of controls ?? []) {
    locals[sanitizeLabel(c.feature, taken)] = c.liveValue;
    // Convenience alias: `dewPoint` as well as `dewpoint`, when it is a legal
    // identifier and nothing else claimed it.
    const raw = String(c.feature ?? "");
    if (
      /^[A-Za-z_$][\w$]*$/.test(raw) &&
      raw !== sanitizeLabel(raw, new Set())
    ) {
      if (!(raw in locals)) locals[raw] = c.liveValue;
    }
  }
  // Variables next: a global name beats a control *label*, never a feature.
  for (const v of extras.locals ?? []) {
    if (taken.has(v.key)) continue;
    locals[v.key] = v.value;
    taken.add(v.key);
  }
  // The tile's local slot label is the readable name; it comes after features
  // and variables, so it cannot shadow either.
  for (const c of controls ?? []) {
    if (!c.localLabel) continue;
    locals[sanitizeLabel(c.localLabel, taken)] = c.liveValue;
  }
  // Source labels come last and take a suffix on collision, so a formula
  // written against one keeps working without stealing another name.
  for (const c of controls ?? []) {
    locals[sanitizeLabel(c.label, taken)] = c.liveValue;
  }
  return { locals, helpers: { ...base.helpers, truthy, isOnline } };
}

/** On/off values as ioBroker stores them: true, 1, "1", "true". */
export function truthy(v: unknown): boolean {
  return v === true || v === 1 || v === "1" || v === "true";
}

/** An online flag as integrations publish it: a boolean or "online"/"connected". */
export function isOnline(value: unknown): boolean {
  if (truthy(value)) return true;
  return (
    typeof value === "string" &&
    /^(online|connected|up|ok)$/i.test(value.trim())
  );
}

/**
 * Does a rule apply? Exact `true` only — an expression that evaluates to
 * `undefined`, or one that throws, does not match. A tile must never fail to
 * render because a `when` had a typo.
 */
export function evalRule(rule: Rule, scope: Scope): boolean {
  if (!rule?.when) return false;
  const { value, error } = evaluateVirtual(rule.when, scope);
  return !error && value === true;
}

/**
 * Fold the matching rules in order; the last match wins per key. A rule marked
 * `only` is a visibility gate instead of a style: while at least one gate is
 * present and none matches, the slot hides — applied after the fold, so a later
 * `hidden: false` cannot reopen it. A gate with a broken expression fails
 * closed; the pane's live result dot is what catches the typo.
 */
export function resolveStyle(rules: Rule[], scope: Scope): ResolvedStyle {
  const style: ResolvedStyle = {};
  let gates = 0;
  let open = 0;
  for (const rule of rules ?? []) {
    const hit = evalRule(rule, scope);
    if (rule.only) {
      gates++;
      if (hit) open++;
    }
    if (!hit) continue;
    if (rule.icon !== undefined) style.icon = rule.icon;
    if (rule.color !== undefined) style.color = rule.color;
    if (rule.glow !== undefined) style.glow = rule.glow;
    if (rule.background !== undefined) style.background = rule.background;
    if (rule.hidden !== undefined) style.hidden = rule.hidden;
    if (rule.disabled !== undefined) style.disabled = rule.disabled;
    if (rule.tone !== undefined) style.tone = rule.tone;
  }
  if (gates > 0 && open === 0) style.hidden = true;
  return style;
}

/** How long ago the device last reported, as a badge. */
export function agoBadge(
  ts: number | undefined,
  now: number,
): ResolvedBadge | undefined {
  if (typeof ts !== "number" || !ts) return undefined;
  return {
    source: "ago",
    icon: "schedule",
    tone: now - ts > AGO_WARN_MS ? "warn" : "info",
    label: formatAge(ts, now),
    title: new Date(ts).toLocaleString(),
  };
}

/** A device with no reachable state object — the "is it dead" signal. */
export function offlineBadge(device: BadgeDevice): ResolvedBadge | undefined {
  const controls = device?.controls ?? [];
  if (!controls.length) return undefined;
  if (controls.every((c) => c.available !== false)) return undefined;
  return {
    source: "offline",
    icon: "cloud_off",
    tone: "danger",
    label: "offline",
  };
}

function toneOf(style: ResolvedStyle): BadgeTone {
  const tone = style.tone as BadgeTone;
  return TONES.includes(tone) ? tone : "info";
}

/** Resolve a badge slot against a device control; no source → no badge. */
export interface BadgeControl {
  id?: string;
  feature?: string;
  available?: boolean;
  hidden?: boolean;
  liveValue?: unknown;
  unit?: string;
  role?: string;
  states?: Record<string, string> | string[];
  meta?: ControlMeta;
  rules?: Rule[];
}

/**
 * The control a badge reads: an explicit `source` (feature → id), or a readout
 * hint (`options.pick: "power"`) so a preset can badge a reading the device names
 * in its own way (`Brunnen.Leistung`).
 */
function badgeControl(
  device: BadgeDevice,
  source: string | undefined,
  pick: string | undefined,
): BadgeControl | undefined {
  const controls = ((device.controls ?? []) as BadgeControl[]).filter(
    (c) => !c.hidden,
  );
  if (pick) {
    const chosen = pickControl(controls, pick, new Set());
    if (chosen) return chosen;
  }
  return (
    controls.find((c) => c.feature === source) ??
    controls.find((c) => c.id === source)
  );
}

/** The control a slot's object source names, with the badge clock's key. `raw`
 *  resolves a raw state to a pseudo-control. */
function objectSource(
  slot: Slot,
  device: BadgeDevice,
  raw?: (source: string) => BadgeControl | undefined,
): { control?: BadgeControl; key?: string } | undefined {
  const source = slot.source;
  if (!source || typeof source !== "object") return undefined;
  if (source.kind === "control") {
    const control = (device.controls ?? []).find(
      (c) => c.id === source.control,
    ) as BadgeControl | undefined;
    return { control: control ?? raw?.(source.control), key: source.control };
  }
  if (source.kind === "state") {
    return { control: raw?.(source.stateId), key: source.stateId };
  }
  return undefined;
}

/** The control a badge slot reads, whichever way it names it. */
function badgeSourceControl(
  slot: Slot,
  device: BadgeDevice,
  raw?: (source: string) => BadgeControl | undefined,
): BadgeControl | undefined {
  const pick =
    typeof slot.options?.pick === "string" ? slot.options.pick : undefined;
  const source = typeof slot.source === "string" ? slot.source : undefined;
  return (
    objectSource(slot, device, raw)?.control ??
    badgeControl(device, source, pick) ??
    (source ? raw?.(source) : undefined)
  );
}

function controlBadge(
  slot: Slot,
  device: BadgeDevice,
  scope: Scope,
  raw?: (source: string) => BadgeControl | undefined,
  detail = false,
  control = badgeSourceControl(slot, device, raw),
): ResolvedBadge | undefined {
  const object = objectSource(slot, device, raw);
  if (!control) return undefined;
  // Slot rules first, the control's own defaults last (spec §4.1.1).
  const style = resolveStyle(
    [...(slot.rules ?? []), ...(control.rules ?? [])],
    scope,
  );
  // A hidden slot or control produces no badge — the same fold the tile body
  // uses for its slots (a rule may hide a badge by value, not just by state).
  // The detail page is the inventory: its chips ignore this.
  if (!detail && style.hidden === true) return undefined;
  // Colour precedence: a matched rule's colour, then a matched rule's tone,
  // then the slot's static colour, then the tone default (`info`).
  const explicitTone = TONES.includes(style.tone as BadgeTone);
  const parts = splitReading(
    control.liveValue,
    unitFor(slot.unit, control.meta?.unit, control.unit),
    typeof slot.options?.decimals === "number"
      ? slot.options.decimals
      : undefined,
    normalizeStates(control.meta?.states ?? control.states),
    control.meta?.role ?? control.role,
  );
  // A promoted value keeps its symbol, image or HTML as the chip's face.
  const glyph = slot.icon?.glyph;
  const ownGlyph = glyph || undefined;
  return {
    source: object?.key ?? String(slot.source),
    icon: style.icon ?? ownGlyph ?? "info",
    tone: toneOf(style),
    value: control.liveValue,
    label: parts.unit ? `${parts.value} ${parts.unit}` : parts.value,
    color:
      style.color ??
      (explicitTone ? undefined : badgeColor(slot.options?.color)),
    background: style.background ?? badgeColor(slot.options?.background),
  };
}

/**
 * Badges for a tile, in slot order. `ago` and `offline` are derived from the
 * device itself, so a template gets them without declaring a control for them.
 * `pool` is the subscribed state pool (as tile rules use), so a badge rule can
 * read a raw state id with `get("<id>")` when the device watches it. `controls`
 * is the tile's rule scope (`tileSourceControls`): a badge rule must see the
 * same names the tile's slots resolve to, overrides included.
 */
export function resolveBadges(
  slots: Slot[],
  device: BadgeDevice,
  time: TimeSource | number | undefined,
  now: number,
  pool: PoolEntry[] = [],
  raw?: (source: string) => BadgeControl | undefined,
  detail = false,
  controls?: LocalControl[],
): ResolvedBadge[] {
  // Accept a bare number too (the device-wide newest `ts`).
  const stamp = typeof time === "number" ? time : undefined;
  const clock: TimeSource =
    typeof time === "object" && time !== null ? time : { at: () => stamp };
  const scope = ruleScope(
    controls ?? ((device.controls ?? []) as LocalControl[]),
    pool,
  );
  /** A derived badge may name one control/device key (`options.of`): its
   *  availability is that source's, not the whole tile's synthetic bag. */
  const offlineFor = (of: string | undefined): ResolvedBadge | undefined => {
    if (!of) return offlineBadge(device);
    const controls = device.controls ?? [];
    // A migrated badge names the headline state (`stateId`); a control key or
    // feature still resolves, so hand-written badges keep working.
    const control =
      controls.find((c) => c.id === of) ??
      controls.find((c) => c.feature === of) ??
      controls.find((c) => c.stateId === of);
    return control
      ? offlineBadge({ controls: [control] } as unknown as BadgeDevice)
      : undefined;
  };
  const out: ResolvedBadge[] = [];
  for (const slot of slots ?? []) {
    // The rule editor's live dot reads `self` as this slot's reading; the
    // badge must fold with the same scope or a rule can look green while the
    // badge does the opposite.
    const control = badgeSourceControl(slot, device, raw);
    const slotScope = {
      ...scope,
      locals: { ...scope.locals, self: control?.liveValue },
    };
    // A badge hidden by its own rules produces nothing — including the derived
    // ago/offline badges, which resolve no control and so never reach
    // `controlBadge`'s own guard. The detail chips always show.
    const style = resolveStyle(slot.rules ?? [], slotScope);
    if (!detail && style.hidden === true) continue;
    const tone = TONES.includes(style.tone as BadgeTone)
      ? (style.tone as BadgeTone)
      : undefined;
    const color = style.color ?? badgeColor(slot.options?.color);
    /** A derived badge is born with its own tone/icon; a matching slot rule
     *  dresses it. Control badges resolve their own merged style instead. */
    const dress = (
      badge: ResolvedBadge | undefined,
    ): ResolvedBadge | undefined => {
      if (!badge) return badge;
      if (tone) badge.tone = tone;
      if (color) badge.color = color;
      if (style.icon !== undefined) badge.icon = style.icon;
      if (style.background !== undefined) badge.background = style.background;
      return badge;
    };
    const of =
      typeof slot.options?.of === "string" ? slot.options.of : undefined;
    const offline = offlineFor(of);
    const derive = slot.options?.derive;
    const object = objectSource(slot, device, raw);
    let badge: ResolvedBadge | undefined;
    // An offline device says *that*, not a misleading "how long ago it was".
    if (slot.source === "ago") {
      // `options.of` names the control to watch — the whole point of an `ago`
      // badge on a motion sensor is the last *motion*, not the last battery
      // report. `options.from` picks `ts` (still reporting) or `lc` (last value
      // change); the default is the device-wide newest `ts`.
      const from = slot.options?.from === "lc" ? "lc" : "ts";
      badge = dress(offline ? undefined : agoBadge(clock.at(of, from), now));
    } else if (slot.source === "offline") {
      badge = dress(offline);
    } else if (derive === "ago") {
      // The slot names its own source: time since that control/state reported.
      const from = slot.options?.from === "lc" ? "lc" : "ts";
      badge = dress(agoBadge(clock.at(object?.key, from), now));
    } else if (derive === "offline") {
      // The source is an online flag: the badge appears while it is not
      // online. MQTT-style strings ("online"/"offline") count too.
      badge = dress(
        object?.control && !isOnline(object.control.liveValue)
          ? {
              source: "offline",
              icon: "cloud_off",
              tone: "danger",
              label: "offline",
              ...(color ? { color } : {}),
            }
          : undefined,
      );
    } else if (slot.source || typeof slot.options?.pick === "string") {
      // A badge reads a control either by name or by readout hint — or, failing
      // both, a raw state id through the caller's resolver (A21).
      badge = controlBadge(slot, device, slotScope, raw, detail, control);
    }
    if (badge) {
      // The chip can show just its icon on the tile; the detail page always
      // shows the label and value too.
      if (slot.options?.badgeLabel === false && !detail) {
        badge.labelHidden = true;
      }
      if (slot.options?.hideIcon === true) badge.icon = undefined;
      if (slot.options?.bold === true) badge.bold = true;
      out.push(badge);
    }
  }
  return out;
}

/**
 * Every raw state id an expression reads through the pool helper — `get("id")`.
 * For *registration only*: the ids a rule, a virtual or a formula reads have to
 * be subscribed before they are read (the expression itself is still evaluated
 * by `evaluateVirtual`). An id the pattern misses degrades to "that rule never
 * matches" (spec §14), never to a crash.
 */
export function stateIdsInExpression(expr: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  // A fresh regex per call: the shared one's `lastIndex` would leak between
  // calls, and a shared `g` regex is a classic source of missed matches.
  const re = /\bget\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(expr ?? "")))) {
    const id = match[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
