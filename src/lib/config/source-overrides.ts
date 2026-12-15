import { num, parseDoc } from "#lib/config/doc-parse.ts";
import { customEntryOf } from "#adapter/override-common.ts";
import { localizeName } from "#lib/config/format.ts";
import { applyRead } from "#lib/utils/transform.ts";
import {
  type GlobalVariable,
  convertValue,
  resolveVariable,
  stateIdFor,
} from "#lib/config/variables.ts";
import {
  buildScope,
  evaluateVirtual,
  roundValue,
  sanitizeLabel,
  type PoolEntry,
} from "#lib/config/virtual-ops.ts";
import {
  aliasBaseIds,
  deviceGroupOfState,
  groupOfState,
} from "#lib/config/template-suggest.ts";
import {
  isOnline,
  stateIdsInExpression,
  truthy,
} from "#lib/config/rule-ops.ts";
import { newId } from "#lib/utils/ids.ts";
import type { OverrideRegistry, SourceOverride } from "#lib/types/overrides.ts";
import type { TemplateReference } from "#lib/config/template-reference.ts";

import { overrideListId } from "#adapter/override-common.ts";

export { overrideListId };

export function emptyOverrideRegistry(): OverrideRegistry {
  return { version: 1, updatedAt: 0, overrides: [] };
}

/** One stored entry, or null when it cannot be a usable override. */
function normalizeOverride(value: unknown): SourceOverride | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const stateId = typeof raw.stateId === "string" ? raw.stateId.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const kind =
    raw.kind === "repair" || raw.kind === "derived" ? raw.kind : null;
  if (!id || !stateId || !name || !kind) return null;
  // Unknown optional fields are kept: a newer iHome may have written them.
  return { ...raw, id, stateId, name, kind } as SourceOverride;
}

/**
 * Arbitrary persisted data as a registry, or null when the document is
 * unreadable (the UI then stays read-only and never overwrites it).
 */
export function normalizeOverrideRegistry(
  value: unknown,
): OverrideRegistry | null {
  return parseDoc(value, (doc) => {
    if (!Array.isArray(doc.overrides)) return null;
    const overrides = doc.overrides
      .map(normalizeOverride)
      .filter((o): o is SourceOverride => o !== null);
    // A non-empty list that loses every entry is corrupt, not an empty registry.
    if (doc.overrides.length > 0 && overrides.length === 0) return null;
    return {
      version: 1,
      updatedAt: num(doc.updatedAt, 0),
      ...(doc.migratedDevices === true ? { migratedDevices: true } : {}),
      overrides,
    };
  });
}

export function overrideById(
  reg: OverrideRegistry,
  id: string,
): SourceOverride | undefined {
  return reg.overrides.find((o) => o.id === id);
}

export function overridesForState(
  reg: OverrideRegistry,
  stateId: string,
  variables: GlobalVariable[] = [],
): SourceOverride[] {
  const wanted = stateIdFor(stateId, variables);
  return reg.overrides.filter(
    (o) => stateIdFor(o.stateId, variables) === wanted,
  );
}

/** Name uniqueness applies per state, case-insensitive. A state id may be a
 *  variable name; both sides are resolved before they are compared. */
export function overrideNameTaken(
  reg: OverrideRegistry,
  stateId: string,
  name: string,
  exceptId?: string,
  variables: GlobalVariable[] = [],
): boolean {
  const key = String(name ?? "")
    .trim()
    .toLowerCase();
  if (!key) return false;
  const wanted = stateIdFor(stateId, variables);
  return reg.overrides.some(
    (o) =>
      o.id !== exceptId &&
      stateIdFor(o.stateId, variables) === wanted &&
      o.name.trim().toLowerCase() === key,
  );
}

/** Replace by id, append otherwise; `updatedAt` belongs to the store. */
export function upsertOverride(
  reg: OverrideRegistry,
  override: SourceOverride,
): OverrideRegistry {
  const exists = reg.overrides.some((o) => o.id === override.id);
  return {
    ...reg,
    overrides: exists
      ? reg.overrides.map((o) => (o.id === override.id ? override : o))
      : [...reg.overrides, override],
  };
}

export function removeOverride(
  reg: OverrideRegistry,
  id: string,
): OverrideRegistry {
  return { ...reg, overrides: reg.overrides.filter((o) => o.id !== id) };
}

/** The override a template's repair stands for on a state: same role first,
 *  then the same name. Only a repair is reusable — a derived value is not. */
export function matchingOverride(
  overrides: SourceOverride[],
  stateId: string,
  repair: { name?: string; role?: string },
  variables: GlobalVariable[] = [],
): SourceOverride | undefined {
  const wanted = stateIdFor(stateId, variables);
  const own = overrides.filter(
    (o) => o.kind === "repair" && stateIdFor(o.stateId, variables) === wanted,
  );
  const role = String(repair.role ?? "")
    .trim()
    .toLowerCase();
  if (role) {
    const hit = own.find(
      (o) =>
        String(o.role ?? "")
          .trim()
          .toLowerCase() === role,
    );
    if (hit) return hit;
  }
  const name = String(repair.name ?? "")
    .trim()
    .toLowerCase();
  if (name) {
    return own.find((o) => o.name.trim().toLowerCase() === name);
  }
  return undefined;
}

/**
 * The override a template repair applies to a state: the existing one wins,
 * otherwise the repair is created with a name unique on that state. Returns
 * the registry to commit and the id the slots bind.
 */
export function ensureRepairOverride(
  reg: OverrideRegistry,
  stateId: string,
  repair: Omit<SourceOverride, "id" | "stateId">,
  variables: GlobalVariable[] = [],
): { registry: OverrideRegistry; id: string; name: string } {
  const existing = matchingOverride(reg.overrides, stateId, repair, variables);
  if (existing) {
    return { registry: reg, id: existing.id, name: existing.name };
  }
  const names = new Set(
    overridesForState(reg, stateId, variables).map((o) =>
      o.name.trim().toLowerCase(),
    ),
  );
  let name = repair.name;
  let i = 2;
  while (names.has(name.trim().toLowerCase())) name = `${repair.name}${i++}`;
  const override: SourceOverride = {
    ...repair,
    name,
    id: newId(),
    stateId,
  };
  return { registry: upsertOverride(reg, override), id: override.id, name };
}

/** The siblings a derived expression can name with `$.`. */
export interface OverrideGroup {
  /** Sanitized name → the state it reads, and the override it resolves through. */
  names: Map<string, { stateId: string; override?: string }>;
  stateIds: string[];
}

/** A state's raw expression name: the last segment of its id. */
export function stateLeaf(stateId: string): string {
  return String(stateId).split(".").pop() || String(stateId);
}

/** The name a rule writes for one bound source: the override's name, a
 *  control's own feature, else the leaf of its state id. The broker's label is
 *  display only — `ruleScope` adds it last, as a suffixed alias. Shared with
 *  the template materialiser, so its mirrors cannot drift again. */
export function sourceRuleName(source: {
  overrideName?: string;
  controlFeature?: string;
  stateId?: string;
}): string | undefined {
  return (
    source.overrideName ||
    source.controlFeature ||
    (source.stateId ? stateLeaf(source.stateId) : undefined)
  );
}

/** A new override's identity: the id leaf as `name`, the broker's localized
 *  `common.name` only as the display `label` when it says something else. */
export function seedOverrideName(
  stateId: string,
  object: any,
  existingNames: string[] = [],
): { name: string; label?: string } {
  const leaf = stateLeaf(stateId);
  const broker = localizeName(object?.common?.name).trim();
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  return {
    name: sanitizeLabel(leaf, taken),
    label: broker && broker !== leaf ? broker : undefined,
  };
}

/** Every state object directly under a channel/folder/device id — no nested
 *  channels, so a fallback to the adapter cannot pull in the whole namespace. */
function directStates(
  groupId: string,
  objects: Map<string, any>,
): TemplateReference[] {
  const prefix = `${groupId}.`;
  const out: TemplateReference[] = [];
  for (const [id, object] of objects.entries()) {
    if (object?.type !== "state" || !id.startsWith(prefix)) continue;
    if (id.slice(prefix.length).includes(".")) continue;
    out.push({ ref: id, stateId: id, object });
  }
  return out;
}

/** If no group/device object exists in the cache, fall back to the state's
 *  parent folder instead of the whole adapter. */
function groupWithParentFallback(
  stateId: string,
  candidate: string,
): string {
  const parts = String(stateId ?? "")
    .split(".")
    .filter(Boolean);
  const adapter = parts.slice(0, 2).join(".");
  return candidate === adapter && parts.length > 2
    ? parts.slice(0, -1).join(".")
    : candidate;
}

/**
 * The anchor's siblings, in the same order the template auto-fill uses: the
 * anchor and its alias bases, the alias base group, the alias group, then the
 * device group. Overrides are added first, so an override name wins over a raw
 * sibling with that name (the raw state stays reachable via `get("<id>")`).
 * Every raw sibling is named by its id leaf; the broker's localized name is
 * only a secondary alias, added while that name is still free. Only direct
 * children of the nearest channel/folder/device are named; when none of those
 * objects is in the cache, the state's parent folder is used — never the whole
 * adapter.
 */
export function overrideGroup(
  stateId: string,
  objects: Map<string, any>,
  registry: OverrideRegistry,
  variables: GlobalVariable[] = [],
): OverrideGroup {
  const target = resolveVariable(stateId, variables);
  const anchor = target?.stateId ?? stateId;
  const bases = aliasBaseIds(objects.get(anchor));
  const aliasGroup = groupWithParentFallback(
    anchor,
    groupOfState(anchor, objects, true),
  );
  const baseGroups = bases.map((id) =>
    groupWithParentFallback(id, groupOfState(id, objects, true)),
  );
  const deviceGroup = groupWithParentFallback(
    anchor,
    deviceGroupOfState(anchor, objects),
  );
  const stateIds = [
    ...new Set([
      anchor,
      ...bases,
      ...baseGroups.flatMap((group) =>
        directStates(group, objects).map((entry) => entry.stateId),
      ),
      ...directStates(aliasGroup, objects).map((entry) => entry.stateId),
      ...directStates(deviceGroup, objects).map((entry) => entry.stateId),
    ]),
  ];

  const names: OverrideGroup["names"] = new Map();
  const taken = new Set<string>();
  const claimed = new Set<string>();
  for (const id of stateIds) {
    for (const override of overridesForState(registry, id, variables)) {
      const name = sanitizeLabel(override.name, taken);
      claimed.add(sanitizeLabel(override.name, new Set()));
      names.set(name, { stateId: id, override: override.id });
    }
  }
  // Leaves first, so a broker name can never displace another state's identity.
  for (const id of stateIds) {
    const leafName = sanitizeLabel(stateLeaf(id), new Set());
    if (!claimed.has(leafName)) {
      names.set(sanitizeLabel(stateLeaf(id), taken), { stateId: id });
    }
  }
  for (const id of stateIds) {
    const alias = localizeName(objects.get(id)?.common?.name).trim();
    const aliasName = alias ? sanitizeLabel(alias, new Set()) : "";
    if (aliasName && !claimed.has(aliasName) && !names.has(aliasName)) {
      names.set(aliasName, { stateId: id });
    }
  }
  return { names, stateIds };
}

/**
 * The `$.name` identifiers an expression reads, in order, unique. Bracket
 * access (`$["name"]`) still evaluates but is not captured as an input — the
 * editor writes dot access.
 */
function dollarNames(expr: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /\$\.([A-Za-z_$][\w$]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(expr ?? "")))) {
    if (!seen.has(match[1])) {
      seen.add(match[1]);
      out.push(match[1]);
    }
  }
  return out;
}

/**
 * A repair declares the state's real scalar type; a derived expression must
 * read the same corrected value the slot renders ("12" as the number 12).
 * Undeclared or unparseable values pass through.
 */
function declaredValue(value: unknown, type: string | undefined): unknown {
  if (type !== "number" && type !== "boolean") return value;
  const { value: out, error } = convertValue(String(value), type);
  return error ? value : out;
}

/**
 * Evaluate a derived override against its group. `$.name` reads a sibling's
 * live value through a repair override's read transform; a name the group does
 * not know is an error, never a silent `undefined`, and v1 refuses to chain
 * derived overrides (a derived sibling would need ordering/recursion, so it
 * throws instead). `get("<id>")` reads anything the caller subscribed.
 */
export function evaluateOverride(
  override: SourceOverride,
  ctx: {
    group: OverrideGroup;
    states: Map<string, any>;
    registry: OverrideRegistry;
    objects: Map<string, any>;
  },
): {
  value?: unknown;
  error?: string;
  inputs: string[];
  /** Referenced inputs with no live value yet (the usual NaN cause). */
  missing: { name?: string; stateId: string }[];
} {
  const expr = override.expr ?? "";
  const valueOf = (id: string) => ctx.states.get(id)?.val;
  const siblings: Record<string, unknown> = {};
  for (const [name, entry] of ctx.group.names) {
    const repair = entry.override
      ? overrideById(ctx.registry, entry.override)
      : undefined;
    if (repair?.kind === "derived") {
      Object.defineProperty(siblings, name, {
        enumerable: true,
        get() {
          throw new Error(`derived override "${name}" is not readable`);
        },
      });
      continue;
    }
    siblings[name] = repair
      ? declaredValue(
          applyRead(valueOf(entry.stateId), repair.transform),
          repair.type ??
            String(ctx.objects.get(entry.stateId)?.common?.type ?? ""),
        )
      : valueOf(entry.stateId);
  }

  const inputs: string[] = [];
  const seen = new Set<string>();
  const usedNames = dollarNames(expr);
  for (const name of usedNames) {
    const stateId = ctx.group.names.get(name)?.stateId;
    if (stateId && !seen.has(stateId)) {
      seen.add(stateId);
      inputs.push(stateId);
    }
  }
  for (const stateId of stateIdsInExpression(expr)) {
    if (!seen.has(stateId)) {
      seen.add(stateId);
      inputs.push(stateId);
    }
  }

  const missing: { name?: string; stateId: string }[] = [];
  for (const name of usedNames) {
    const entry = ctx.group.names.get(name);
    if (entry && valueOf(entry.stateId) === undefined) {
      missing.push({ name, stateId: entry.stateId });
    }
  }
  for (const stateId of inputs) {
    if (
      !missing.some((m) => m.stateId === stateId) &&
      valueOf(stateId) === undefined
    ) {
      missing.push({ stateId });
    }
  }

  const pool: PoolEntry[] = [
    ...new Set([...ctx.group.stateIds, ...inputs]),
  ].map((id) => ({ stateId: id, value: valueOf(id) }));
  const scope = buildScope([], pool);
  // A Proxy turns a typo into an error instead of `undefined` arithmetic.
  scope.locals.$ = new Proxy(siblings, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && !(prop in target)) {
        throw new Error(`unknown sibling "${prop}"`);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  scope.helpers = { ...scope.helpers, truthy, isOnline };
  const { value, error } = evaluateVirtual(expr, scope);
  if (error) return { value: undefined, error, inputs, missing };
  return { value: roundValue(value, override.precision), inputs, missing };
}

/** The valid overrides attached to one state object. */
export function overridesFromObject(object: unknown): SourceOverride[] {
  return (customEntryOf(object)?.overrides ?? [])
    .map(normalizeOverride)
    .filter((override): override is SourceOverride => override !== null);
}

/**
 * Merge object metadata over the saved list. Object metadata is trusted only
 * when the list is unknown (`updatedAt` 0) or older; a newer list wins, so a
 * delete made while the adapter was stopped cannot be resurrected. Derived
 * inputs are recomputed by the store after this merge.
 */
export function mergeObjectOverrides(
  registry: OverrideRegistry,
  objects: Iterable<unknown>,
  variables: GlobalVariable[] = [],
): OverrideRegistry {
  const key = (override: SourceOverride): string =>
    `${stateIdFor(override.stateId, variables)}\u0000${override.name.trim().toLowerCase()}`;
  const byKey = new Map<string, SourceOverride>();
  for (const override of registry.overrides) byKey.set(key(override), override);
  const trustedStates = new Set<string>();
  for (const object of objects) {
    const entry = customEntryOf(object);
    if (!entry) continue;
    if (registry.updatedAt !== 0 && entry.updatedAt <= registry.updatedAt) {
      continue;
    }
    for (const raw of entry.overrides) {
      const override = normalizeOverride(raw);
      if (!override) continue;
      const stateId = stateIdFor(override.stateId, variables);
      if (!trustedStates.has(stateId)) {
        trustedStates.add(stateId);
        for (const [existingKey, existing] of byKey) {
          if (stateIdFor(existing.stateId, variables) === stateId) {
            byKey.delete(existingKey);
          }
        }
      }
      byKey.set(key(override), override);
    }
  }
  return { ...registry, overrides: [...byKey.values()] };
}
