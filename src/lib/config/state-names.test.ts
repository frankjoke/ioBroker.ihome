import { describe, expect, it } from "vitest";
import {
  alexaDisabledAfterInput,
  iotLanguageOf,
  variableNameProblem,
} from "#lib/config/state-names.ts";

const objects = new Map<string, any>([
  [
    "ihome.0.Variables.Mode",
    {
      type: "state",
      common: {
        custom: { ihome: { version: 1, variableName: "Kueche" } },
      },
    },
  ],
  [
    "ihome.0.Variables.Other",
    {
      type: "state",
      common: {
        custom: { ihome: { version: 1, variableName: "Fluter" } },
      },
    },
  ],
]);

describe("variableNameProblem", () => {
  it("allows an empty name and a valid unique name", () => {
    expect(variableNameProblem("", "ihome.0.Variables.Mode", objects)).toBeNull();
    expect(
      variableNameProblem("NewName", "ihome.0.Variables.Mode", objects),
    ).toBeNull();
  });

  it("rejects invalid characters, reserved names and duplicates", () => {
    expect(
      variableNameProblem("bad name", "ihome.0.Variables.Mode", objects),
    ).toMatch(/only use/i);
    expect(variableNameProblem("get", "ihome.0.Variables.Mode", objects)).toMatch(
      /reserved/i,
    );
    expect(
      variableNameProblem("fluter", "ihome.0.Variables.Mode", objects),
    ).toMatch(/already used/i);
  });

  it("allows the state's own existing name", () => {
    expect(
      variableNameProblem("Kueche", "ihome.0.Variables.Mode", objects),
    ).toBeNull();
  });

  it("can ignore a source state when moving a name to another state", () => {
    expect(
      variableNameProblem(
        "Kueche",
        "ihome.0.Variables.Other",
        objects,
        "ihome.0.Variables.Mode",
      ),
    ).toBeNull();
  });
});

describe("alexaDisabledAfterInput", () => {
  it("re-enables Alexa when a non-empty name is typed", () => {
    expect(alexaDisabledAfterInput(true, "Fluter")).toBe(false);
    expect(alexaDisabledAfterInput(true, " ")).toBe(true);
    expect(alexaDisabledAfterInput(false, "Fluter")).toBe(false);
  });
});

describe("iotLanguageOf", () => {
  it("reads the iot adapter language and falls back to de", () => {
    expect(
      iotLanguageOf(
        new Map([
          [
            "system.adapter.iot.0",
            { native: { language: "en" } },
          ],
        ]),
      ),
    ).toBe("en");
    expect(iotLanguageOf(new Map())).toBe("de");
    expect(
      iotLanguageOf(new Map([["system.adapter.iot.0", { native: {} }]])),
    ).toBe("de");
  });
});
