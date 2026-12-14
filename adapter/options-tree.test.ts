import { describe, expect, it } from "vitest";
import { OPTIONS_MARKER, isOptionTreeMember } from "./options-tree";

const ROOT = "ihome.meta.Options";

const objects = new Map<string, any>([
  ["ihome.meta", { type: "meta", common: {} }],
  [
    ROOT,
    { type: "device", common: {}, native: { [OPTIONS_MARKER]: true } },
  ],
  [`${ROOT}.Heizung`, { type: "channel", common: {}, native: {} }],
  [
    `${ROOT}.Heizung.Nacht`,
    { type: "state", common: {}, native: {} },
  ],
  ["ihome.0.config.logicList", { type: "state", common: {}, native: {} }],
  [
    "ihome.meta.Unmarked",
    { type: "device", common: {}, native: { [OPTIONS_MARKER]: false } },
  ],
  ["ihome.meta.Unmarked.Soll", { type: "state", common: {}, native: {} }],
]);

const getObject = async (id: string) => objects.get(id) ?? null;

describe("isOptionTreeMember", () => {
  it("accepts the marked root and its descendants", async () => {
    expect(await isOptionTreeMember(ROOT, getObject)).toBe(true);
    expect(await isOptionTreeMember(`${ROOT}.Heizung`, getObject)).toBe(true);
    expect(await isOptionTreeMember(`${ROOT}.Heizung.Nacht`, getObject)).toBe(
      true,
    );
  });

  it("accepts a disappeared child while its marked root remains", async () => {
    expect(
      await isOptionTreeMember(`${ROOT}.Heizung.Gone`, getObject),
    ).toBe(true);
  });

  it("rejects unrelated objects and unmarked lookalikes", async () => {
    expect(
      await isOptionTreeMember("ihome.0.config.logicList", getObject),
    ).toBe(false);
    expect(
      await isOptionTreeMember("ihome.meta.Unmarked.Soll", getObject),
    ).toBe(false);
    expect(await isOptionTreeMember("", getObject)).toBe(false);
    expect(await isOptionTreeMember(".ihome.meta.Options", getObject)).toBe(
      false,
    );
    expect(await isOptionTreeMember("ihome.meta.Options.", getObject)).toBe(
      false,
    );
  });
});
