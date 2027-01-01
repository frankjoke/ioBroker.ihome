import { describe, expect, it } from "vitest";
import {
  IOT_CUSTOM_KEY,
  reservedVariableName,
  smartNameDisabled,
  smartNameLanguageName,
  smartNameOf,
  variableNameOf,
  withSmartNameDisabled,
  withSmartNameLanguage,
  withSmartNameRemoved,
  withSmartNameValue,
  withVariableName,
  validVariableName,
} from "./state-names";

describe("variable name validation", () => {
  it("requires one alphanumeric word and rejects reserved names", () => {
    expect(validVariableName("Mode_1")).toBe(true);
    expect(validVariableName("_")).toBe(false);
    expect(validVariableName("bad name")).toBe(false);
    expect(reservedVariableName("Get")).toBe(true);
    expect(reservedVariableName("active")).toBe(true);
    expect(reservedVariableName("isOnline")).toBe(true);
    expect(reservedVariableName("Mode")).toBe(false);
  });
});

describe("variableName metadata", () => {
  it("reads a variableName from common.custom.ihome", () => {
    expect(
      variableNameOf({
        common: { custom: { ihome: { version: 1, variableName: "Kueche" } } },
      }),
    ).toBe("Kueche");
    expect(variableNameOf({ common: {} })).toBe("");
    expect(variableNameOf(null)).toBe("");
  });

  it("writes variableName while preserving override fields", () => {
    expect(
      withVariableName(
        { ihome: { version: 1, updatedAt: 4, overrides: [{ id: "o" }] } },
        "Fluter",
      ).ihome,
    ).toMatchObject({
      version: 1,
      updatedAt: 4,
      overrides: [{ id: "o" }],
      variableName: "Fluter",
    });
  });

  it("removes variableName and drops the entry when nothing remains", () => {
    expect(
      withVariableName({ ihome: { version: 1, updatedAt: 4 } }, undefined),
    ).toEqual({});
    expect(withVariableName({ ihome: { version: 1, variableName: "X" } }, " ")).toEqual({});
    expect(
      withVariableName(
        { ihome: { version: 1, variableName: "X", overrides: [{ id: "o" }] } },
        "",
      ).ihome,
    ).toMatchObject({ overrides: [{ id: "o" }] });
  });

  it("preserves unrelated custom keys", () => {
    expect(
      withVariableName(
        { "history.0": { enabled: true }, ihome: { version: 1 } },
        "Name",
      ),
    ).toEqual({
      "history.0": { enabled: true },
      ihome: { version: 1, variableName: "Name" },
    });
  });
});

describe("iot smartName metadata", () => {
  const object = {
    common: {
      custom: {
        "iot.0": {
          smartName: { de: "Küche", smartType: "LIGHT", byON: "75" },
          keep: 1,
        },
      },
    },
  };

  it("reads language name and disabled state", () => {
    const smart = smartNameOf(object);
    expect(smartNameLanguageName(smart, "de")).toBe("Küche");
    expect(smartNameLanguageName(smart, "en")).toBe("");
    expect(smartNameDisabled(smart)).toBe(false);
    expect(smartNameDisabled(false)).toBe(true);
    expect(smartNameOf({ common: { custom: { "iot.0": { smartName: false } } } })).toBe(false);
    expect(smartNameOf({ common: {} })).toBeUndefined();
  });

  it("edits one language and preserves other languages and metadata", () => {
    expect(
      withSmartNameLanguage(object.common.custom, IOT_CUSTOM_KEY, "de", "Küche2")[
        "iot.0"
      ],
    ).toMatchObject({
      smartName: { de: "Küche2", smartType: "LIGHT", byON: "75" },
      keep: 1,
    });
  });

  it("clears only one language and removes smartName when it becomes empty", () => {
    expect(
      withSmartNameLanguage(
        { "iot.0": { smartName: { de: "X", en: "Y" }, keep: 1 } },
        "iot.0",
        "de",
        "",
      )["iot.0"],
    ).toEqual({ smartName: { en: "Y" }, keep: 1 });
    expect(
      withSmartNameLanguage(
        { "iot.0": { smartName: { de: "X" }, keep: 1 } },
        "iot.0",
        "de",
        "",
      )["iot.0"],
    ).toEqual({ keep: 1 });
  });

  it("reads and migrates a legacy string smartName", () => {
    expect(smartNameLanguageName("Flur", "de")).toBe("Flur");
    expect(
      withSmartNameLanguage(
        { "iot.0": { smartName: "Flur", keep: 1 } },
        IOT_CUSTOM_KEY,
        "de",
        "Fluter",
      )["iot.0"],
    ).toEqual({ smartName: { de: "Fluter" }, keep: 1 });
    expect(
      withSmartNameLanguage(
        { "iot.0": { smartName: "Flur" } },
        IOT_CUSTOM_KEY,
        "de",
        "",
      ),
    ).toEqual({});
  });

  it("sets and removes the whole smartName entry preserving other keys", () => {
    const entry = { de: "Küche", en: "Kitchen", smartType: "LIGHT", byON: "75" };
    const next = withSmartNameValue(
      { "history.0": { enabled: true }, "iot.0": { keep: 1 } },
      IOT_CUSTOM_KEY,
      entry,
    );
    expect(next).toEqual({
      "history.0": { enabled: true },
      "iot.0": { smartName: entry, keep: 1 },
    });
    expect(
      withSmartNameRemoved(
        { "iot.0": { smartName: entry, keep: 1 } },
        IOT_CUSTOM_KEY,
      ),
    ).toEqual({ "iot.0": { keep: 1 } });
    expect(
      withSmartNameRemoved({ "iot.0": { smartName: entry } }, IOT_CUSTOM_KEY),
    ).toEqual({});
  });

  it("toggles disabled without dropping other iot keys", () => {
    expect(
      withSmartNameDisabled(object.common.custom, IOT_CUSTOM_KEY, true)["iot.0"],
    ).toMatchObject({ smartName: false, keep: 1 });
    expect(
      withSmartNameDisabled(
        { "iot.0": { smartName: false, keep: 1 } },
        IOT_CUSTOM_KEY,
        false,
      )["iot.0"],
    ).toMatchObject({ smartName: {}, keep: 1 });
  });
});
