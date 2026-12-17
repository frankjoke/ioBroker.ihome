import { describe, expect, it } from "vitest";
import type { AdapterPlugin } from "./plugin-ops";
import { pluginFunctionSignature, collectPluginFunctions } from "./plugin-functions";

function plugin(
  id: string,
  enabled: boolean,
  functions: Record<string, unknown>[],
): AdapterPlugin {
  return {
    id,
    name: id,
    enabled,
    builtin: false,
    timeoutMs: 5000,
    debug: false,
    contributions: { functions: functions as any },
  };
}

const callable = (name: string, code = "return 1") => ({
  id: name.toLowerCase(),
  name,
  mode: "statements",
  code,
  callable: true,
  params: ["text"],
});

describe("collectPluginFunctions", () => {
  it("collects enabled callable plugin functions with their definitions", () => {
    const result = collectPluginFunctions([
      plugin("a", true, [
        callable("SendA"),
        { id: "snippet", name: "Snippet", mode: "statements", code: "x" },
      ]),
      plugin("b", false, [callable("Hidden")]),
    ]);
    expect(result).toEqual([
      {
        id: "plugin:a:senda",
        name: "SendA",
        mode: "statements",
        code: "return 1",
        callable: true,
        params: ["text"],
      },
    ]);
    expect(result.map((entry) => entry.name)).toEqual(["SendA"]);
  });

  it("skips conflicts with user functions and earlier plugins", () => {
    const warnings: string[] = [];
    const result = collectPluginFunctions(
      [
        plugin("a", true, [callable("Taken"), callable("Shared")]),
        plugin("b", true, [callable("Shared"), callable("Free")]),
      ],
      ["Taken"],
      (message) => warnings.push(message),
    );
    expect(result.map((entry) => entry.name)).toEqual(["Shared", "Free"]);
    expect(warnings.join("\n")).toContain("Taken");
    expect(warnings.join("\n")).toContain("Shared");
  });

  it("skips invalid callable definitions and reports them", () => {
    const warnings: string[] = [];
    const result = collectPluginFunctions(
      [
        plugin("a", true, [
          { id: "bad-mode", name: "BadMode", mode: "weird", code: "x", callable: true },
          { id: "no-code", name: "NoCode", mode: "statements", code: " ", callable: true },
          { id: "bad-param", name: "BadParam", mode: "statements", code: "x", callable: true, params: ["a-b"] },
        ]),
      ],
      [],
      (message) => warnings.push(message),
    );
    expect(result).toEqual([]);
    expect(warnings.length).toBe(3);
  });

  it("builds a stable signature that changes when functions change", () => {
    const first = [plugin("a", true, [callable("SendA")])];
    expect(pluginFunctionSignature(first)).toBe(
      pluginFunctionSignature([plugin("a", true, [callable("SendA")])]),
    );
    expect(pluginFunctionSignature(first)).not.toBe(
      pluginFunctionSignature([plugin("a", true, [callable("SendA", "return 2")])]),
    );
    expect(pluginFunctionSignature(first)).not.toBe(
      pluginFunctionSignature([plugin("a", false, [callable("SendA")])]),
    );
  });
});
