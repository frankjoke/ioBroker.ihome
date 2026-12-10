import { it, expect } from "vitest";
import {
  AGO_WARN_MS,
  agoBadge,
  badgePositions,
  evalRule,
  offlineBadge,
  resolveBadges,
  resolveColorToken,
  resolveStyle,
  stateIdsInExpression,
  ruleScope,
} from "#lib/config/rule-ops.ts";
import type { Rule, Slot } from "#lib/types/display.ts";

const NOW = 1_700_000_000_000;

it("applies the last matching rule", () => {
  const scope = ruleScope(
    [{ feature: "power", label: "Power", liveValue: true }],
    [],
  );
  const style = resolveStyle(
    [
      { when: "!power", color: "grey" },
      { when: "power", color: "amber" },
    ],
    scope,
  );
  expect(style).toEqual({ color: "amber" });
});

it("reads online flags as booleans and integration strings", () => {
  for (const value of [
    true,
    1,
    "1",
    "true",
    "online",
    "Connected",
    "up",
    "ok",
  ]) {
    const scope = ruleScope([{ feature: "connected", liveValue: value }], []);
    expect(evalRule({ when: "isOnline(connected)" }, scope)).toBe(true);
  }
  for (const value of [false, 0, "0", "false", "offline", "disconnected", ""]) {
    const scope = ruleScope([{ feature: "connected", liveValue: value }], []);
    expect(evalRule({ when: "!isOnline(connected)" }, scope)).toBe(true);
  }
});

it("does not match a broken expression and keeps the tile renderable", () => {
  const scope = ruleScope([{ feature: "power", liveValue: true }], []);
  expect(evalRule({ when: "power >" }, scope)).toBe(false); // Review Focus 3
  expect(evalRule({ when: "nope" }, scope)).toBe(false);
  expect(evalRule({ when: "power" }, scope)).toBe(true);
  expect(resolveStyle([{ when: "power >", color: "red" }], scope)).toEqual({});
});

it("hides a slot while its only-rule does not match", () => {
  const gate: Rule = { when: "battery < 30", only: true, tone: "danger" };
  const low = ruleScope([{ feature: "battery", liveValue: 18 }], []);
  expect(resolveStyle([gate], low)).toEqual({ tone: "danger" });
  const fine = ruleScope([{ feature: "battery", liveValue: 88 }], []);
  expect(resolveStyle([gate], fine)).toEqual({ hidden: true });
});

it("a later hidden:false cannot reopen a closed only-gate", () => {
  const fine = ruleScope([{ feature: "battery", liveValue: 88 }], []);
  expect(
    resolveStyle(
      [
        { when: "battery < 30", only: true },
        { when: "true", hidden: false },
      ],
      fine,
    ),
  ).toEqual({ hidden: true });
});

it("reads raw state ids through the pool helper", () => {
  const scope = ruleScope([], [{ stateId: "alias.0.EG.Relay.SET", value: 1 }]);
  expect(evalRule({ when: "get('alias.0.EG.Relay.SET') > 0" }, scope)).toBe(
    true,
  );
});

it("builds an ago badge and warns after 24h", () => {
  expect(agoBadge(NOW - 1000, NOW)).toEqual({
    source: "ago",
    icon: "schedule",
    tone: "info",
    label: "now",
    title: new Date(NOW - 1000).toLocaleString(),
  });
  expect(agoBadge(NOW - AGO_WARN_MS - 1, NOW)?.tone).toBe("warn");
  expect(agoBadge(NOW - 90_000_000, NOW)?.tone).toBe("warn");
  expect(agoBadge(undefined, NOW)).toBeUndefined();
});

it("builds an offline badge when a state object is missing", () => {
  expect(
    offlineBadge({ controls: [{ available: true }, { available: false }] })
      ?.tone,
  ).toBe("danger");
  expect(offlineBadge({ controls: [{ available: true }] })).toBeUndefined();
  expect(offlineBadge({ controls: [] })).toBeUndefined();
});

it("resolves badge slots and skips ones with no source", () => {
  const badges = resolveBadges(
    [
      { kind: "badge", source: "ago" },
      { kind: "badge", source: "battery" },
      { kind: "badge", source: "nothing" },
    ],
    { controls: [{ available: true, feature: "battery", liveValue: 12 }] },
    NOW - 1000,
    NOW,
  );
  expect(badges.map((b) => b.source)).toEqual(["ago", "battery"]);
  expect(badges[1].label).toBe("12");
  expect(badges[1].tone).toBe("info");
});

it("renders a value slot promoted to a badge", () => {
  const badge = resolveBadges(
    [
      {
        kind: "value",
        source: { kind: "control", device: "d", control: "temp" },
        icon: { glyph: "thermostat" },
      },
    ],
    {
      controls: [
        {
          id: "temp",
          feature: "temperature",
          liveValue: 21.5,
          unit: "°C",
        },
      ],
    } as any,
    undefined,
    NOW,
  )[0];
  expect(badge.icon).toBe("thermostat");
  expect(badge.label).toBe("21.5 °C");
});

it("hides a badge icon when the slot asks", () => {
  const badge = resolveBadges(
    [
      {
        kind: "value",
        source: { kind: "control", device: "d", control: "temp" },
        icon: { glyph: "thermostat" },
        options: { hideIcon: true },
      },
    ],
    { controls: [{ id: "temp", liveValue: 21.5 }] } as any,
    undefined,
    NOW,
  )[0];
  expect(badge.icon).toBeUndefined();
  const ago = resolveBadges(
    [{ kind: "badge", source: "ago", options: { hideIcon: true } }],
    { controls: [] } as any,
    NOW - 1000,
    NOW,
  )[0];
  expect(ago.icon).toBeUndefined();
});

it("honours a promoted value slot's decimals in its badge", () => {
  const badge = resolveBadges(
    [
      {
        kind: "value",
        source: { kind: "control", device: "d", control: "humidity" },
        options: {
          decimals: 0,
          background: "#1e3a8a",
          color: "#ffffff",
          bold: true,
        },
      },
    ],
    {
      controls: [
        { id: "humidity", feature: "humidity", liveValue: 45.6, unit: "%" },
      ],
    } as any,
    undefined,
    NOW,
  )[0];
  expect(badge.label).toBe("46 %");
  expect(badge.background).toBe("#1e3a8a");
  expect(badge.color).toBe("#ffffff");
  expect(badge.bold).toBe(true);
});

it("keeps an HTML icon on a promoted badge and can hide its label", () => {
  const badge = resolveBadges(
    [
      {
        kind: "value",
        source: { kind: "control", device: "d", control: "soc" },
        icon: { glyph: '<svg><rect width="{{$value}}%"/></svg>' },
        options: { badgeLabel: false },
      },
    ],
    { controls: [{ id: "soc", feature: "soc", liveValue: 55 }] } as any,
    undefined,
    NOW,
  )[0];
  expect(badge.icon).toContain("<svg>");
  expect(badge.value).toBe(55);
  expect(badge.labelHidden).toBe(true);
});

it("derives ago and offline from the badge's own control", () => {
  const device = {
    controls: [
      { id: "power", feature: "power", liveValue: 12 },
      { id: "online", feature: "online", liveValue: false },
    ],
  };
  const clock = {
    at: (source?: string) => (source === "power" ? NOW - 1000 : undefined),
  };
  const badges = resolveBadges(
    [
      {
        kind: "badge",
        source: { kind: "control", device: "d", control: "power" },
        options: { derive: "ago" },
      },
      {
        kind: "badge",
        source: { kind: "control", device: "d", control: "online" },
        options: { derive: "offline" },
      },
    ],
    device as any,
    clock,
    NOW,
  );
  expect(badges.map((b) => b.source)).toEqual(["ago", "offline"]);
  expect(badges[0].label).toBe("now");
  expect(badges[1].tone).toBe("danger");
});

it("dresses a derived ago badge with its rule's style", () => {
  const badge = resolveBadges(
    [
      {
        kind: "badge",
        source: { kind: "control", device: "d", control: "online" },
        options: { derive: "ago" },
        rules: [
          {
            when: "!isOnline(online)",
            only: true,
            tone: "danger",
            color: "#ff0000",
            background: "#330000",
            icon: "cloud_off",
          },
        ],
      },
    ],
    {
      controls: [{ id: "online", feature: "online", liveValue: false }],
    } as any,
    { at: () => NOW - 1000 },
    NOW,
  )[0];
  expect(badge).toMatchObject({
    tone: "danger",
    color: "#ff0000",
    background: "#330000",
    icon: "cloud_off",
  });
});

it("hides an offline badge while its state is online", () => {
  const slot = {
    kind: "badge" as const,
    source: { kind: "control" as const, device: "d", control: "online" },
    options: { derive: "offline" },
  };
  for (const liveValue of [true, 1, "1", "true", "online", "connected"]) {
    expect(
      resolveBadges(
        [slot],
        { controls: [{ id: "online", feature: "online", liveValue }] } as any,
        undefined,
        NOW,
      ),
    ).toEqual([]);
  }
  expect(
    resolveBadges(
      [slot],
      {
        controls: [{ id: "online", feature: "online", liveValue: "offline" }],
      } as any,
      undefined,
      NOW,
    ).map((b) => b.source),
  ).toEqual(["offline"]);
});

it("falls back to info for a junk tone and honours a rule's tone", () => {
  const badges = resolveBadges(
    [
      {
        kind: "badge",
        source: "battery",
        rules: [{ when: "1", tone: "junk" }],
      },
      {
        kind: "badge",
        source: "battery2",
        rules: [{ when: "battery2 < 20", tone: "warn" }],
      },
    ],
    {
      controls: [
        { available: true, feature: "battery", liveValue: 5 },
        { available: true, feature: "battery2", liveValue: 5 },
      ],
    },
    undefined,
    NOW,
  );
  expect(badges[0].tone).toBe("info");
  expect(badges[1].tone).toBe("warn");
});

it("names rule locals after the control feature, not its label", () => {
  const scope = ruleScope(
    [{ feature: "power", label: "Ein/Aus", liveValue: false }],
    [],
  );
  expect(evalRule({ when: "!power" }, scope)).toBe(true);
  // the label stays available too, for formulas already written that way
  expect(evalRule({ when: "ein_aus === false" }, scope)).toBe(true);
});

it("lets a feature local win over another control's label", () => {
  const scope = ruleScope(
    [
      { feature: "state", label: "Power", liveValue: "not the switch" },
      { feature: "power", label: "Leistung", liveValue: true },
    ],
    [],
  );
  // `power` is the feature of the second control, and must not be stolen by the
  // first control's label (which lands on `power2`).
  expect(evalRule({ when: "power === true" }, scope)).toBe(true);
  expect(evalRule({ when: "state === 'not the switch'" }, scope)).toBe(true);
  expect(evalRule({ when: "power2 === 'not the switch'" }, scope)).toBe(true);
});

it("sees virtual readings as locals too", () => {
  const scope = ruleScope(
    [
      {
        kind: "virtual",
        feature: "dewPoint",
        label: "Dew point",
        liveValue: 11.5,
      },
    ],
    [],
  );
  expect(evalRule({ when: "dewPoint < 12" }, scope)).toBe(true);
});

it("normalises on/off values with the truthy helper", () => {
  for (const v of [true, 1, "1", "true"]) {
    const scope = ruleScope([{ feature: "power", liveValue: v }], []);
    expect(evalRule({ when: "truthy(power)" }, scope)).toBe(true);
  }
  for (const v of [false, 0, "0", "false", undefined]) {
    const scope = ruleScope([{ feature: "power", liveValue: v }], []);
    expect(evalRule({ when: "truthy(power)" }, scope)).toBe(false);
  }
});

it("resolves a badge source feature-first and merges control rules", () => {
  const badges = resolveBadges(
    [{ kind: "badge", source: "battery" }],
    {
      controls: [
        { id: "battery", feature: "other", available: true, liveValue: 99 },
        {
          id: "c2",
          feature: "battery",
          available: true,
          liveValue: 8,
          rules: [{ when: "truthy(true)", tone: "warn" }],
        },
      ],
    },
    undefined,
    NOW,
  );
  expect(badges[0].label).toBe("8");
  expect(badges[0].tone).toBe("warn");
});

it("drops ago when the device is offline but keeps offline", () => {
  const badges = resolveBadges(
    [
      { kind: "badge", source: "ago" },
      { kind: "badge", source: "offline" },
    ],
    { controls: [{ id: "c", available: false, liveValue: 1 }] },
    NOW - 60_000,
    NOW,
  );
  expect(badges.map((b) => b.source)).toEqual(["offline"]);
});

it("skips a hidden control's badge", () => {
  const badges = resolveBadges(
    [{ kind: "badge", source: "battery" }],
    {
      controls: [
        {
          id: "c",
          feature: "battery",
          available: true,
          hidden: true,
          liveValue: 8,
        },
      ],
    },
    undefined,
    NOW,
  );
  expect(badges).toEqual([]);
});

it("honours hidden and only rules on a badge slot", () => {
  const fine = {
    controls: [
      { available: true, feature: "battery", liveValue: 88, unit: "%" },
    ],
  };
  const hidden = resolveBadges(
    [
      {
        kind: "badge",
        source: "battery",
        rules: [{ when: "battery >= 30", hidden: true }],
      },
    ],
    fine,
    undefined,
    NOW,
  );
  expect(hidden).toEqual([]);
  // The natural form: one rule shows the badge only while it matches, and its
  // tone applies then.
  const gate = [
    {
      kind: "badge" as const,
      source: "battery",
      rules: [{ when: "battery < 30", only: true, tone: "danger" }],
    },
  ];
  expect(resolveBadges(gate, fine, undefined, NOW)).toEqual([]);
  const low = {
    controls: [
      { available: true, feature: "battery", liveValue: 18, unit: "%" },
    ],
  };
  const shown = resolveBadges(gate, low, undefined, NOW);
  expect(shown.map((b) => [b.label, b.tone])).toEqual([["18 %", "danger"]]);
});

it("a control's own hidden rule silences its badge", () => {
  const badges = resolveBadges(
    [{ kind: "badge", source: "battery" }],
    {
      controls: [
        {
          id: "c",
          feature: "battery",
          available: true,
          liveValue: 8,
          rules: [{ when: "true", hidden: true }],
        },
      ],
    },
    undefined,
    NOW,
  );
  expect(badges).toEqual([]);
});

it("lets a badge rule read self like the editor's live dot", () => {
  const deviceFor = (value: boolean) => ({
    controls: [{ available: true, feature: "actual", liveValue: value }],
  });
  const gate: Slot = {
    kind: "badge",
    source: "actual",
    rules: [{ when: "self", only: true }],
  };
  expect(resolveBadges([gate], deviceFor(true), undefined, NOW)).toHaveLength(
    1,
  );
  expect(resolveBadges([gate], deviceFor(false), undefined, NOW)).toEqual([]);

  const hide: Slot = {
    kind: "badge",
    source: "actual",
    rules: [{ when: "!self", hidden: true }],
  };
  expect(resolveBadges([hide], deviceFor(true), undefined, NOW)).toHaveLength(
    1,
  );
  expect(resolveBadges([hide], deviceFor(false), undefined, NOW)).toEqual([]);
});

it("reads self from a raw-state badge source", () => {
  const slot: Slot = {
    kind: "badge",
    source: {
      kind: "state",
      stateId: "alias.0.AZF.BewegungAZF2.ACTUAL",
    },
    rules: [{ when: "self", only: true }],
  };
  const rawFor = (value: boolean) => () => ({ liveValue: value });
  expect(
    resolveBadges(
      [slot],
      { controls: [] },
      undefined,
      NOW,
      [],
      rawFor(true),
      false,
      [],
    ),
  ).toHaveLength(1);
  expect(
    resolveBadges(
      [slot],
      { controls: [] },
      undefined,
      NOW,
      [],
      rawFor(false),
      false,
      [],
    ),
  ).toEqual([]);
});

it("a hidden rule silences the derived ago and offline badges too", () => {
  const online = resolveBadges(
    [
      { kind: "badge", source: "ago", rules: [{ when: "true", hidden: true }] },
      { kind: "badge", source: "ago" },
    ],
    { controls: [{ id: "c", available: true, liveValue: 1 }] },
    NOW - 60_000,
    NOW,
  );
  expect(online.map((b) => b.source)).toEqual(["ago"]);
  const offline = resolveBadges(
    [
      {
        kind: "badge",
        source: "offline",
        rules: [{ when: "true", hidden: true }],
      },
      { kind: "badge", source: "offline" },
    ],
    { controls: [{ id: "c", available: false, liveValue: 1 }] },
    NOW - 60_000,
    NOW,
  );
  expect(offline.map((b) => b.source)).toEqual(["offline"]);
});

it("lets an ago badge name the control it watches", () => {
  const time = {
    at: (source: string | undefined, from: "ts" | "lc") => {
      if (source === "motion")
        return from === "lc" ? NOW - 90_000_000 : NOW - 1000;
      return NOW - 1000; // device-wide newest: a battery just reported
    },
  };
  const motionOnly = resolveBadges(
    [
      {
        kind: "badge",
        source: "ago",
        options: { of: "motion", from: "lc" },
      },
    ],
    {
      controls: [
        { id: "c", feature: "motion", available: true, liveValue: true },
      ],
    },
    time,
    NOW,
  );
  // 25h since the last *motion*, even though the device reported seconds ago.
  expect(motionOnly[0].tone).toBe("warn");
  expect(motionOnly[0].label).toBe("1d");

  const deviceWide = resolveBadges(
    [{ kind: "badge", source: "ago" }],
    {
      controls: [
        { id: "c", feature: "motion", available: true, liveValue: true },
      ],
    },
    time,
    NOW,
  );
  expect(deviceWide[0].tone).toBe("info");
});

it("carries a disabled flag through the resolved style", () => {
  const scope = ruleScope([{ feature: "motion", liveValue: false }], []);
  const style = resolveStyle(
    [{ when: "!truthy(motion)", disabled: true, color: "var(--text-muted)" }],
    scope,
  );
  expect(style.disabled).toBe(true);
  // A non-matching condition stays out of the style entirely.
  expect(
    resolveStyle([{ when: "truthy(motion)", disabled: true }], scope),
  ).toEqual({});
  expect(resolveStyle([{ when: "true", disabled: false }], scope)).toEqual({
    disabled: false,
  });
});

it("fills unpositioned badges into the free corners, in order", () => {
  const badge = (options?: Record<string, unknown>): Slot => ({
    kind: "badge",
    source: "reading",
    options,
  });
  // No positions: top-right, bottom-right, top-left, bottom-left.
  expect(badgePositions([badge(), badge(), badge(), badge()])).toEqual([
    { x: "right", y: "top" },
    { x: "right", y: "bottom" },
    { x: "left", y: "top" },
    { x: "left", y: "bottom" },
  ]);
  // A fifth wraps to the first corner and stacks there.
  expect(
    badgePositions([badge(), badge(), badge(), badge(), badge()])[4],
  ).toEqual({ x: "right", y: "top" });
  // An explicit position claims its corner; the rest fill the others.
  expect(
    badgePositions([badge({ x: "right", y: "bottom" }), badge(), badge()]),
  ).toEqual([
    { x: "right", y: "bottom" },
    { x: "right", y: "top" },
    { x: "left", y: "top" },
  ]);
  // A non-corner position claims no corner.
  expect(
    badgePositions([badge({ x: "center", y: "middle" }), badge()])[1],
  ).toEqual({ x: "right", y: "top" });
  // A half-set position keeps the axis it names and fills the other.
  expect(badgePositions([badge({ x: "center" }), badge()])).toEqual([
    { x: "center", y: "top" },
    { x: "right", y: "bottom" },
  ]);
  // Junk values are ignored, the badge fills like an unset one.
  expect(badgePositions([badge({ x: "diagonal" })])).toEqual([
    { x: "right", y: "top" },
  ]);
  // Two badges may share one explicit spot (alarm/warning alternatives).
  expect(
    badgePositions([
      badge({ x: "right", y: "top" }),
      badge({ x: "right", y: "top" }),
    ]),
  ).toEqual([
    { x: "right", y: "top" },
    { x: "right", y: "top" },
  ]);
  expect(badgePositions([])).toEqual([]);
});

it("a badge can name what it shows by hint", () => {
  const device = {
    controls: [
      {
        id: "sw",
        feature: "power",
        label: "Brunnen",
        unit: "OFF/ON",
        role: "switch",
        available: true,
        liveValue: true,
      },
      {
        id: "p",
        feature: "value",
        label: "Brunnen.Leistung",
        unit: "W",
        role: "value.power",
        available: true,
        liveValue: 1126,
      },
      {
        id: "e",
        feature: "value",
        label: "Brunnen.Verbrauch",
        unit: "Wh",
        role: "value",
        available: true,
        liveValue: 49376,
      },
    ],
  };
  const badges = resolveBadges(
    [{ kind: "badge", options: { pick: "power" } }],
    device,
    undefined,
    NOW,
  );
  expect(badges[0].label).toBe("1126 W");
  expect(badges[0].tone).toBe("info");
});

it("badges take a named or custom colour, rules first", () => {
  const device = {
    controls: [{ feature: "battery", available: true, liveValue: 12 }],
  };
  const slot = (options?: Record<string, unknown>, rules?: Rule[]): Slot => ({
    kind: "badge",
    source: "battery",
    options,
    rules,
  });
  // Named colours resolve to theme tokens; a hex passes through; junk is dropped.
  const at = (s: Slot) => resolveBadges([s], device, undefined, NOW)[0];
  expect(at(slot({ color: "danger" })).color).toBe("var(--danger-color)");
  expect(at(slot({ color: "var(--danger-color)" })).color).toBe(
    "var(--danger-color)",
  );
  expect(at(slot({ color: "#123456" })).color).toBe("#123456");
  expect(at(slot({ color: "chartreuse" })).color).toBeUndefined();
  expect(resolveColorToken("surface")).toBe("var(--surface-color)");
  expect(resolveColorToken("var(--text-color)")).toBe("var(--text-color)");
  expect(resolveColorToken("#123456")).toBeUndefined();
  // A matched rule colour outranks everything; a matched rule tone outranks the
  // slot colour (the static base yields to the condition).
  expect(
    at(slot({ color: "danger" }, [{ when: "true", color: "#00ff00" }])).color,
  ).toBe("#00ff00");
  const toned = at(slot({ color: "danger" }, [{ when: "true", tone: "warn" }]));
  expect(toned.tone).toBe("warn");
  expect(toned.color).toBeUndefined();
  // The derived ago/offline badges take the slot colour over their own tone.
  expect(
    resolveBadges(
      [{ kind: "badge", source: "ago", options: { color: "primary" } }],
      device,
      NOW - 1000,
      NOW,
    )[0].color,
  ).toBe("var(--primary-color)");
  expect(
    resolveBadges(
      [{ kind: "badge", source: "offline", options: { color: "primary" } }],
      { controls: [{ available: false, liveValue: 1 }] },
      NOW,
      NOW,
    )[0].color,
  ).toBe("var(--primary-color)");
});

it("resolves a badge from a raw state through the raw resolver", () => {
  const raw = (source: string) =>
    source === "0_userdata.0.x"
      ? { id: source, liveValue: 42, unit: "W", rules: [] }
      : undefined;
  const badges = resolveBadges(
    [
      { kind: "badge", source: "0_userdata.0.x" },
      { kind: "badge", source: "nope" },
    ],
    { controls: [{ available: true, feature: "power", liveValue: true }] },
    undefined,
    NOW,
    [],
    raw,
  );
  expect(badges.map((b) => b.source)).toEqual(["0_userdata.0.x"]);
  expect(badges[0].label).toBe("42 W");
  // without the resolver a raw source yields nothing, exactly as before
  expect(
    resolveBadges(
      [{ kind: "badge", source: "0_userdata.0.x" }],
      { controls: [] },
      undefined,
      NOW,
    ),
  ).toEqual([]);
});

it('stateIdsInExpression finds every get("…") id, once each', () => {
  expect(
    stateIdsInExpression(
      "get(\"alias.0.X.SET\") > 0 && get('0_userdata.0.y') < 5",
    ),
  ).toEqual(["alias.0.X.SET", "0_userdata.0.y"]);
  expect(stateIdsInExpression('get("a.b") + get("a.b")')).toEqual(["a.b"]);
});

it("stateIdsInExpression ignores anything that is not a get(...) id", () => {
  expect(stateIdsInExpression("")).toEqual([]);
  expect(stateIdsInExpression("true")).toEqual([]);
  expect(stateIdsInExpression("get(x)")).toEqual([]); // unquoted
  expect(stateIdsInExpression('forget("a.b")')).toEqual([]); // not the helper
  expect(stateIdsInExpression("get('')")).toEqual([]); // empty id
});

it("keeps an image glyph on a badge", () => {
  const badges = resolveBadges(
    [
      {
        kind: "badge",
        source: "battery",
        icon: { glyph: "/ihome/icons/foo.png" },
      },
    ],
    { controls: [{ available: true, feature: "battery", liveValue: 80 }] },
    undefined,
    NOW,
  );
  expect(badges[0]?.icon).toBe("/ihome/icons/foo.png");
});
