import { describe, expect, it } from "vitest";
import { BUILTIN_FUNCTIONS } from "./function-presets";
import {
  codeTemplateChoices,
  libraryChoices,
  snippetChoices,
} from "./snippets";

describe("codeTemplateChoices", () => {
  it("adds built-in formulas to expression choices, never to statements", () => {
    const expr = codeTemplateChoices([], "expression");
    expect(expr.some((entry) => entry.id.startsWith("formula-seed-"))).toBe(
      true,
    );
    expect(
      codeTemplateChoices([], "statements").some((entry) =>
        entry.id.startsWith("formula-"),
      ),
    ).toBe(false);
  });
});

describe("libraryChoices", () => {
  const callable = {
    id: "u-fn",
    name: "Callable",
    mode: "statements" as const,
    code: "return 1",
    callable: true,
    params: [] as string[],
  };
  const snippet = {
    id: "u-snip",
    name: "Snippet",
    mode: "expression" as const,
    code: "1 + 1",
  };

  it("lists callables only when functions are allowed, regardless of mode", () => {
    expect(
      libraryChoices([callable], "expression", [], [], false).some(
        (entry) => entry.id === "u-fn",
      ),
    ).toBe(false);
    expect(
      libraryChoices([callable], "expression", [], [], true).some(
        (entry) => entry.id === "u-fn",
      ),
    ).toBe(true);
  });

  it("keeps snippets filtered by the field mode", () => {
    expect(
      libraryChoices([snippet], "statements", [], [], true).some(
        (entry) => entry.id === "u-snip",
      ),
    ).toBe(false);
    expect(
      libraryChoices([snippet], "expression", [], [], true).some(
        (entry) => entry.id === "u-snip",
      ),
    ).toBe(true);
  });
});

describe("libraryChoices dedupe", () => {
  it("keeps a migrated formula snippet instead of the identical built-in", () => {
    const code = 'sum({ feature: "power" })';
    const migrated = {
      id: "formula-seed-sum-power",
      name: "Sum of active power",
      mode: "expression" as const,
      code,
    };
    const choices = libraryChoices([migrated], "expression");
    expect(choices.filter((entry) => entry.code === code)).toHaveLength(1);
    expect(choices.find((entry) => entry.code === code)?.id).toBe(
      "formula-seed-sum-power",
    );
  });
});

describe("plugin code templates", () => {
  const plugin = { id: "ext", name: "Ext", enabled: true };
  const fn = {
    id: "fn",
    name: "Fn",
    mode: "statements" as const,
    code: "x",
  };
  const formula = { id: "f", name: "F", expr: "1 + 1" };

  it("adds plugin functions to statements with a composite key and label", () => {
    const choices = codeTemplateChoices(
      [],
      "statements",
      [{ key: "plugin:ext:functions:fn", plugin, value: fn }],
      [],
    );
    expect(choices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "plugin:ext:functions:fn",
          name: expect.stringContaining("Ext"),
          callName: "Fn",
          code: "x",
        }),
      ]),
    );
  });

  it("adds plugin formulas to expressions only", () => {
    const source = [{ key: "plugin:ext:formulas:f", plugin, value: formula }];
    const expressions = codeTemplateChoices([], "expression", [], source);
    expect(expressions.some((entry) => entry.id === source[0].key)).toBe(true);
    expect(
      codeTemplateChoices([], "statements", [], source).some((entry) =>
        entry.id.startsWith("plugin:ext:formulas:"),
      ),
    ).toBe(false);
  });
});

describe("snippetChoices", () => {
  it("filters by mode and puts built-ins first", () => {
    const user = [
      {
        id: "u-expr",
        name: "U expr",
        mode: "expression" as const,
        code: "1 + 1",
      },
      {
        id: "u-stmt",
        name: "U stmt",
        mode: "statements" as const,
        code: 'set("x", 1)',
      },
    ];
    expect(
      snippetChoices(user, "expression").every(
        (entry) => entry.mode === "expression",
      ),
    ).toBe(true);
    expect(snippetChoices(user, "statements").map((entry) => entry.id)).toEqual(
      [
        ...BUILTIN_FUNCTIONS.filter((entry) => entry.mode === "statements").map(
          (entry) => entry.id,
        ),
        "u-stmt",
      ],
    );
    expect(snippetChoices(user, "both")).toHaveLength(
      BUILTIN_FUNCTIONS.length + 2,
    );
    expect(snippetChoices(user, "both")[0].id).toBe(BUILTIN_FUNCTIONS[0].id);
  });

  it("offers the side-effect snippets to action expressions", () => {
    const ids = snippetChoices([], "expression").map((entry) => entry.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "log-expr",
        "message-expr",
        "push-private-expr",
        "push-visible-expr",
      ]),
    );
  });
});
