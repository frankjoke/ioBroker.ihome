import { describe, expect, it } from "vitest";
import {
  OPTIONS_ROOT_ID,
  availabilityProblems,
  ensureOptionsRoot,
  mergedCommon,
  optionDefaultValue,
  optionGroups,
  optionObject,
  optionStateObject,
  optionStateSnapshot,
  optionsRootId,
  optionSubtree,
  validOptionLeaf,
} from "./options";

function fakeObjects(entries: Record<string, any> = {}) {
  const objects = new Map<string, any>(Object.entries(entries));
  const writes: { id: string; object: any }[] = [];
  const io = {
    getObject: async (id: string) => objects.get(id) ?? null,
    setObject: async (id: string, object: any) => {
      writes.push({ id, object });
      objects.set(id, object);
    },
  };
  return { objects, writes, io };
}

describe("options root", () => {
  it("finds a marked root before the default id", () => {
    const marked = {
      type: "device",
      common: {},
      native: { ihomeOptions: true },
    };
    const objects = new Map<string, any>([
      [OPTIONS_ROOT_ID, { type: "device", common: {}, native: {} }],
      ["ihome.meta.SharedOptions", marked],
    ]);
    expect(optionsRootId(objects)).toBe("ihome.meta.SharedOptions");
  });

  it("falls back to an existing default device", () => {
    const objects = new Map([
      [OPTIONS_ROOT_ID, { type: "device", common: {}, native: {} }],
    ]);
    expect(optionsRootId(objects)).toBe(OPTIONS_ROOT_ID);
  });

  it("adopts the default device by writing the marker", async () => {
    const { objects, writes, io } = fakeObjects({
      [OPTIONS_ROOT_ID]: {
        type: "device",
        common: {},
        native: { keep: 1 },
      },
    });
    const ready = await ensureOptionsRoot(objects, io);
    expect(ready.id).toBe(OPTIONS_ROOT_ID);
    expect(writes).toHaveLength(1);
    expect(writes[0].object.native).toEqual({ keep: 1, ihomeOptions: true });
  });

  it("creates the root when no default exists", async () => {
    const { objects, writes, io } = fakeObjects();
    const ready = await ensureOptionsRoot(objects, io);
    expect(ready.id).toBe(OPTIONS_ROOT_ID);
    expect(writes[0].object).toMatchObject({
      type: "device",
      common: { name: "iHome.Options" },
      native: { ihomeOptions: true },
    });
  });

  it("refuses to adopt a non-device default", async () => {
    const { objects, io } = fakeObjects({
      [OPTIONS_ROOT_ID]: { type: "channel", common: {}, native: {} },
    });
    await expect(ensureOptionsRoot(objects, io)).rejects.toThrow(
      "ihome.meta.Options exists but is not a device.",
    );
  });
});

describe("option ids and values", () => {
  it("accepts one path segment and rejects dots/whitespace", () => {
    expect(validOptionLeaf("Solltemperatur")).toBe(true);
    expect(validOptionLeaf("Warmwasser-Soll")).toBe(true);
    expect(validOptionLeaf("a.b")).toBe(false);
    expect(validOptionLeaf(" ")).toBe(false);
    expect(validOptionLeaf("")).toBe(false);
  });

  it("uses the type default", () => {
    expect(optionDefaultValue("number")).toBe(0);
    expect(optionDefaultValue("boolean")).toBe(false);
    expect(optionDefaultValue("string")).toBe("");
    expect(optionDefaultValue("object")).toEqual({});
    expect(optionDefaultValue("array")).toEqual([]);
    expect(optionDefaultValue("json")).toBe("{}");
    expect(optionDefaultValue("mixed")).toBe("");
  });

  it("builds channel and state objects", () => {
    expect(
      optionObject("ihome.meta.Options.Heizung", "channel", "Heizung"),
    ).toEqual({
      type: "channel",
      common: { name: "Heizung" },
      native: {},
    });
    expect(
      optionObject("ihome.meta.Options", "device", "iHome.Options", true),
    ).toEqual({
      type: "device",
      common: { name: "iHome.Options" },
      native: { ihomeOptions: true },
    });
    expect(
      optionStateObject("Soll", { type: "number", write: true }),
    ).toEqual({
      type: "state",
      common: { name: "Soll", type: "number", write: true },
      native: {},
    });
  });

  it("keeps ack from a live StateClass snapshot", () => {
    expect(
      optionStateSnapshot({
        val: 9,
        ts: 1,
        from: "x",
        state: { ack: true },
      }),
    ).toEqual({ val: 9, ack: true, ts: 1, from: "x" });
    expect(optionStateSnapshot({ val: 1, ack: true })).toMatchObject({
      ack: true,
    });
    expect(optionStateSnapshot(null)).toBeNull();
  });

  it("merges common without dropping the object", () => {
    expect(
      mergedCommon(
        {
          type: "channel",
          common: { name: "Alt", role: "value" },
          native: { keep: true },
        },
        { name: "Neu" },
      ),
    ).toEqual({
      type: "channel",
      common: { name: "Neu", role: "value" },
      native: { keep: true },
    });
  });
});

describe("option tree", () => {
  const objects = new Map<string, any>([
    [OPTIONS_ROOT_ID, { type: "device", native: { ihomeOptions: true } }],
    [
      `${OPTIONS_ROOT_ID}.Heizung`,
      { type: "channel", common: { name: "Heizung" } },
    ],
    [
      `${OPTIONS_ROOT_ID}.Heizung.Soll`,
      { type: "state", common: { name: "Soll" } },
    ],
    [
      `${OPTIONS_ROOT_ID}.Heizung.Nacht`,
      { type: "state", common: { name: "Nacht" } },
    ],
    [
      `${OPTIONS_ROOT_ID}.Fremd`,
      { type: "state", common: { name: "No group" } },
    ],
  ]);

  it("lists a group and its options parent first", () => {
    const groups = optionGroups(objects, OPTIONS_ROOT_ID);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      id: `${OPTIONS_ROOT_ID}.Heizung`,
      name: "Heizung",
    });
    expect(groups[0].options.map((option) => option.id)).toEqual([
      `${OPTIONS_ROOT_ID}.Heizung.Nacht`,
      `${OPTIONS_ROOT_ID}.Heizung.Soll`,
    ]);
    expect(
      optionSubtree(objects, `${OPTIONS_ROOT_ID}.Heizung`).map((e) => e.id),
    ).toEqual([
      `${OPTIONS_ROOT_ID}.Heizung`,
      `${OPTIONS_ROOT_ID}.Heizung.Nacht`,
      `${OPTIONS_ROOT_ID}.Heizung.Soll`,
    ]);
  });
});

describe("availability", () => {
  it("reports invalid and occupied ids but allows the own tree", () => {
    const objects = new Map([
      [`${OPTIONS_ROOT_ID}.Heizung`, { type: "channel" }],
    ]);
    expect(
      availabilityProblems(
        objects,
        [`${OPTIONS_ROOT_ID}.Heizung`, `${OPTIONS_ROOT_ID}.Klima`],
        new Set([`${OPTIONS_ROOT_ID}.Heizung`]),
      ),
    ).toEqual([]);
    expect(
      availabilityProblems(objects, [`${OPTIONS_ROOT_ID}.Heizung`]),
    ).toEqual([`${OPTIONS_ROOT_ID}.Heizung: already exists`]);
    expect(availabilityProblems(objects, ["bad"])).toEqual([
      "bad: invalid id",
    ]);
  });
});
