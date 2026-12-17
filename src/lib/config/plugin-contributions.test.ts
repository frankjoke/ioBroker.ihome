import { describe, expect, it } from "vitest";
import type { FormulaTemplate, FunctionTemplate } from "#lib/types/device.ts";
import type { Template } from "#lib/types/display.ts";
import type { TemplateBundle } from "#lib/types/templates.ts";
import { BUILTIN_TEMPLATES } from "#logic/templates.ts";
import catalog from "../../../static/plugins/external-access.json";
import pvCatalog from "../../../static/plugins/pvforecast.json";
import { logicTemplateProblem } from "./logic-templates";
import { functionTemplateProblem } from "./functions";
import { BUILTIN_PLUGINS } from "../../../adapter/plugin-ops";
import {
  contributionKey,
  readPluginContributions,
} from "./plugin-contributions";
import { visualTemplateProblem } from "./visual-templates";

const tile = {
  id: "pair",
  name: "Pair",
  type: "Custom",
  features: [],
  slots: [],
} as unknown as Template;
const bundle = {
  id: "b",
  name: "Bundle",
  device: { type: "Custom", features: [], slots: [] },
} as unknown as TemplateBundle;
const logic = BUILTIN_TEMPLATES[0];
const formula = {
  id: "f",
  name: "Formula",
  expr: "1 + 1",
} as FormulaTemplate;
const fn = {
  id: "fn",
  name: "Function",
  mode: "statements",
  code: "x",
} as FunctionTemplate;
const snippet = { id: "s", name: "Snippet", code: "x" };

describe("contributionKey", () => {
  it("is stable and includes plugin, kind and item", () => {
    expect(contributionKey("external-access", "tiles", "opencode-pair")).toBe(
      "plugin:external-access:tiles:opencode-pair",
    );
  });
});

describe("readPluginContributions", () => {
  it("sources every kind with its plugin", () => {
    const set = readPluginContributions({
      plugins: [
        {
          id: "ext",
          name: "Ext",
          enabled: true,
          contributions: {
            tiles: [tile],
            bundles: [bundle],
            logic: [logic],
            formulas: [formula],
            functions: [fn],
            snippets: [snippet],
          },
        },
        {
          id: "off",
          name: "Off",
          enabled: false,
          contributions: { snippets: [snippet] },
        },
      ],
    });
    expect(set.tiles).toHaveLength(1);
    expect(set.tiles[0].key).toBe("plugin:ext:tiles:pair");
    expect(set.tiles[0].plugin).toEqual({
      id: "ext",
      name: "Ext",
      enabled: true,
    });
    expect(set.bundles[0].value).toBe(bundle);
    expect(set.logic[0].value).toBe(logic);
    expect(set.formulas[0].value).toBe(formula);
    expect(set.functions[0].value).toBe(fn);
    expect(set.snippets[0].value).toBe(snippet);
    expect(set.snippets.some((entry) => entry.plugin.id === "off")).toBe(true);
    expect(set.problems).toEqual([]);
  });

  it("pre-binds a contributed tile's slots to its plugin's owned items", () => {
    const ownedTile = {
      id: "plug-tile",
      name: "Plug tile",
      type: "Custom",
      roles: ["level", "level_state2"],
      features: [],
      slots: [
        { kind: "level", source: "level", label: "TestVariable" },
        { kind: "enum", source: "level_state2", label: "TestLogic" },
        { kind: "value", source: "other", label: "Else" },
      ],
    } as unknown as Template;
    const set = readPluginContributions({
      plugins: [
        {
          id: "plug",
          name: "Plug",
          enabled: true,
          owned: {
            states: [
              { id: "ihome.0.Variables.TestState", name: "TestVariable" },
            ],
            logics: [{ id: "ihome.0.Logic.TestLogic", name: "TestLogic" }],
          },
          contributions: { tiles: [ownedTile] },
        },
      ],
    });
    expect(set.problems).toEqual([]);
    expect(set.tiles[0].value.slots?.map((slot) => slot.origin)).toEqual([
      "ihome.0.Variables.TestState",
      "ihome.0.Logic.TestLogic",
      undefined,
    ]);
  });

  it("hides an invalid item and keeps its siblings", () => {
    const set = readPluginContributions({
      plugins: [
        {
          id: "bad",
          name: "Bad",
          enabled: true,
          contributions: {
            tiles: [{ ...tile, type: "Nope" }],
            snippets: [snippet],
          },
        },
      ],
    });
    expect(set.tiles).toEqual([]);
    expect(set.snippets).toHaveLength(1);
    expect(set.problems[0]).toMatch(/Bad.*tile.*type/i);
  });

  it("rejects invalid logic, bundle, formula, function and snippet items", () => {
    const set = readPluginContributions({
      plugins: [
        {
          id: "bad",
          name: "Bad",
          enabled: true,
          contributions: {
            bundles: [{ id: "b", name: "B" }],
            logic: [{ id: "l", name: "L" }],
            formulas: [{ id: "f", name: "F" }],
            functions: [{ id: "fn", name: "Fn" }],
            snippets: [{ id: "s", name: "S" }],
          },
        },
      ],
    });
    expect(set.bundles).toEqual([]);
    expect(set.logic).toEqual([]);
    expect(set.formulas).toEqual([]);
    expect(set.functions).toEqual([]);
    expect(set.snippets).toEqual([]);
    expect(set.problems.length).toBe(5);
  });

  it("keeps a plugin problem as a message", () => {
    const set = readPluginContributions({
      plugins: [
        {
          id: "broken",
          name: "Broken",
          enabled: true,
          contributions: {},
          problem: "plugins/broken/plugin.json is missing.",
        },
      ],
    });
    expect(set.problems[0]).toContain("plugin.json is missing");
  });

  it("ships the OpenCode pairing tile and snippet in the catalog", () => {
    const plugin = (catalog as { plugin: Record<string, any> }).plugin;
    expect(plugin.version).toBe("1.3.0");
    const contributions = plugin.contributions as {
      tiles: any[];
      snippets: any[];
    };
    expect(contributions.tiles).toHaveLength(1);
    expect(contributions.snippets).toHaveLength(1);
    const tile = contributions.tiles[0];
    expect(visualTemplateProblem(tile, [], tile.id)).toBeNull();
    const html = tile.slots[0].options.html as string;
    expect(html).toContain("services.list");
    expect(html).toContain("site.pair");
    expect(html).toContain("execCommand");
    expect(html).not.toContain("window.open");
    expect(contributions.snippets[0].code).toContain(
      'sendTo("{{namespace}}", "plugin"',
    );
  });

  it("ships a valid PV forecast tile, hourly logic and snippets", () => {
    const plugin = (pvCatalog as { plugin: Record<string, any> }).plugin;
    expect(plugin.id).toBe("pvforecast");
    const contributions = plugin.contributions as {
      tiles: any[];
      logic: any[];
      snippets: any[];
    };
    expect(contributions.tiles).toHaveLength(1);
    const tile = contributions.tiles[0];
    expect(visualTemplateProblem(tile, [], tile.id)).toBeNull();
    const html = tile.slots[0].options.html as string;
    expect(html).toContain("pvforecast.json");
    expect(html).toContain('action: "total"');
    expect(html).toContain('action: "peak"');
    expect(html).toContain('id="age"');
    expect(html).toContain('id="total"');
    expect(html).toContain('id="peak"');
    expect(html).toContain("setAge(doc.generatedAt)");

    expect(contributions.logic).toHaveLength(1);
    expect(logicTemplateProblem(contributions.logic[0], [], [])).toBeNull();
    expect(contributions.logic[0].logic.expr.code).toContain('action: "fetch"');
    expect(contributions.snippets).toHaveLength(2);
    expect(contributions.snippets[0].code).toContain('ihome.call("pvforecast"');
    expect(contributions.snippets[1].code).toContain(
      'call("pvforecast", { action: "fetch" }',
    );
  });

  it("ships a valid Telegram notification template and TelegramSend function", () => {
    const telegram = BUILTIN_PLUGINS.find((plugin) => plugin.id === "telegram");
    expect(telegram?.contributions?.logic).toHaveLength(1);
    expect(telegram?.contributions?.functions).toHaveLength(1);
    const set = readPluginContributions({
      plugins: [
        {
          id: "telegram",
          name: "Telegram",
          enabled: true,
          contributions: telegram!.contributions,
        },
      ],
    });
    expect(set.problems).toEqual([]);
    expect(set.logic).toHaveLength(1);
    expect(set.functions).toHaveLength(1);
    expect(
      logicTemplateProblem(set.logic[0].value as any, [], []),
    ).toBeNull();
    expect(
      functionTemplateProblem(set.functions[0].value as any),
    ).toBeNull();
    expect((set.functions[0].value as any).callable).toBe(true);
    expect((set.functions[0].value as any).name).toBe("TelegramSend");
  });

  it("does not throw on a malformed reply", () => {
    expect(readPluginContributions(null).tiles).toEqual([]);
    expect(readPluginContributions({ plugins: "nope" }).problems).not.toEqual(
      [],
    );
    expect(
      readPluginContributions({ plugins: [{ id: 1, contributions: 2 }] })
        .problems,
    ).not.toEqual([]);
  });
});
