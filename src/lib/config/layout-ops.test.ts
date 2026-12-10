import { it, expect } from "vitest";
import {
  addPage,
  addSection,
  appendPlacement,
  appendTile,
  deletePage,
  deletePlacement,
  deleteSection,
  duplicatePage,
  duplicatePlacement,
  duplicateSection,
  moveItem,
  movePage,
  movePlacement,
  moveSection,
  moveSectionToPage,
  dropIndex,
  pageTitleTaken,
  parseLayoutRef,
  patchPage,
  patchPlacement,
  patchSection,
  sectionTitleTaken,
  slotsReferencingDevice,
  tileTitleTaken,
  uniqueTileTitle,
} from "#lib/config/layout-ops.ts";
import type {
  Group,
  Page,
  PageRegistry,
  Placement,
} from "#lib/types/display.ts";
import type { Device } from "#lib/types/device.ts";

const reg = (pages: Page[]): PageRegistry => ({
  version: 1,
  updatedAt: 1,
  pages,
});

const section = (id: string, devices: string[] = []): Group => ({
  id,
  title: id.toUpperCase(),
  tiles: devices.map((device, i) => ({ id: `${id}-t${i}`, device })),
});

/** One page, two sections: `g` holds one tile (device `t1dev`), `g2` is empty. */
const regWithTiles = (): PageRegistry =>
  reg([
    {
      id: "p",
      title: "P",
      groups: [section("g", ["t1dev"]), section("g2")],
    },
  ]);

/** One section whose tiles already use the names “Helligkeit” and “Helligkeit 2”. */
const regWithTitles = (): PageRegistry =>
  reg([
    {
      id: "p",
      title: "P",
      groups: [
        {
          id: "g",
          title: "G",
          tiles: [
            { id: "t1", title: "Helligkeit", tile: { slots: [] } },
            { id: "t2", title: "Helligkeit 2", tile: { slots: [] } },
          ],
        },
      ],
    },
  ]);

it("moves an item, and does nothing for an equal or out-of-range index", () => {
  expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  expect(moveItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  expect(moveItem(["a", "b"], 0, 9)).toEqual(["a", "b"]);
  expect(moveItem(["a", "b"], -1, 0)).toEqual(["a", "b"]);
  expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  // always a copy, never the same array
  const list = ["a"];
  expect(moveItem(list, 0, 0)).not.toBe(list);
});

it("turns a drop gap into the final index after the dragged item is removed", () => {
  // Same section: the gap shifts when the tile came from before it.
  expect(dropIndex(0, 2, true)).toBe(1);
  expect(dropIndex(0, 3, true)).toBe(2);
  expect(dropIndex(2, 0, true)).toBe(0);
  // Dropping on itself (before or after) is a no-op.
  expect(dropIndex(1, 1, true)).toBe(1);
  expect(dropIndex(1, 2, true)).toBe(1);
  // Cross-section: the destination list is untouched until the insert.
  expect(dropIndex(0, 2, false)).toBe(2);
});

it("duplicates a section with fresh ids at every level below it", () => {
  const reg0 = regWithTiles();
  const next = duplicateSection(reg0, "p", "g");
  const [orig, copy] = next.pages[0].groups;
  expect(copy.id).not.toBe(orig.id);
  expect(copy.tiles?.[0].id).not.toBe(orig.tiles?.[0].id);
  expect(copy.tiles?.[0].device).toBe(orig.tiles?.[0].device);
  expect(next.pages[0].groups).toHaveLength(3);
  // the input registry is untouched
  expect(reg0.pages[0].groups).toHaveLength(2);
  expect(reg0.pages[0].groups[0].tiles?.[0].id).toBe("g-t0");
});

it("moves a section, with its tiles, to the end of another page", () => {
  const reg0 = reg([
    { id: "p", title: "P", groups: [section("g", ["t1dev"]), section("g2")] },
    { id: "q", title: "Q", groups: [section("h")] },
  ]);
  const next = moveSectionToPage(reg0, "p", "g", "q");
  expect(next.pages[0].groups.map((g) => g.id)).toEqual(["g2"]);
  expect(next.pages[1].groups.map((g) => g.id)).toEqual(["h", "g"]);
  expect(next.pages[1].groups[1].tiles?.[0].id).toBe("g-t0");
  // the input registry is untouched
  expect(reg0.pages[0].groups).toHaveLength(2);
  expect(reg0.pages[1].groups).toHaveLength(1);
  // same page or unknown target: no change
  expect(moveSectionToPage(reg0, "p", "g", "p")).toBe(reg0);
  expect(moveSectionToPage(reg0, "p", "g", "missing")).toBe(reg0);
});

it("duplicates a page with fresh ids for its sections and tiles", () => {
  const next = duplicatePage(regWithTiles(), "p");
  const [orig, copy] = next.pages;
  expect(copy.id).not.toBe(orig.id);
  expect(copy.groups[0].id).not.toBe(orig.groups[0].id);
  expect(copy.groups[0].tiles?.[0].id).not.toBe(orig.groups[0].tiles?.[0].id);
  expect(copy.groups[0].tiles?.[0].device).toBe("t1dev");
});

it("appends a tile with its first slot, at the given index", () => {
  const slot = {
    kind: "value" as const,
    source: { kind: "state" as const, stateId: "x" },
  };
  const next = appendTile(regWithTiles(), "p", "g", slot);
  expect(next.pages[0].groups[0].tiles?.at(-1)?.tile?.slots).toEqual([slot]);
  expect(next.pages[0].groups[0].tiles?.at(-1)?.tile?.size).toEqual({
    w: 2,
    h: 2,
  });
  expect(next.pages[0].groups[0].tiles?.at(-1)?.id).toBeTruthy();

  const top = appendTile(regWithTiles(), "p", "g", slot, 0);
  expect(top.pages[0].groups[0].tiles?.[0].tile?.slots).toEqual([slot]);
  expect(top.pages[0].groups[0].tiles?.[1].id).toBe("g-t0");
});

it("appends a complete placement at the requested index", () => {
  const placement = {
    id: "p2",
    title: "Lamp",
    tile: {
      slots: [
        {
          kind: "value" as const,
          source: { kind: "state" as const, stateId: "x" },
        },
      ],
    },
  };
  const next = appendPlacement(regWithTiles(), "p", "g", placement, 0);
  expect(next.pages[0].groups[0].tiles?.[0]).toEqual(placement);
  expect(next.pages[0].groups[0].tiles?.[1].id).toBe("g-t0");
});

it("moves a placement between sections", () => {
  const next = movePlacement(
    regWithTiles(),
    { pageId: "p", sectionId: "g", index: 0 },
    { pageId: "p", sectionId: "g2", index: 0 },
  );
  expect(next.pages[0].groups[0].tiles).toEqual([]);
  expect(next.pages[0].groups[1].tiles?.map((t) => t.device)).toEqual([
    "t1dev",
  ]);
});

it("reorders inside a section and refuses an impossible move", () => {
  const two = reg([
    { id: "p", title: "P", groups: [section("g", ["a", "b", "c"])] },
  ]);
  const next = movePlacement(
    two,
    { pageId: "p", sectionId: "g", index: 0 },
    { pageId: "p", sectionId: "g", index: 2 },
  );
  expect(next.pages[0].groups[0].tiles?.map((t) => t.device)).toEqual([
    "b",
    "c",
    "a",
  ]);
  const same = movePlacement(
    two,
    { pageId: "p", sectionId: "g", index: 1 },
    { pageId: "p", sectionId: "g", index: 9 },
  );
  expect(same.pages[0].groups[0].tiles?.map((t) => t.device)).toEqual([
    "a",
    "b",
    "c",
  ]);
});

it("deletes and duplicates a single placement", () => {
  const del = deletePlacement(regWithTiles(), "p", "g", "g-t0");
  expect(del.pages[0].groups[0].tiles).toEqual([]);
  const dup = duplicatePlacement(regWithTiles(), "p", "g", "g-t0");
  expect(dup.pages[0].groups[0].tiles?.map((t) => t.device)).toEqual([
    "t1dev",
    "t1dev",
  ]);
  expect(dup.pages[0].groups[0].tiles?.[0].id).not.toBe(
    dup.pages[0].groups[0].tiles?.[1].id,
  );
});

it("adds a page (with one empty section) and a section with a fresh id", () => {
  const withPage = addPage(regWithTiles(), "Chores");
  expect(withPage.pages).toHaveLength(2);
  expect(withPage.pages[1].title).toBe("Chores");
  // a room is never without a section
  expect(withPage.pages[1].groups).toHaveLength(1);
  expect(withPage.pages[1].groups[0].title).toBe("New section");
  expect(withPage.pages[1].groups[0].tiles).toEqual([]);
  expect(withPage.pages[1].groups[0].id).toBeTruthy();

  const withSection = addSection(withPage, "p", "New");
  expect(withSection.pages[0].groups).toHaveLength(3);
  expect(withSection.pages[0].groups[2].tiles).toEqual([]);
  expect(withSection.pages[0].groups[2].id).toBeTruthy();
});

it("gives a new page a readable id from its name", () => {
  expect(addPage(regWithTiles(), "Chores").pages[1].id).toBe("chores");
  // Different names that slug the same get a counter; an existing id is avoided.
  const a = addPage(regWithTiles(), "Wohn Zimmer");
  const b = addPage(a, "Wohn-Zimmer");
  expect(a.pages[1].id).toBe("wohn-zimmer");
  expect(b.pages[2].id).toBe("wohn-zimmer-2");
  expect(addPage(regWithTiles(), "P").pages[1].id).toBe("p-2");
  // Nothing transliterable still gets a usable, non-empty id.
  const unicode = addPage(regWithTiles(), "中文");
  expect(unicode.pages[1].id).toBeTruthy();
});

it("inserts a page, section and tiles at a given index", () => {
  const topPage = addPage(regWithTiles(), "First", 0);
  expect(topPage.pages.map((p) => p.title)).toEqual(["First", "P"]);

  const topSection = addSection(regWithTiles(), "p", "New", 0);
  expect(topSection.pages[0].groups.map((g) => g.title)).toEqual([
    "New",
    "G",
    "G2",
  ]);

  const topTiles = appendTile(
    regWithTiles(),
    "p",
    "g",
    { kind: "value", source: "x" },
    0,
  );
  expect(topTiles.pages[0].groups[0].tiles?.[0].tile?.slots).toEqual([
    { kind: "value", source: "x" },
  ]);
  expect(topTiles.pages[0].groups[0].tiles?.[1].id).toBe("g-t0");
});

it("moves a page and a section by index", () => {
  const twoPages = addPage(regWithTiles(), "Second");
  expect(movePage(twoPages, 1, 0).pages.map((p) => p.title)).toEqual([
    "Second",
    "P",
  ]);
  expect(
    moveSection(regWithTiles(), "p", 1, 0).pages[0].groups.map((g) => g.id),
  ).toEqual(["g2", "g"]);
});

it("reports a taken page title, ignoring case and surrounding spaces", () => {
  expect(pageTitleTaken(regWithTiles(), "P")).toBe(true);
  expect(pageTitleTaken(regWithTiles(), "  p ")).toBe(true);
  expect(pageTitleTaken(regWithTiles(), "Chores")).toBe(false);
  // The page itself does not count (a future rename of it may keep its name).
  expect(pageTitleTaken(regWithTiles(), "P", "p")).toBe(false);
  // An empty name is the modal's rule, not a duplicate.
  expect(pageTitleTaken(regWithTiles(), "   ")).toBe(false);
});

it("reports a taken section title inside its page only", () => {
  expect(sectionTitleTaken(regWithTiles().pages[0], "g2")).toBe(true);
  expect(sectionTitleTaken(regWithTiles().pages[0], "Chores")).toBe(false);
  expect(sectionTitleTaken(regWithTiles().pages[0], "G", "g")).toBe(false);
  expect(sectionTitleTaken(undefined, "G")).toBe(false);
});

it("reports a taken tile title inside its section only", () => {
  const section = regWithTitles().pages[0].groups[0];
  expect(tileTitleTaken(section, " helligkeit ")).toBe(true);
  expect(tileTitleTaken(section, "Helligkeit", "t1")).toBe(false);
  expect(tileTitleTaken(section, "Other")).toBe(false);
  expect(tileTitleTaken(undefined, "Other")).toBe(false);
  // The second tile does not make the first tile's name a duplicate.
  expect(tileTitleTaken(section, "Helligkeit 2", "t2")).toBe(false);
});

it("finds the next free tile title", () => {
  expect(uniqueTileTitle(regWithTitles(), "p", "g", "Helligkeit")).toBe(
    "Helligkeit 3",
  );
  expect(uniqueTileTitle(regWithTitles(), "p", "g", "Helligkeit 2")).toBe(
    "Helligkeit 3",
  );
  expect(uniqueTileTitle(regWithTitles(), "p", "g", "New")).toBe("New");
  expect(uniqueTileTitle(regWithTitles(), "nope", "g", "New")).toBe("New");
});

it("gives a duplicated tile a unique title", () => {
  const next = duplicatePlacement(regWithTitles(), "p", "g", "t1");
  expect(next.pages[0].groups[0].tiles?.map((t) => t.title)).toEqual([
    "Helligkeit",
    "Helligkeit 3",
    "Helligkeit 2",
  ]);
  const copy = next.pages[0].groups[0].tiles?.[1];
  expect(copy?.title).toBe("Helligkeit 3");
  expect(copy?.id).not.toBe("t2");
});

it("returns the registry unchanged for an unknown page or section", () => {
  const reg0 = regWithTiles();
  expect(deleteSection(reg0, "nope", "g").pages).toEqual(reg0.pages);
  expect(deletePage(reg0, "nope").pages).toEqual(reg0.pages);
  expect(
    appendTile(reg0, "p", "nope", { kind: "value" }).pages[0].groups[0].tiles,
  ).toEqual(reg0.pages[0].groups[0].tiles);
  expect(deletePage(reg0, "nope").pages[0].groups[0].tiles?.[0].device).toBe(
    "t1dev",
  );
});

it("patches a section's own fields and drops a cleared one", () => {
  const next = patchSection(regWithTiles(), "p", "g", {
    title: "Neue",
    appearance: { border: true },
  });
  const [patched, other] = next.pages[0].groups;
  expect(patched.title).toBe("Neue");
  expect(patched.appearance).toEqual({ border: true });
  expect(patched.tiles).toHaveLength(1); // the placements are untouched
  expect(other.title).toBe("G2");
  // an empty field removes the property instead of storing ""
  const cleared = patchSection(regWithTiles(), "p", "g", { title: undefined });
  expect(cleared.pages[0].groups[0].title).toBeUndefined();
  expect(regWithTiles().pages[0].groups[0].title).toBe("G");
});

it("patches one placement and leaves its siblings alone", () => {
  const reg0 = reg([
    { id: "p", title: "P", groups: [section("g", ["a", "b"])] },
  ]);
  const next = patchPlacement(reg0, "p", "g", "g-t1", {
    title: "B",
    tile: { size: { w: 2, h: 1 } },
  });
  const tiles = next.pages[0].groups[0].tiles ?? [];
  expect(tiles[1].title).toBe("B");
  expect(tiles[1].tile?.size).toEqual({ w: 2, h: 1 });
  expect(tiles[0].title).toBeUndefined();
  expect(tiles[0].tile).toBeUndefined();
  // the input registry is untouched
  expect(reg0.pages[0].groups[0].tiles?.[1].title).toBeUndefined();
});

it("patches a page (its title) without touching its sections", () => {
  const next = patchPage(regWithTiles(), "p", { title: "Wohnen" });
  expect(next.pages[0].title).toBe("Wohnen");
  expect(next.pages[0].groups).toHaveLength(2);
  expect(next.pages[0].groups[0].tiles).toHaveLength(1);
  expect(regWithTiles().pages[0].title).toBe("P");
});

it("reads a layout handoff — page, section or tile from one shape", () => {
  expect(parseLayoutRef(JSON.stringify({ pageId: "p" }))).toEqual({
    kind: "page",
    pageId: "p",
  });
  expect(
    parseLayoutRef(JSON.stringify({ pageId: "p", sectionId: "g" })),
  ).toEqual({ kind: "section", pageId: "p", sectionId: "g" });
  expect(
    parseLayoutRef(
      JSON.stringify({ pageId: "p", sectionId: "g", placementId: "t" }),
    ),
  ).toEqual({ kind: "tile", pageId: "p", sectionId: "g", placementId: "t" });
});

it("rejects junk, and degrades a placement without its section to its page", () => {
  expect(parseLayoutRef(null)).toBeNull();
  expect(parseLayoutRef("")).toBeNull();
  expect(parseLayoutRef("{oops")).toBeNull();
  expect(parseLayoutRef(JSON.stringify({ pageId: 1 }))).toBeNull();
  expect(parseLayoutRef(JSON.stringify({ sectionId: "g" }))).toBeNull();
  expect(
    parseLayoutRef(JSON.stringify({ pageId: "p", placementId: "t" })),
  ).toEqual({ kind: "page", pageId: "p" });
});

it("duplicatePlacement deep-copies the tile so the copy cannot mutate the original", () => {
  const source: Placement = {
    id: "t1",
    device: "d",
    tile: {
      slots: [
        { kind: "value", source: "power", rules: [{ when: "power > 0" }] },
      ],
    },
  };
  const reg0 = reg([
    { id: "p", title: "P", groups: [{ id: "g", title: "G", tiles: [source] }] },
  ]);
  const next = duplicatePlacement(reg0, "p", "g", "t1");
  const copy = next.pages[0].groups[0].tiles![1];
  copy.tile!.slots![0].source = "mutated";
  expect(next.pages[0].groups[0].tiles![0].tile!.slots![0].source).toBe(
    "power",
  );
});

it("counts every slot that references a device", () => {
  const device = {
    id: "t1dev",
    name: "Dev",
    type: "Light",
    controls: [
      { id: "c1", feature: "power", writable: true },
      { id: "c2", feature: "brightness", writable: true },
    ],
  } as Device;

  const layout = reg([
    {
      id: "p",
      title: "P",
      groups: [
        {
          id: "g",
          tiles: [
            {
              id: "t0",
              device: "t1dev",
              tile: {
                slots: [
                  {
                    kind: "switch",
                    source: {
                      kind: "control",
                      device: "t1dev",
                      control: "c1",
                    },
                  },
                  { kind: "value", source: "brightness" }, // legacy string
                  {
                    kind: "value",
                    source: { kind: "state", stateId: "0_userdata.0.x" },
                  },
                ],
              },
            },
            {
              id: "t1",
              tile: {
                slots: [
                  {
                    kind: "badge",
                    source: { kind: "device", device: "t1dev" },
                  },
                  {
                    kind: "switch",
                    source: {
                      kind: "control",
                      device: "other",
                      control: "c1",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    },
  ]);

  expect(slotsReferencingDevice(layout, device)).toBe(3);
  // Counting is a read: deleting the device must not remove a tile.
  expect(layout.pages[0].groups[0].tiles).toHaveLength(2);
  expect(slotsReferencingDevice(layout, { ...device, id: "absent" })).toBe(0);
});

it("duplicating a blank tile keeps it blank", () => {
  const base = reg([
    {
      id: "p",
      title: "P",
      groups: [{ id: "g", tiles: [{ id: "b", device: "@blank" }] }],
    },
  ]);
  const next = duplicatePlacement(base, "p", "g", "b");
  expect(next.pages[0].groups[0].tiles.map((t) => t.device)).toEqual([
    "@blank",
    "@blank",
  ]);
});
