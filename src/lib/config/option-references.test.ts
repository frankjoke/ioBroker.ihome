import { describe, expect, it } from "vitest";
import {
  findOptionReferences,
  referencesInValue,
  type OptionReferenceIO,
} from "./option-references";

const OLD = "ihome.meta.Options.Heizung";

describe("referencesInValue", () => {
  it("finds full ids in JSON values and code strings", () => {
    const value = {
      on: { type: "state", ref: `${OLD}.Soll` },
      do: { code: `setState("${OLD}.Soll", 21)` },
    };
    const refs = referencesInValue("ihome.0", "logicList", value, [
      `${OLD}.Soll`,
    ]);
    expect(refs.map((ref) => ref.path)).toEqual(["on.ref", "do.code"]);
    expect(refs[0].snippet).toContain(`${OLD}.Soll`);
    expect(refs[1].snippet).toContain(`${OLD}.Soll`);
  });

  it("matches a group id as a prefix but not a longer sibling", () => {
    expect(
      referencesInValue("ihome.0", "x", `${OLD}.Soll`, [OLD]),
    ).toHaveLength(1);
    expect(
      referencesInValue("ihome.0", "x", `${OLD}2.Soll`, [OLD]),
    ).toHaveLength(0);
    expect(
      referencesInValue("ihome.0", "x", `x${OLD}.Soll`, [OLD]),
    ).toHaveLength(0);
  });

  it("finds ids in object keys", () => {
    const refs = referencesInValue(
      "ihome.0",
      "deviceList",
      { [OLD]: { name: "x" } },
      [OLD],
    );
    expect(refs).toHaveLength(1);
    expect(refs[0].path).toContain(OLD);
    expect(refs[0].snippet).toContain(OLD);
  });
});

describe("findOptionReferences", () => {
  it("searches every instance and template and keeps template paths", async () => {
    const io: OptionReferenceIO = {
      instances: ["ihome.0", "ihome.1"],
      readConfig: async (instance, document) => {
        if (instance === "ihome.1" && document === "deviceList") {
          return { [OLD]: { name: "x" } };
        }
        return null;
      },
      readTemplates: async () => [
        { path: "templates/device/a.json", text: `{"ref":"${OLD}.Soll"}` },
      ],
    };
    const result = await findOptionReferences([OLD], io);
    expect(result.errors).toEqual([]);
    expect(result.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          instance: "ihome.1",
          document: "deviceList",
        }),
        expect.objectContaining({
          instance: "",
          document: "templates/device/a.json",
        }),
      ]),
    );
  });

  it("warns about room and function memberships", async () => {
    const io: OptionReferenceIO = {
      instances: [],
      readConfig: async () => null,
      readTemplates: async () => [],
      readEnums: async (ids) =>
        ids.includes(OLD)
          ? [
              {
                instance: "",
                document: "enum.rooms",
                path: "enum.rooms.Heizraum",
                snippet: `enum.rooms.Heizraum contains ${OLD}`,
              },
            ]
          : [],
    };
    const result = await findOptionReferences([OLD], io);
    expect(result.errors).toEqual([]);
    expect(result.references).toEqual([
      expect.objectContaining({
        document: "enum.rooms",
        path: "enum.rooms.Heizraum",
      }),
    ]);
  });

  it("reports an enum read error and still returns the other results", async () => {
    const io: OptionReferenceIO = {
      instances: [],
      readConfig: async () => null,
      readTemplates: async () => [],
      readEnums: async () => {
        throw new Error("enum socket lost");
      },
    };
    const result = await findOptionReferences([OLD], io);
    expect(result.errors).toEqual([expect.stringContaining("enum socket lost")]);
  });

  it("reports a document read error and still searches the rest", async () => {
    const io: OptionReferenceIO = {
      instances: ["ihome.0"],
      readConfig: async (_instance, document) => {
        if (document === "logicList") throw new Error("denied");
        return null;
      },
      readTemplates: async () => [],
    };
    const result = await findOptionReferences([OLD], io);
    expect(result.errors).toEqual([expect.stringContaining("logicList")]);
  });

  it("reports a template read error", async () => {
    const io: OptionReferenceIO = {
      instances: [],
      readConfig: async () => null,
      readTemplates: async () => {
        throw new Error("no file access");
      },
    };
    const result = await findOptionReferences([OLD], io);
    expect(result.errors).toEqual([expect.stringContaining("no file access")]);
  });
});
