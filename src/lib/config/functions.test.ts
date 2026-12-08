import { describe, expect, it } from "vitest";
import { functionTemplateProblem, migrateFunctionLibrary } from "./functions";

const template = (
  over: Partial<Parameters<typeof functionTemplateProblem>[0]> = {},
) => ({
  id: "t",
  name: "Snippet",
  mode: "expression" as const,
  code: "1 + 1",
  ...over,
});

describe("migrateFunctionLibrary", () => {
  it("reads an object, a JSON string and a state value", () => {
    const lib = { version: 1, updatedAt: 2, functions: [template()] };
    expect(migrateFunctionLibrary(lib).functions).toHaveLength(1);
    expect(migrateFunctionLibrary(JSON.stringify(lib)).functions).toHaveLength(
      1,
    );
    expect(migrateFunctionLibrary({ val: lib }).functions).toHaveLength(1);
  });

  it("drops invalid entries and never throws", () => {
    expect(
      migrateFunctionLibrary({
        functions: [template(), { id: "x" }, null, { code: "1" }],
      }).functions,
    ).toHaveLength(1);
    expect(migrateFunctionLibrary("nope").functions).toEqual([]);
    expect(migrateFunctionLibrary(null).functions).toEqual([]);
  });

  it("preserves callable metadata through migration", () => {
    const lib = migrateFunctionLibrary({
      version: 2,
      functions: [
        {
          id: "cToF",
          name: "C→F",
          mode: "expression",
          code: "v*9/5+32",
          callable: true,
          params: ["v"],
          optional: ["v"],
          defaults: { v: "0" },
        },
      ],
    });
    expect(lib.functions[0]).toMatchObject({
      callable: true,
      params: ["v"],
      optional: ["v"],
      defaults: { v: "0" },
    });
    expect(lib.functions[0]).not.toHaveProperty("useThis");
  });
});

describe("functionTemplateProblem", () => {
  it("validates optional parameters and defaults", () => {
    const base = template({
      callable: true,
      params: ["a", "b"],
      optional: ["b"],
      defaults: { b: "0.8" },
    });
    expect(functionTemplateProblem(base)).toBeNull();
    expect(functionTemplateProblem({ ...base, defaults: { a: "1" } })).toMatch(
      /optional/i,
    );
    expect(functionTemplateProblem({ ...base, optional: ["c"] })).toMatch(
      /parameter list/i,
    );
    expect(
      functionTemplateProblem({ ...base, defaults: { b: "a +" } }),
    ).toMatch(/default/i);
  });

  it("accepts a valid expression and a valid statement", () => {
    expect(functionTemplateProblem(template())).toBeNull();
    expect(
      functionTemplateProblem(
        template({ mode: "statements", code: 'set("x", 1)' }),
      ),
    ).toBeNull();
  });

  it("rejects empty name, empty code and broken code", () => {
    expect(functionTemplateProblem(template({ name: " " }))).toMatch(/name/i);
    expect(functionTemplateProblem(template({ code: " " }))).toMatch(/empty/i);
    expect(functionTemplateProblem(template({ code: "1 +" }))).toMatch(
      /expression failed/i,
    );
    expect(
      functionTemplateProblem(template({ mode: "statements", code: "if (" })),
    ).toMatch(/action code failed/i);
  });

  it("rejects illegal or duplicate parameter names", () => {
    const base = {
      id: "f",
      name: "F",
      mode: "expression" as const,
      code: "1",
      callable: true,
    };
    expect(functionTemplateProblem({ ...base, params: ["a-b"] })).toMatch(
      /parameter/i,
    );
    expect(functionTemplateProblem({ ...base, params: ["x", "x"] })).toMatch(
      /duplicate/i,
    );
    expect(functionTemplateProblem({ ...base, params: [] })).toBeNull();
  });
});
