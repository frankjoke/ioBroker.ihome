import { it, expect } from "vitest";
import { pagePlaceholder } from "#lib/config/pages-ops.ts";
import {
  backfillEnumFields,
  loadPages,
  parsePageRegistry,
  resolvePage,
  SEED_HOME_HTML,
  seedPages,
} from "#lib/config/pages-ops.ts";
import type { Page, PageRegistry } from "#lib/types/display.ts";
import { PRESETS } from "#lib/config/presets.ts";
import { DEVICE_TYPES } from "#lib/config/features.ts";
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
