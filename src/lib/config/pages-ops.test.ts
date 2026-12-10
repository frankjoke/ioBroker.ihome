import { it, expect } from "vitest";
import { pagePlaceholder } from "#lib/config/pages-ops.ts";
import {
  backfillEnumFields,
  filterDevices,
  matchesMember,
  loadPages,
  migratePageIds,
  parsePageRegistry,
  migratePageRegistry,
  PAGE_REGISTRY_VERSION,
  resolveByMember,
  resolvePage,
  SEED_HOME_HTML,
  seedPages,
  toFilterable,
  type FilterableDevice,
} from "#lib/config/pages-ops.ts";
import type { Page, PageRegistry } from "#lib/types/display.ts";
import { PRESETS } from "#lib/config/presets.ts";
import { DEVICE_TYPES } from "#lib/config/features.ts";
const dev = (over: Partial<FilterableDevice>): FilterableDevice => ({
  id: "x",
  name: "X",
  type: "Light",
  visibleControls: 1,
  ...over,
});

it("matches only what the member asks for", () => {
  const d = dev({
    room: "enum.rooms.WZ",
    functions: ["enum.functions.Licht"],
    tags: ["eg"],
  });
  expect(matchesMember(d, { room: "enum.rooms.WZ" })).toBe(true);
  expect(matchesMember(d, { room: "enum.rooms.Bad" })).toBe(false);
  expect(matchesMember(d, { function: "enum.functions.Licht" })).toBe(true);
  expect(matchesMember(d, { function: "enum.functions.Heizung" })).toBe(false);
  expect(matchesMember(d, { tags: ["eg"] })).toBe(true);
  expect(matchesMember(d, { tags: ["eg", "night"] })).toBe(false);
  expect(matchesMember(d, { room: "enum.rooms.WZ", type: "Switch" })).toBe(
    false,
  );
  expect(matchesMember(d, {})).toBe(false); // Review Focus 1
  expect(matchesMember(d, { ids: ["x"] })).toBe(true);
  expect(matchesMember(d, { ids: ["y"] })).toBe(false);
});

it("claims explicit ids first, keeps declaration order, never duplicates", () => {
  const page: Page = {
    id: "p",
    title: "Home",
    groups: [
      { id: "g1", member: { function: "enum.functions.Licht" } },
      { id: "g2", member: { ids: ["a"] } },
    ],
  };
  const devices = [
    dev({ id: "a", functions: ["enum.functions.Licht"] }),
    dev({ id: "b", functions: ["enum.functions.Licht"] }),
  ];
  const res = resolveByMember(page, devices);
  expect(res.map((r) => r.group.id)).toEqual(["g1", "g2"]);
  expect(res.map((r) => r.devices.map((d) => d.id))).toEqual([["b"], ["a"]]);
});

it("hides device-less groups unless showEmpty", () => {
  const page: Page = {
    id: "p",
    title: "Home",
    groups: [
      { id: "g1", member: { room: "enum.rooms.Bad" } },
      { id: "g2", member: { room: "enum.rooms.Bad" }, showEmpty: true },
    ],
  };
  expect(resolveByMember(page, [dev({})]).map((r) => r.group.id)).toEqual([
    "g2",
  ]);
});

it("keeps a hidden-controls device out unless the group asks for empty", () => {
  const page: Page = {
    id: "p",
    title: "Home",
    groups: [
      { id: "g1", member: { room: "enum.rooms.Bad" } },
      { id: "g2", member: { room: "enum.rooms.Bad" }, showEmpty: true },
    ],
  };
  const empty = toFilterable({
    id: "x",
    name: "X",
    type: "Value",
    room: "enum.rooms.Bad",
    controls: [{ hidden: true }, { hidden: true }],
  });
  const res = resolveByMember(page, [empty]);
  expect(res.map((r) => r.group.id)).toEqual(["g2"]);
  expect(res[0].devices.map((d) => d.id)).toEqual(["x"]);
});

it("treats a device with only hidden controls as empty", () => {
  expect(
    toFilterable({
      id: "x",
      name: "X",
      type: "Value",
      controls: [{ hidden: true }, { hidden: true }],
    }).visibleControls,
  ).toBe(0);
  expect(
    toFilterable({
      id: "x",
      name: "X",
      type: "Value",
      controls: [{}, { hidden: true }],
    }).visibleControls,
  ).toBe(1);
});

it("keeps the enriched device intact", () => {
  const enriched = { ...dev({ id: "a" }), liveValue: 42, controls: [] };
  const [group] = resolveByMember(
    { id: "p", title: "P", groups: [{ id: "g", member: { ids: ["a"] } }] },
    [enriched],
  );
  expect(group.devices[0]).toBe(enriched);
});

it("filters by chip", () => {
  const a = dev({ id: "a", room: "enum.rooms.WZ" });
  const b = dev({
    id: "b",
    room: "enum.rooms.Bad",
    functions: ["enum.functions.Licht"],
  });
  expect(
    filterDevices([a, b], { room: "enum.rooms.Bad" }).map((d) => d.id),
  ).toEqual(["b"]);
  expect(filterDevices([a, b], {}).map((d) => d.id)).toEqual(["a", "b"]);
  expect(filterDevices([a, b], { function: "enum.functions.Heizung" })).toEqual(
    [],
  );
});

it("seeds one Home page with a getting-started tile", () => {
  const reg = seedPages();
  expect(reg.seeded).toBe(true);
  expect(reg.pages.map((p) => p.id)).toEqual(["home"]);
  const page = reg.pages[0];
  expect(page.title).toBe("Home");
  expect(page.groups).toHaveLength(1);
  const tile = page.groups[0].tiles?.[0];
  expect(tile?.id).toBe("welcome");
  expect(tile?.tile?.size).toEqual({ w: 12, h: 4 });
  const html = tile?.tile?.slots?.[0]?.options?.html;
  expect(html).toBe(SEED_HOME_HTML);
  expect(html).toContain("#/templates");
  expect(html).toContain("#/devices");
  expect(html).toContain("#/tool/workbench?tab=logic");
  expect(parsePageRegistry(reg)).not.toBeNull();
});

it("parses a page registry and rejects junk", () => {
  expect(parsePageRegistry("nope")).toBeNull();
  expect(parsePageRegistry({ pages: "x" })).toBeNull();
  expect(parsePageRegistry('{"version":2,"pages":[]}')?.pages).toEqual([]);
  expect(
    parsePageRegistry({
      val: { pages: [{ id: "p", title: "P", groups: [] }] },
    })?.pages.length,
  ).toBe(1);
  expect(parsePageRegistry({ val: "{bad json" })).toBeNull();
  expect(parsePageRegistry({ seeded: true, pages: [] })?.seeded).toBe(true);
});

it("keeps loaded pages and only seeds an absent document", () => {
  const loaded = { pages: [{ id: "a", title: "A", groups: [] }] };
  expect(loadPages(loaded).registry?.pages[0].id).toBe("a");
  const seeded = loadPages(null, () => ({
    version: 0,
    updatedAt: 1,
    seeded: true,
    pages: [{ id: "s", title: "S", groups: [] }],
  }));
  expect(seeded.kind).toBe("seeded");
  expect(seeded.registry?.pages[0].id).toBe("s");
  expect(loadPages(null).kind).toBe("absent");
  // A stored-but-empty document stays empty: deleting every page is a choice,
  // and re-seeding it on the next boot would undo it.
  expect(
    loadPages({ pages: [] }, () => ({
      version: 0,
      updatedAt: 1,
      seeded: true,
      pages: [{ id: "s", title: "S", groups: [] }],
    })).kind,
  ).toBe("loaded");
});

it("distinguishes absent, invalid and empty documents", () => {
  const seed = () => ({
    version: 0,
    updatedAt: 1,
    seeded: true as const,
    pages: [{ id: "s", title: "S", groups: [] }],
  });
  // Absent (an object exists but was never written) → seed, and only here.
  expect(loadPages(null, seed).kind).toBe("seeded");
  expect(loadPages(undefined, seed).kind).toBe("seeded");
  expect(loadPages("", seed).kind).toBe("seeded");
  // A stored document is authoritative, even an empty one (the user may have
  // deleted every page on purpose).
  expect(loadPages({ pages: [] }, seed).kind).toBe("loaded");
  expect(loadPages({ pages: [] }, seed).registry?.pages).toEqual([]);
  // Unreadable content must NOT be overwritten by a seed.
  expect(loadPages("{bad json", seed).kind).toBe("invalid");
  expect(loadPages({ nope: 1 }, seed).kind).toBe("invalid");
  // Absent with no seed available is just absent.
  expect(loadPages(null).kind).toBe("absent");
});

it("rejects documents that would crash the renderer", () => {
  expect(parsePageRegistry({ pages: [null] })).toBeNull();
  expect(parsePageRegistry({ pages: [{ id: "p" }] })).toBeNull();
  expect(
    parsePageRegistry({
      pages: [{ id: "p", title: "P", groups: [{ title: "no id" }] }],
    }),
  ).toBeNull();
  expect(
    parsePageRegistry({
      pages: [{ id: "p", title: "P", groups: [{ id: "g", member: {} }] }],
    })?.pages.length,
  ).toBe(1);
});

it("treats a group without a member as matching nothing", () => {
  expect(matchesMember(dev({}), undefined as never)).toBe(false);
});

it("does not seed generated rooms or functions pages", () => {
  const reg = seedPages();
  expect(reg.pages.some((p) => p.id === "rooms")).toBe(false);
  expect(reg.pages[0].groups.some((g) => g.member)).toBe(false);
  expect(reg.pages[0].groups[0].tiles).toHaveLength(1);
});

it("backfills device functions and favorites from the broker enums", () => {
  const enums: any = {
    get: (id: string) =>
      ({
        "alias.0.EG.Light.SET": {
          functions: [{ _id: "enum.functions.Licht" }],
          favorites: [{ _id: "enum.favorites.EG" }],
        },
        "alias.0.EG.Light.BRIGHTNESS": {
          functions: [{ _id: "enum.functions.Licht" }],
        },
      })[id],
  };
  const devices: any[] = [
    {
      id: "d1",
      name: "L",
      type: "Light",
      controls: [
        {
          id: "c1",
          feature: "power",
          writable: true,
          stateId: "alias.0.EG.Light.SET",
        },
        {
          id: "c2",
          feature: "brightness",
          writable: true,
          stateId: "alias.0.EG.Light.BRIGHTNESS",
        },
      ],
    },
    {
      id: "d2",
      name: "Keep",
      type: "Switch",
      functions: ["enum.functions.Mine"],
      favorites: ["enum.favorites.Mine"],
      controls: [
        {
          id: "c3",
          feature: "power",
          writable: true,
          stateId: "alias.0.EG.Light.SET",
        },
      ],
    },
    { id: "d3", name: "NoState", type: "Value", controls: [] },
  ];
  const { devices: out, changed } = backfillEnumFields(devices, enums);
  expect(changed).toBe(1);
  expect(out[0].functions).toEqual(["enum.functions.Licht"]);
  expect(out[0].favorites).toEqual(["enum.favorites.EG"]);
  // An explicit assignment is never overwritten.
  expect(out[1].functions).toEqual(["enum.functions.Mine"]);
  expect(out[2].functions).toBeUndefined();
});

it("a thermometer preset declares two readout slots, not one", () => {
  const thermos = PRESETS.Thermometer.slots.filter((s) => s.kind === "value");
  expect(thermos.map((s) => s.options?.index)).toEqual([1, 2]);
  // and no preset loses a repeated slot to the merge key
  for (const type of DEVICE_TYPES) {
    const keys = PRESETS[type].slots.map(
      (s) => `${s.kind}:${s.source ?? ""}:${s.options?.index ?? ""}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  }
});

it("accepts a section with no member and a placement list", () => {
  const reg = parsePageRegistry({
    version: 1,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [
          {
            id: "g",
            title: "G",
            appearance: { border: false },
            tiles: [{ id: "t1", device: "dev1" }],
          },
        ],
      },
    ],
  });
  expect(reg).not.toBeNull();
  expect(reg!.pages[0].groups[0].member).toBeUndefined();
  expect(reg!.pages[0].groups[0].tiles?.[0].device).toBe("dev1");
  expect(reg!.pages[0].groups[0].appearance?.border).toBe(false);
});

it('keeps a placement\'s empty title — `""` is a name of its own (A41)', () => {
  const reg = parsePageRegistry({
    version: 1,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [
          {
            id: "g",
            title: "G",
            tiles: [{ id: "t1", device: "dev1", title: "" }],
          },
        ],
      },
    ],
  });
  expect(reg).not.toBeNull();
  expect(reg!.pages[0].groups[0].tiles?.[0].title).toBe("");
});

it("keeps a hidden title's text", () => {
  const reg = parsePageRegistry({
    version: 2,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [
          {
            id: "g",
            title: "G",
            tiles: [
              {
                id: "t1",
                title: "WZ TV",
                hideTitle: true,
                tile: { slots: [] },
              },
            ],
          },
        ],
      },
    ],
  });
  expect(reg).not.toBeNull();
  expect(reg!.pages[0].groups[0].tiles?.[0]).toMatchObject({
    title: "WZ TV",
    hideTitle: true,
  });
});

// ------------------------------------------------------------- the migration
// Task 2: a stored document carries member-based sections; the display wants
// explicit placements. The migration is the one-time bridge between them.

const memberPage = (): Page => ({
  id: "rooms",
  title: "Rooms",
  groups: [
    {
      id: "room:enum.rooms.WZ",
      title: "WZ",
      member: { room: "enum.rooms.WZ" },
    },
  ],
});

const wzDevices = [
  dev({ id: "a", room: "enum.rooms.WZ" }),
  dev({ id: "b", room: "enum.rooms.WZ" }),
];

it("expands a seeded section into placements, in the resolver's order, keeping the member hint", () => {
  const reg = { version: 0, updatedAt: 1, pages: [memberPage()] };
  const { registry, changed } = migratePageRegistry(reg, wzDevices);
  expect(changed).toBe(true);
  expect(registry.version).toBe(PAGE_REGISTRY_VERSION);
  const g = registry.pages[0].groups[0];
  expect(g.tiles?.map((t) => t.device)).toEqual(["a", "b"]);
  expect(g.member).toEqual({ room: "enum.rooms.WZ" });
  expect(g.tiles?.[0].id).toBeTruthy();
  expect(g.tiles?.[0].id).not.toBe(g.tiles?.[1].id);
});

it("is idempotent and leaves an already-migrated registry alone", () => {
  const once = migratePageRegistry(
    { version: 0, updatedAt: 1, pages: [memberPage()] },
    wzDevices,
  ).registry;
  const twice = migratePageRegistry(once, wzDevices);
  expect(twice.changed).toBe(false);
  expect(twice.registry).toEqual(once);
});

it("does not double a document when the installation is already on the fine unit", () => {
  const reg = {
    version: 3,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [
          {
            id: "g",
            tiles: [{ id: "t", device: "a", tile: { size: { w: 1, h: 2 } } }],
          },
        ],
      },
    ],
  } as unknown as PageRegistry;
  const { registry, changed } = migratePageRegistry(reg, wzDevices, true);
  expect(changed).toBe(true);
  expect(registry.sizeUnit).toBe(2);
  expect(registry.pages[0].groups[0].tiles?.[0].tile?.size).toEqual({
    w: 1,
    h: 2,
  });
});

it("doubles placement sizes once and never lowers a newer version", () => {
  const reg = {
    version: 3,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [
          {
            id: "g",
            tiles: [
              {
                id: "t",
                device: "a",
                tile: { size: { w: 1, h: 2 } },
              },
            ],
          },
        ],
      },
    ],
  } as unknown as PageRegistry;
  const { registry, changed } = migratePageRegistry(reg, wzDevices);
  expect(changed).toBe(true);
  expect(registry.sizeUnit).toBe(2);
  expect(registry.version).toBe(3);
  expect(registry.pages[0].groups[0].tiles?.[0].tile?.size).toEqual({
    w: 2,
    h: 4,
  });
  const again = migratePageRegistry(registry, wzDevices);
  expect(again.changed).toBe(false);
  expect(again.registry).toBe(registry);
});

it("migrates an empty section to an empty list and never invents placements", () => {
  const reg = {
    version: 0,
    updatedAt: 1,
    pages: [
      {
        id: "p",
        title: "P",
        groups: [{ id: "g", member: { room: "enum.rooms.Nowhere" } }],
      },
    ],
  };
  const { registry } = migratePageRegistry(reg, [dev({})]);
  expect(registry.pages[0].groups[0].tiles).toEqual([]);
});

it("refuses to touch a registry that was never loaded", () => {
  // The store's initial value: no pages and no `updatedAt`. Loading can fail
  // (a disconnect while reading), and migrating *that* would write an empty
  // document over the user's pages.
  const notLoaded = { version: 0, updatedAt: 0, pages: [] };
  const out = migratePageRegistry(notLoaded, wzDevices);
  expect(out.changed).toBe(false);
  expect(out.registry).toBe(notLoaded);

  // A stored *empty* document is still authoritative: it carries an updatedAt.
  const emptied = { version: 0, updatedAt: Date.now(), pages: [] };
  expect(migratePageRegistry(emptied, wzDevices).changed).toBe(true);
});

// ------------------------------------------------------- resolving placements
// Task 3: the display walks a section's placements, not its filter.

it("resolves a page from its placement lists, in order", () => {
  const page: Page = {
    id: "p",
    title: "P",
    groups: [
      {
        id: "g",
        tiles: [
          { id: "t1", tile: { slots: [] } },
          { id: "t2", tile: { slots: [] } },
          { id: "t3", tile: { slots: [] } },
        ],
      },
    ],
  };
  const res = resolvePage(page);
  expect(res[0].tiles.map((t) => t.placement.id)).toEqual(["t1", "t2", "t3"]);
});

it("accepts a document carrying a blank placement", () => {
  const doc = {
    pages: [
      {
        id: "p",
        groups: [{ id: "g", tiles: [{ id: "t", device: "@blank" }] }],
      },
    ],
  };
  expect(parsePageRegistry(doc)?.pages[0].groups[0].tiles).toEqual([
    { id: "t", device: "@blank" },
  ]);
});

it("accepts a v2 placement without a device", () => {
  const doc = {
    pages: [
      {
        id: "p",
        title: "P",
        groups: [{ id: "g", tiles: [{ id: "t", tile: { slots: [] } }] }],
      },
    ],
  };
  expect(parsePageRegistry(doc)?.pages[0].groups[0].tiles).toEqual([
    { id: "t", tile: { slots: [] } },
  ]);
});

it("keeps the same placement in two sections", () => {
  const page: Page = {
    id: "p",
    title: "P",
    groups: [
      { id: "g1", tiles: [{ id: "t1", tile: { slots: [] } }] },
      { id: "g2", tiles: [{ id: "t2", tile: { slots: [] } }] },
    ],
  };
  expect(resolvePage(page)).toHaveLength(2);
});

it("keeps an empty placement list visible when the section has a title", () => {
  const page: Page = {
    id: "p",
    title: "P",
    groups: [
      { id: "g1", title: "Named", tiles: [] },
      { id: "g2", tiles: [], showEmpty: true },
      { id: "g3", tiles: [] },
    ],
  };
  const res = resolvePage(page);
  expect(res.map((r) => r.group.id)).toEqual(["g1", "g2"]);
});

it("the display's placeholder distinguishes connecting, unreadable and empty", () => {
  // not connected yet, or connected but the document is still on its way
  expect(pagePlaceholder(false, null)).toBe("connecting");
  expect(pagePlaceholder(false, "invalid")).toBe("connecting");
  expect(pagePlaceholder(true, null)).toBe("connecting");
  // the read came back empty-handed: that is not "no pages", it is not read
  expect(pagePlaceholder(true, "absent")).toBe("unreadable");
  expect(pagePlaceholder(true, "invalid")).toBe("unreadable");
  // really no pages: the document loaded (or was seeded) and holds none
  expect(pagePlaceholder(true, "loaded")).toBe("none");
  expect(pagePlaceholder(true, "seeded")).toBe("none");
});

const V4 = "6f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const V4B = "7a2b3c4d-5e6f-4a70-9b8c-0d1e2f3a4b5c";

it("migrates generated page ids to the slug of their title, in page order", () => {
  const registry = {
    version: 1,
    updatedAt: 1,
    pages: [
      { id: "rooms", title: "Rooms", groups: [] },
      { id: V4, title: "New page", groups: [] },
      { id: V4B, title: "Wohn Zimmer", groups: [] },
    ],
  } as never;
  const { registry: next, renames } = migratePageIds(registry);
  expect(next.pages.map((p) => p.id)).toEqual([
    "rooms",
    "new-page",
    "wohn-zimmer",
  ]);
  expect(renames).toEqual({ [V4]: "new-page", [V4B]: "wohn-zimmer" });
});

it("migrates only generated ids, and gives colliding slugs a counter", () => {
  const registry = {
    version: 1,
    updatedAt: 1,
    pages: [
      { id: "bad", title: "Bad", groups: [] },
      { id: V4, title: "Bad", groups: [] },
      { id: V4B, title: "Bad", groups: [] },
    ],
  } as never;
  const { registry: next, renames } = migratePageIds(registry);
  expect(next.pages.map((p) => p.id)).toEqual(["bad", "bad-2", "bad-3"]);
  expect(renames).toEqual({ [V4]: "bad-2", [V4B]: "bad-3" });
});

it("leaves a readable registry alone (same document, no write)", () => {
  const registry = {
    version: 1,
    updatedAt: 1,
    pages: [{ id: "rooms", title: "Rooms", groups: [] }],
  } as never;
  const result = migratePageIds(registry);
  expect(result.registry).toBe(registry);
  expect(result.renames).toEqual({});
});

it("keeps a generated id when the title has no latin letters", () => {
  const registry = {
    version: 1,
    updatedAt: 1,
    pages: [{ id: V4, title: "中文", groups: [] }],
  } as never;
  const result = migratePageIds(registry);
  expect(result.registry).toBe(registry);
  expect(result.renames).toEqual({});
});
