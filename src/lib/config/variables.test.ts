import { describe, it, expect } from "vitest";
import {
  buildStateId,
  convertValue,
  isIhomeNamespace,
  nameTaken,
  reservedName,
  resolveVariable,
  splitStateId,
  validName,
  validStateId,
  variablesFromObjects,
  variableLocals,
  variableMatches,
  variableNameFor,
  type GlobalVariable,
} from "#lib/config/variables.ts";

describe("buildStateId", () => {
  it("joins a namespace and a relative path", () => {
    expect(buildStateId("ihome.0", "Variables.houseMode")).toBe(
      "ihome.0.Variables.houseMode",
    );
    expect(buildStateId(" 0_userdata.0 ", ".myVar.")).toBe(
      "0_userdata.0.myVar",
    );
  });
  it("returns empty for an incomplete pair", () => {
    expect(buildStateId("", "Variables.x")).toBe("");
    expect(buildStateId("ihome.0", "  ")).toBe("");
  });
});

describe("splitStateId", () => {
  it("splits at the adapter instance", () => {
    expect(splitStateId("ihome.0.Variables.houseMode")).toEqual({
      namespace: "ihome.0",
      relative: "Variables.houseMode",
    });
    expect(splitStateId("0_userdata.0.energy.price")).toEqual({
      namespace: "0_userdata.0",
      relative: "energy.price",
    });
  });
  it("returns empty for a too-short id", () => {
    expect(splitStateId("ihome.0")).toEqual({ namespace: "", relative: "" });
  });
});

describe("validStateId", () => {
  it("accepts adapter.instance.path", () => {
    expect(validStateId("ihome.0.Variables.x")).toBe(true);
    expect(validStateId("0_userdata.0.myVar")).toBe(true);
  });
  it("rejects blank parts and whitespace", () => {
    expect(validStateId("ihome.0")).toBe(false);
    expect(validStateId("ihome.0..x")).toBe(false);
    expect(validStateId("ihome.0.my var")).toBe(false);
  });
});

describe("convertValue", () => {
  it("parses numbers and booleans", () => {
    expect(convertValue(" 21.5 ", "number")).toEqual({ value: 21.5 });
    expect(convertValue("true", "boolean")).toEqual({ value: true });
    expect(convertValue("off", "boolean")).toEqual({ value: false });
  });
  it("keeps strings as written", () => {
    expect(convertValue(" true ", "string")).toEqual({ value: " true " });
  });
  it("reports bad input without throwing", () => {
    expect(convertValue("", "number").error).toBeTruthy();
    expect(convertValue("abc", "number").error).toBeTruthy();
    expect(convertValue("maybe", "boolean").error).toBeTruthy();
  });
});

describe("isIhomeNamespace", () => {
  it("recognises iHome instances only", () => {
    expect(isIhomeNamespace("ihome.0")).toBe(true);
    expect(isIhomeNamespace(" ihome.12 ")).toBe(true);
    expect(isIhomeNamespace("0_userdata.0")).toBe(false);
    expect(isIhomeNamespace("ihome")).toBe(false);
    expect(isIhomeNamespace("ihomes.0")).toBe(false);
  });
});

describe("validName", () => {
  it("accepts only one-word names of letters, digits and underscores", () => {
    expect(validName("Outside_temp")).toBe(true);
    expect(validName("_")).toBe(false);
    expect(validName("")).toBe(false);
    expect(validName("my.name")).toBe(false);
    expect(validName("my name")).toBe(false);
    expect(validName("my-name")).toBe(false);
  });
});

describe("reservedName", () => {
  it("refuses the expression helpers, keywords and the tile's active", () => {
    expect(reservedName("sum")).toBe(true);
    expect(reservedName("Get")).toBe(true);
    expect(reservedName("active")).toBe(true);
    expect(reservedName("return")).toBe(true);
    expect(reservedName("gas_price")).toBe(false);
  });
});

describe("nameTaken", () => {
  const list: GlobalVariable[] = [
    { id: "a", name: "Outside_temp", type: "number" },
    { id: "b", name: "mode", type: "string" },
  ];
  it("is case-insensitive and skips the entry being edited", () => {
    expect(nameTaken(list, "outside_TEMP")).toBe(true);
    expect(nameTaken(list, "outside_temp", "a")).toBe(false);
    expect(nameTaken(list, "fresh_name")).toBe(false);
  });
});

describe("resolveVariable", () => {
  const list = [
    {
      id: "a",
      name: "Outside_temp",
      type: "number",
      stateId: "ihome.0.Variables.outsideTemp",
    },
    { id: "d", name: "no_state", type: "mixed" },
  ];
  it("resolves a bare name to the state behind it", () => {
    expect(resolveVariable("Outside_temp", list)).toEqual({
      stateId: "ihome.0.Variables.outsideTemp",
    });
  });
  it("never treats a dotted id as a variable", () => {
    expect(resolveVariable("ihome.0.Variables.outsideTemp", list)).toBeNull();
    expect(resolveVariable("Outside_temp", list)).not.toBeNull();
  });
  it("returns null for unknown and stateless entries", () => {
    expect(resolveVariable("nothing", list)).toBeNull();
    expect(resolveVariable("no_state", list)).toBeNull();
    expect(resolveVariable("", list)).toBeNull();
  });
});

describe("derived variables from state objects", () => {
  const objects = new Map<string, any>([
    [
      "ihome.0.Variables.Mode",
      {
        type: "state",
        common: {
          type: "string",
          unit: "x",
          role: "state",
          custom: { ihome: { version: 1, variableName: "ModeName" } },
        },
      },
    ],
    [
      "zigbee.0.lamp.state",
      {
        type: "state",
        common: {
          type: "boolean",
          custom: { "iot.0": { smartName: { de: "Lampe" } } },
        },
      },
    ],
  ]);

  it("derives variables from object custom.ihome.variableName", () => {
    expect(variablesFromObjects(objects)).toMatchObject([
      {
        id: "ihome.0.Variables.Mode",
        name: "ModeName",
        stateId: "ihome.0.Variables.Mode",
        type: "string",
        unit: "x",
        role: "state",
      },
    ]);
  });

});

describe("variableNameFor", () => {
  const list = [
    {
      id: "a",
      name: "outsideTemp",
      type: "number",
      stateId: "ihome.0.Variables.outsideTemp",
    },
  ];
  it("shows the name for a stored state id", () => {
    expect(variableNameFor("ihome.0.Variables.outsideTemp", list)).toBe(
      "outsideTemp",
    );
  });
  it("keeps a name, a foreign id and an empty ref as written", () => {
    expect(variableNameFor("outsideTemp", list)).toBe("outsideTemp");
    expect(variableNameFor("alias.0.Temp", list)).toBe("alias.0.Temp");
    expect(variableNameFor("", list)).toBe("");
  });
});

describe("variableLocals", () => {
  it("gives state variables their live value and ignores legacy constants", () => {
    const locals = variableLocals(
      [
        {
          id: "a",
          name: "gas_price",
          kind: "constant",
          type: "number",
          value: "0.35",
        } as unknown as GlobalVariable,
        {
          id: "b",
          name: "Outside_temp",
          type: "number",
          stateId: "ihome.0.Variables.outsideTemp",
        },
      ],
      (id) => (id === "ihome.0.Variables.outsideTemp" ? 21.5 : undefined),
    );
    expect(locals).toEqual([{ key: "Outside_temp", value: 21.5 }]);
  });
});

describe("variableMatches", () => {
  const v = {
    id: "v",
    name: "alias",
    kind: "state",
    type: "number",
    stateId: "alias.0.Hum",
  } as GlobalVariable;

  it("matches the state object's broker name", () => {
    expect(
      variableMatches(v, { common: { name: "Kitchen humidity" } }, "kitchen"),
    ).toBe(true);
    expect(
      variableMatches(v, { common: { name: "Kitchen humidity" } }, "nope"),
    ).toBe(false);
  });

  it("matches the variable's own text and the unit", () => {
    expect(variableMatches(v, undefined, "alias.0")).toBe(true);
    expect(variableMatches(v, undefined, "ALIAS")).toBe(true);
    expect(variableMatches(v, { common: { unit: "°C" } }, "°c")).toBe(true);
    expect(variableMatches(v, undefined, "")).toBe(true);
  });

  it("does not search a legacy constant value", () => {
    const c = {
      id: "c",
      name: "gas_price",
      type: "number",
      value: "0.35",
    } as unknown as GlobalVariable;
    expect(variableMatches(c, undefined, "0.35")).toBe(false);
    expect(variableMatches(c, undefined, "gas")).toBe(true);
  });
});

