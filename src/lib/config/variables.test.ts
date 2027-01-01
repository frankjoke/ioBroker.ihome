import { describe, it, expect } from "vitest";
import {
  buildStateId,
  convertValue,
  initialValue,
  isIhomeNamespace,
  migrateVariables,
  nameTaken,
  namespaceOptions,
  relativeIdFor,
  reservedName,
  resolveVariable,
  restrictName,
  splitStateId,
  validName,
  validStateId,
  mergeVariableView,
  variablesFromObjects,
  variableLocals,
  variableMatches,
  variableNameFor,
  variableStateSpec,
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

describe("initialValue", () => {
  it("gives a new state a usable value", () => {
    expect(initialValue("number")).toBe(0);
    expect(initialValue("boolean")).toBe(false);
    expect(initialValue("string")).toBe("");
    expect(initialValue("multistate")).toBe(0);
    expect(initialValue("json")).toBe("{}");
    expect(initialValue("mixed")).toBeNull();
    expect(initialValue("object")).toEqual({});
    expect(initialValue("array")).toEqual([]);
  });
});

describe("variableStateSpec", () => {
  const variable = (over: Partial<GlobalVariable>): GlobalVariable => ({
    id: "v",
    name: "Mode",
    type: "string",
    stateId: "ihome.0.Variables.Mode",
    ...over,
  });

  it("writes multistate labels and a numeric default", () => {
    const spec = variableStateSpec(
      variable({
        type: "multistate",
        states: { "0": "Off", "1": "On", "": "ignored" },
      }),
    );
    expect(spec).toMatchObject({
      id: "ihome.0.Variables.Mode",
      common: {
        type: "number",
        role: "state",
        def: 0,
        states: { "0": "Off", "1": "On" },
      },
      initial: 0,
    });
  });

  it("maps json to a JSON string state", () => {
    expect(variableStateSpec(variable({ type: "json" }))).toMatchObject({
      common: { type: "string", role: "json", def: "{}" },
      initial: "{}",
    });
  });

  it("keeps only the common keys when updating an existing state", () => {
    const spec = variableStateSpec(
      variable({ type: "multistate", states: { "0": "Off" }, unit: "x" }),
      false,
    );
    expect(spec).toMatchObject({
      common: { type: "number", unit: "x", states: { "0": "Off" } },
    });
    expect(spec).not.toHaveProperty("initial");
    expect(spec?.common).not.toHaveProperty("name");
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

describe("relativeIdFor", () => {
  it("pins an iHome instance to its Variables folder", () => {
    expect(relativeIdFor("ihome.0", "myValue")).toBe("Variables.myValue");
    expect(relativeIdFor("ihome.0", "Variables.x")).toBe("Variables.x");
    expect(relativeIdFor("ihome.0", "config.deviceList")).toBe(
      "Variables.config.deviceList",
    );
    expect(relativeIdFor("ihome.0", "  ")).toBe("");
  });
  it("leaves another namespace alone", () => {
    expect(relativeIdFor("0_userdata.0", ".myValue.")).toBe("myValue");
    expect(relativeIdFor("javascript.0", "scriptValue")).toBe("scriptValue");
  });
});

describe("restrictName / validName", () => {
  it("replaces dots and spaces, collapsing runs", () => {
    expect(restrictName("Outside temp")).toBe("Outside_temp");
    expect(restrictName("my.value")).toBe("my_value");
    // Live typing must keep a trailing underscore, so the function does not
    // trim — the migration trims a *persisted* name instead.
    expect(restrictName("  Außentemperatur  ")).toBe("_Au_entemperatur_");
    expect(restrictName("a   b")).toBe("a_b");
  });
  it("prefixes a leading digit so the name is an identifier", () => {
    expect(restrictName("1st")).toBe("v_1st");
    expect(restrictName("2")).toBe("v_2");
  });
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

  it("prefers object variableName over a legacy entry for the same state", () => {
    const legacy: GlobalVariable[] = [
      {
        id: "old",
        name: "Old",
        stateId: "ihome.0.Variables.Mode",
        type: "string",
      },
    ];
    expect(mergeVariableView(objects, legacy)).toEqual([
      expect.objectContaining({
        id: "ihome.0.Variables.Mode",
        name: "ModeName",
      }),
    ]);
  });

  it("keeps legacy entries for unmigrated states and skips name conflicts", () => {
    const legacy: GlobalVariable[] = [
      { id: "a", name: "modename", stateId: "other.0.x", type: "string" },
      { id: "b", name: "Unmigrated", stateId: "other.0.y", type: "number" },
    ];
    expect(
      mergeVariableView(objects, legacy).map((entry) => entry.name),
    ).toEqual(["ModeName", "Unmigrated"]);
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

describe("namespaceOptions", () => {
  it("offers the current namespace, 0_userdata and discovered instances", () => {
    const objects = new Map<string, unknown>([
      ["system.adapter.admin.0", {}],
      ["system.adapter.javascript.2", {}],
      ["system.adapter.javascript", {}],
      ["ihome.0.Variables.x", {}],
    ]);
    expect(namespaceOptions(objects, "ihome.0")).toEqual([
      "0_userdata.0",
      "admin.0",
      "ihome.0",
      "javascript.2",
    ]);
  });
});

describe("migrateVariables", () => {
  it("parses a JSON document and keeps valid entries", () => {
    const lib = migrateVariables(
      JSON.stringify({
        version: 3,
        variables: [
          {
            id: "a",
            name: "OldConst",
            kind: "constant",
            type: "string",
            value: "home",
          },
          { id: "b", kind: "state", stateId: "ihome.0.Variables.x" },
          { name: "no id" },
        ],
      }),
    );
    expect(lib.version).toBe(3);
    expect(lib.variables).toHaveLength(1);
    expect(lib.variables[0]).toMatchObject({
      type: "mixed",
      stateId: "ihome.0.Variables.x",
    });
    expect(lib.variables[0]).not.toHaveProperty("kind");
    expect(lib.variables[0]).not.toHaveProperty("value");
  });
  it("keeps multistate labels and the json type", () => {
    const lib = migrateVariables({
      variables: [
        {
          id: "m",
          name: "Mode",
          kind: "state",
          type: "multistate",
          stateId: "ihome.0.Variables.mode",
          states: { "0": "Off", "1": "On", "": "ignored", "2": 7 },
        },
        {
          id: "j",
          name: "Payload",
          kind: "state",
          type: "json",
          stateId: "ihome.0.Variables.payload",
        },
      ],
    });
    expect(lib.variables[0]).toMatchObject({
      type: "multistate",
      states: { "0": "Off", "1": "On" },
    });
    expect(lib.variables[1].type).toBe("json");
  });
  it("survives junk", () => {
    expect(migrateVariables("not json").variables).toEqual([]);
    expect(migrateVariables(null).variables).toEqual([]);
  });
  it("cleans an older name into a reference and keeps the object settings", () => {
    const lib = migrateVariables({
      variables: [
        {
          id: "a",
          name: " Outside temp ",
          kind: "state",
          type: "number",
          stateId: "ihome.0.Variables.outsideTemp",
          role: "value.temperature",
          enums: ["enum.rooms.Küche", 7],
          min: 0,
          max: 50,
          step: 0.5,
        },
      ],
    });
    expect(lib.variables[0]).toMatchObject({
      name: "Outside_temp",
      role: "value.temperature",
      enums: ["enum.rooms.Küche"],
      min: 0,
      max: 50,
      step: 0.5,
    });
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

describe("variableStateSpec", () => {
  it("builds a boolean state without owning labels", () => {
    expect(
      variableStateSpec({
        id: "1",
        name: "Garden light",
        type: "boolean",
        stateId: "ihome.0.Variables.Garten.light",
        role: "switch",
      }),
    ).toEqual({
      id: "ihome.0.Variables.Garten.light",
      common: {
        name: "Garden light",
        type: "boolean",
        role: "switch",
        read: true,
        write: true,
        unit: "",
        def: false,
      },
      initial: false,
    });
  });

  it("adds unit and limits for a number", () => {
    expect(
      variableStateSpec({
        id: "2",
        name: "Temperature",
        type: "number",
        stateId: "ihome.0.Variables.Garten.temp",
        unit: "°C",
        min: -20,
        max: 60,
        step: 0.5,
      }),
    ).toMatchObject({
      common: {
        type: "number",
        unit: "°C",
        min: -20,
        max: 60,
        step: 0.5,
        def: 0,
      },
    });
  });

  it("falls back to string for an unknown type", () => {
    expect(
      variableStateSpec({
        id: "3",
        name: "Text",
        type: "weird",
        stateId: "ihome.0.Variables.text",
      }),
    ).toMatchObject({ common: { type: "string", role: "value" } });
  });

  it("returns undefined for empty ids", () => {
    expect(
      variableStateSpec({ id: "5", name: "S", type: "string" }),
    ).toBeUndefined();
  });
});

describe("variableStateSpec for an existing state", () => {
  it("keeps the state's name, role and access flags", () => {
    expect(
      variableStateSpec(
        {
          id: "6",
          name: "Local label",
          type: "number",
          stateId: "ihome.0.Variables.temp",
          unit: "°C",
          min: 0,
        },
        false,
      ),
    ).toEqual({
      id: "ihome.0.Variables.temp",
      common: { type: "number", unit: "°C", min: 0 },
    });
  });

  it("updates an explicitly set role", () => {
    expect(
      variableStateSpec(
        {
          id: "7",
          name: "Sensor",
          type: "number",
          stateId: "ihome.0.Variables.temp",
          role: "value.temperature",
        },
        false,
      ),
    ).toMatchObject({ common: { role: "value.temperature" } });
  });
});
