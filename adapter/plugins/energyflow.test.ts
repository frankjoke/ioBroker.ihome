import { expect, it } from "vitest";
import { parseSettingsSchema } from "../settings-schema";
import type { PluginApi } from "../plugin-api";
import {
  createEnergyFlowPlugin,
  ENERGYFLOW_CONTRIBUTIONS,
  ENERGYFLOW_HELP,
  ENERGYFLOW_SETTINGS_SCHEMA,
} from "./energyflow";

function fakeApi(
  settings: Record<string, unknown>,
  options: {
    variables?: unknown[];
    values?: Record<string, unknown>;
  } = {},
) {
  const reads: string[] = [];
  const values: Record<string, unknown> = {
    "ihome.0.Solar.Power": 1200,
    "ihome.0.Battery.Soc": 55,
    "ihome.0.Grid.Power": -300,
    ...(options.values ?? {}),
  };
  const api = {
    id: "energyflow",
    namespace: "ihome.0",
    config: {},
    settings,
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    state: {
      get: async () => undefined,
      set: async () => {},
      getForeign: async (id: string) => {
        reads.push(id);
        return values[id];
      },
      setForeign: async () => {},
    },
    objects: {
      get: async () => undefined,
      getForeign: async () => undefined,
      list: async () =>
        Object.fromEntries(
          (options.variables ?? []).map((entry: any) => [
            String(entry.stateId),
            {
              type: "state",
              common: {
                name: entry.name,
                type: entry.type ?? "number",
                custom: {
                  ihome: { version: 1, variableName: entry.name },
                },
              },
              native: {},
            },
          ]),
        ),
      set: async () => {},
      setForeign: async () => {},
    },
    network: { list: () => [], get: () => undefined },
    sendTo: async () => undefined,
  } as unknown as PluginApi;
  return { api, reads, values };
}

it("parses the energy flow settings schema", () => {
  const schema = parseSettingsSchema(ENERGYFLOW_SETTINGS_SCHEMA);
  expect(schema?.map((field) => field.name)).toEqual(["cells", "lines"]);
  const cell = (schema?.[0].item as { fields: Array<{ name: string; type: string }> })
    .fields;
  expect(cell.map((field) => field.name)).toContain("row");
  expect(cell.find((field) => field.name === "state")?.type).toBe("state");
  expect(cell.find((field) => field.name === "icon")?.type).toBe("icon");
  expect(cell.find((field) => field.name === "bgColor")?.type).toBe("color");
  const names = cell.map((field) => field.name);
  expect(names.indexOf("bgColor")).toBe(names.indexOf("icon") + 1);
  expect(names.indexOf("borderColor")).toBe(names.indexOf("icon") + 2);
  expect(names.indexOf("borderWidth")).toBe(names.indexOf("borderColor") + 1);
  expect(names.indexOf("state")).toBeGreaterThan(names.indexOf("borderWidth"));
  expect(cell.find((field) => field.name === "borderWidth")).toMatchObject({
    type: "select",
    options: ["0", "1", "2", "3", "4", "5"],
    default: "1",
  });
  expect(cell.find((field) => field.name === "row")?.compact).toBe(true);
  expect(cell.find((field) => field.name === "col")?.compact).toBe(true);
  expect(cell.find((field) => field.name === "label")?.compact).toBeUndefined();
  expect(schema?.[0].slots).toEqual(["row", "col"]);
  const line = (
    schema?.[1].item as {
      fields: Array<{
        name: string;
        type: string;
        optionsFrom?: Record<string, unknown>;
      }>;
    }
  ).fields;
  expect(line.find((field) => field.name === "from")?.type).toBe("select");
  expect(line.find((field) => field.name === "from")?.optionsFrom).toEqual({
    array: "cells",
    fields: ["row", "col"],
    valueField: "id",
    labelField: "label",
    separator: "-",
  });
  expect(line.find((field) => field.name === "to")?.optionsFrom).toEqual({
    array: "cells",
    fields: ["row", "col"],
    valueField: "id",
    labelField: "label",
    separator: "-",
  });
  expect(line.find((field) => field.name === "bidirectional")?.type).toBe(
    "boolean",
  );
  expect(line.find((field) => field.name === "reverse")?.type).toBe("boolean");
  const lineNames = line.map((field) => field.name);
  expect(lineNames.indexOf("reverse")).toBe(
    lineNames.indexOf("bidirectional") + 1,
  );
  expect(lineNames.indexOf("state")).toBe(lineNames.indexOf("from") + 1);
  expect(lineNames.indexOf("to")).toBeGreaterThan(lineNames.indexOf("state"));
  expect(lineNames).not.toContain("fromRow");
  expect(lineNames).not.toContain("toCol");
  expect(line.find((field) => field.name === "dotColor")?.type).toBe("color");
});

it("ships an HTML tile that polls the plugin every 2 seconds", () => {
  const tile = ENERGYFLOW_CONTRIBUTIONS.tiles?.[0];
  expect(tile?.id).toBe("energyflow-grid");
  expect(tile?.name).toBe("Energy flow");
  const slots = tile?.slots as Array<{ kind: string; options: { html: string } }>;
  expect(slots).toHaveLength(1);
  expect(slots[0].kind).toBe("html");
  const html = slots[0].options.html;
  expect(html).toContain('action: "view"');
  expect(html).toContain("POLL_MS = 2000");
  expect(html).toContain("Configure cells under Plugins → Energy flow.");
  expect(html).toContain("repeat(5, 1fr)");
  expect(html).toContain("1fr .45fr 1fr .45fr 1fr");
  expect(html).toContain("parent.getComputedStyle");
  expect(html).toContain("Energy flow plugin not answering");
  expect(html).toContain("MAX_FAILURES = 3");
  expect(html).toContain("failures >= MAX_FAILURES");
  expect(html).not.toContain("prefers-reduced-motion");
  expect(html).toContain("line.dotColor");
  expect(html).toContain('line.dotColor || "var(--primary-color)"');
  expect(html).toContain("opacity: .55");
  expect(html).toContain("animation: flow");
  expect(html).toContain("htmlIconNode");
  expect(html).toContain("iconHtmlDocument");
  expect(html).not.toContain('value.indexOf("<") !== -1) return null');
  expect(html).toContain("cell.borderWidth");
  expect(html).toContain("cell.unit");
  expect(html).toContain("cell.secondaryUnit");
  expect(html).toContain(".label { font-size: 15px; font-weight: 600; color: var(--text-color)");
  expect(html).toContain(".secondary { font-size: 11px; color: var(--text-color)");
  expect(html).toContain(".unit { color: var(--text-muted)");
  const script = html.slice(
    html.indexOf("<script>") + "<script>".length,
    html.indexOf("</script>"),
  );
  expect(script.length).toBeGreaterThan(100);
  expect(() => new Function(script)).not.toThrow();
});

it("reads only configured unique states and builds the view", async () => {
  const { api, reads } = fakeApi({
    cells: [
      {
        row: "1",
        col: "1",
        label: "Solar",
        state: "ihome.0.Solar.Power",
        unit: "W",
        secondary: "ihome.0.Battery.Soc",
        secondaryUnit: "%",
        secondaryDecimals: 0,
      },
    ],
    lines: [
      {
        fromRow: "1",
        fromCol: "1",
        toRow: "3",
        toCol: "3",
        state: "ihome.0.Grid.Power",
        bidirectional: true,
      },
    ],
  });
  const mod = createEnergyFlowPlugin()(api);
  expect(typeof mod.reload).toBe("function");
  const view = (await mod.call!({ action: "view" })) as {
    key: string;
    cells: Array<Record<string, unknown>>;
    lines: Array<Record<string, unknown>>;
  };
  expect(reads.sort()).toEqual([
    "ihome.0.Battery.Soc",
    "ihome.0.Grid.Power",
    "ihome.0.Solar.Power",
  ]);
  expect(view.cells[0]).toMatchObject({
    row: 1,
    col: 1,
    label: "Solar",
    value: "1200.0",
    unit: " W",
    secondary: "55",
    secondaryUnit: "%",
    level: null,
  });
  // -300 with bidirectional flips 1/1 → 3/3 into 3/3 → 1/1.
  expect(view.lines[0]).toMatchObject({
    row1: 3,
    col1: 3,
    row2: 1,
    col2: 1,
    active: true,
  });
  expect(view.key).toContain('"label":"Solar"');
});

it("resolves iHome variable names to their broker states", async () => {
  const { api, reads } = fakeApi(
    {
      cells: [
        {
          row: "1",
          col: "1",
          label: "Solar",
          state: "SolarPower",
          unit: "W",
          levelState: "SolarPower",
          levelMin: 0,
          levelMax: 1000,
        },
      ],
      lines: [],
    },
    {
      variables: [
        {
          id: "v1",
          name: "SolarPower",
          stateId: "ihome.0.Variables.SolarPower",
          type: "number",
        },
      ],
      values: { "ihome.0.Variables.SolarPower": 900 },
    },
  );
  const mod = createEnergyFlowPlugin()(api);
  const view = (await mod.call!({ action: "view" })) as {
    cells: Array<Record<string, unknown>>;
  };
  expect(reads).toEqual(["ihome.0.Variables.SolarPower"]);
  expect(view.cells[0]).toMatchObject({
    value: "900.0",
    unit: " W",
    level: 0.9,
  });
});

it("syncs the parent palette tokens into the tile iframe", () => {
  const html = (
    ENERGYFLOW_CONTRIBUTIONS.tiles?.[0]?.slots as Array<{
      options: { html: string };
    }>
  )[0].options.html;
  for (const token of [
    "--primary-color",
    "--secondary-color",
    "--text-color",
    "--text-muted",
    "--success-color",
    "--warning-color",
    "--danger-color",
    "--surface-color",
    "--border-color",
    "--surface-container-low",
    "--border-radius-lg",
    "--font-family",
  ]) {
    expect(html).toContain(`"${token}"`);
  }
  expect(html).toContain("root.setProperty(name, value.trim())");
  expect(html).not.toContain("THEME_MAP");
});

it("documents the layout editor path for adding the tile", () => {
  const tile = ENERGYFLOW_CONTRIBUTIONS.tiles?.[0];
  expect(ENERGYFLOW_HELP).toContain("Add tile");
  expect(tile?.help).toContain("Add tile");
  expect(tile?.help).not.toContain("Templates → Plugins");
});

it("rejects unknown actions", async () => {
  const { api } = fakeApi({});
  const mod = createEnergyFlowPlugin()(api);
  await expect(mod.call!({ action: "nope" })).rejects.toThrow(/Unknown action/);
  await expect(mod.call!(undefined)).rejects.toThrow(/Unknown action/);
});
