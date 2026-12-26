import { expect, it } from "vitest";
import { parseSettingsSchema } from "../settings-schema";
import type { PluginApi } from "../plugin-api";
import {
  createEnergyFlowPlugin,
  ENERGYFLOW_CONTRIBUTIONS,
  ENERGYFLOW_SETTINGS_SCHEMA,
} from "./energyflow";

function fakeApi(settings: Record<string, unknown>) {
  const reads: string[] = [];
  const values: Record<string, unknown> = {
    "ihome.0.Solar.Power": 1200,
    "ihome.0.Battery.Soc": 55,
    "ihome.0.Grid.Power": -300,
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
  const line = (schema?.[1].item as { fields: Array<{ name: string; type: string }> })
    .fields;
  expect(line.find((field) => field.name === "fromRow")?.type).toBe("select");
  expect(line.find((field) => field.name === "bidirectional")?.type).toBe(
    "boolean",
  );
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
    value: "1200.0 W",
    secondary: "55%",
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

it("rejects unknown actions", async () => {
  const { api } = fakeApi({});
  const mod = createEnergyFlowPlugin()(api);
  await expect(mod.call!({ action: "nope" })).rejects.toThrow(/Unknown action/);
  await expect(mod.call!(undefined)).rejects.toThrow(/Unknown action/);
});
