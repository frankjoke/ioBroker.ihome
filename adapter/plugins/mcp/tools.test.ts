import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import type { PluginApi } from "../../plugin-api";
import { registerMcpTools, type McpToolDeps } from "./tools";

const OPTIONS_ROOT = "ihome.meta.Options";

type Handler = (args: unknown) => Promise<{ content: Array<{ text: string }> }>;

const temps: string[] = [];
afterEach(async () => {
  while (temps.length) await rm(temps.pop()!, { recursive: true, force: true });
});

function baseDocs() {
  const page = {
    id: "home",
    title: "Home",
    groups: [
      {
        id: "main",
        title: "Main",
        tiles: [
          {
            id: "t1",
            title: "Temp tile",
            tile: {
              size: { w: 2, h: 2 },
              slots: [
                {
                  kind: "value",
                  label: "Temperature",
                  source: { kind: "state", stateId: "0_userdata.0.Temp" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  return {
    pageList: {
      version: 2,
      updatedAt: 100,
      pages: [page],
    },
    logicList: {
      version: 3,
      logics: [
        {
          id: "Test",
          kind: "function",
          inputs: {
            trigger: { from: { type: "state", ref: "Temp" }, kind: "event" },
          },
          output: { scope: "logic", type: "number" },
          expr: { code: 'get("Temp")' },
        },
      ],
      deviceTemplates: [
        { id: "api1", name: "API one", source: "({})" },
      ],
      templates: [{ id: "logic1", name: "Logic one" }],
    },
    variableList: {
      version: 3,
      updatedAt: 100,
      variables: [
        { id: "v1", name: "Temp", type: "number", stateId: "0_userdata.0.Temp" },
      ],
    },
    functionList: {
      version: 2,
      updatedAt: 100,
      functions: [
        { id: "f1", name: "F", mode: "expression", code: "1 + 1" },
      ],
    },
    overrideList: {
      version: 1,
      updatedAt: 100,
      migratedDevices: true,
      overrides: [
        {
          id: "o1",
          stateId: "0_userdata.0.Temp",
          kind: "repair",
          name: "TempRepair",
          unit: "°C",
        },
      ],
    },
    templateList: {
      version: 1,
      updatedAt: 100,
      templates: [{ id: "stale", name: "Stale legacy state", type: "Custom" }],
    },
  };
}

async function setup(initialWrites = false) {
  const dir = await mkdtemp(join(tmpdir(), "ihome-mcp-tools-"));
  temps.push(dir);
  const states = new Map<string, unknown>();
  const snapshots = new Map<
    string,
    { val?: unknown; ts?: number; ack?: boolean; from?: string }
  >();
  const objects = new Map<string, Record<string, unknown>>();
  const writes: Array<{ id: string; value: string }> = [];
  for (const [name, doc] of Object.entries(baseDocs())) {
    states.set(`ihome.0.config.${name}`, JSON.stringify(doc));
  }
  objects.set(OPTIONS_ROOT, {
    type: "device",
    common: { name: "iHome.Options" },
    native: { ihomeOptions: true },
  });
  objects.set(`${OPTIONS_ROOT}.General`, {
    type: "channel",
    common: { name: "General" },
    native: {},
  });
  objects.set(`${OPTIONS_ROOT}.General.Mode`, {
    type: "state",
    common: { name: "Mode", type: "string", read: true, write: true },
    native: {},
  });
  states.set(`${OPTIONS_ROOT}.General.Mode`, "auto");
  const files = new Map<string, string>([
    [
      "ihome.meta/templates/device/tv.json",
      JSON.stringify({
        format: "ihome-template",
        version: 2,
        kind: "device",
        definition: {
          id: "tv",
          name: "TV",
          type: "Custom",
          description: "TV tile",
          features: [],
          slots: [],
        },
      }),
    ],
  ]);
  let clock = 1_700_000_000_000;
  const api: PluginApi = {
    id: "mcp.server",
    namespace: "ihome.0",
    config: {},
    settings: {},
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    state: {
      get: async (id) => states.get(id),
      set: async (id, value) => {
        writes.push({ id, value: String(value) });
        states.set(id, value);
      },
      getForeign: async (id) => states.get(id),
      setForeign: async (id, value) => {
        states.set(id, value);
      },
      getSnapshot: async (id) =>
        snapshots.get(id) ??
        (states.has(id) ? { val: states.get(id) } : null),
      getForeignSnapshot: async (id) =>
        snapshots.get(id) ??
        (states.has(id) ? { val: states.get(id) } : null),
    },
    objects: {
      get: async (id) => objects.get(id),
      getForeign: async (id) => objects.get(id),
      list: async (pattern) => {
        const prefix = pattern.endsWith("*")
          ? pattern.slice(0, -1)
          : `${pattern}.`;
        return Object.fromEntries(
          [...objects.entries()].filter(([id]) => id.startsWith(prefix)),
        );
      },
      set: async (id, object) => {
        objects.set(id, object);
      },
      setForeign: async (id, object) => {
        objects.set(id, object);
      },
    },
    network: { list: () => [], get: () => undefined },
    files: {
      list: async (adapter, path) => {
        const prefix = `${adapter}/${path}/`;
        const names = new Set<string>();
        for (const key of files.keys()) {
          if (!key.startsWith(prefix)) continue;
          names.add(key.slice(prefix.length).split("/")[0]);
        }
        return [...names].map((file) => ({
          file,
          isDir: !files.has(`${prefix}${file}`),
        }));
      },
      readText: async (adapter, path) => files.get(`${adapter}/${path}`) ?? null,
    },
    sendTo: async (_instance, command, payload) => {
      if (command === "options") {
        const id = String((payload as Record<string, unknown>).id ?? "");
        if (!objects.has(id)) return { ok: false, error: "missing" };
        objects.delete(id);
        return { ok: true, id };
      }
      if (command === "functionTest") {
        const args = Array.isArray((payload as Record<string, unknown>).args)
          ? ((payload as Record<string, unknown>).args as unknown[])
          : [];
        return {
          ok: true,
          value: Number(args[0] ?? 0) * 2,
          logs: ["test log"],
          writes: [],
          messages: [],
          notifications: [],
        };
      }
      if (command === "logicTest") {
        return { ok: true, value: 7 };
      }
      return { ok: false, error: "unknown command" };
    },
  };
  const deps: McpToolDeps = {
    api,
    version: "9.9.9",
    allowWrites: initialWrites,
    server: { bind: "127.0.0.1", port: 8098, path: "/mcp" },
    documents: {
      namespace: "ihome.0",
      backupDir: dir,
      readState: (id) => api.state.get(id),
      writeState: async (id, value) => {
        writes.push({ id, value });
        states.set(id, value);
      },
      now: () => (clock += 1000),
    },
  };
  const handlers = new Map<string, Handler>();
  const fake = {
    registerTool(name: string, _config: unknown, cb: Handler) {
      handlers.set(name, cb);
    },
  } as unknown as McpServer;
  registerMcpTools(fake, deps);
  const call = async (name: string, args: unknown = {}) => {
    const handler = handlers.get(name);
    if (!handler) throw new Error(`missing tool ${name}`);
    const result = await handler(args);
    return JSON.parse(result.content[0].text);
  };
  const raw = async (name: string, args: unknown = {}) => {
    const handler = handlers.get(name);
    if (!handler) throw new Error(`missing tool ${name}`);
    return handler(args);
  };
  return { api, deps, states, snapshots, objects, files, writes, handlers, call, raw, dir };
}

describe("MCP read tools", () => {
  it("registers all documented tools", async () => {
    const { handlers } = await setup();
    const names = [...handlers.keys()];
    expect(names.every((name) => name.startsWith("ihome_"))).toBe(true);
    for (const expected of [
      "ihome_info",
      "ihome_search",
      "ihome_list_pages",
      "ihome_get_page",
      "ihome_list_logics",
      "ihome_get_logic",
      "ihome_list_variables",
      "ihome_get_variable",
      "ihome_list_functions",
      "ihome_list_options",
      "ihome_list_overrides",
      "ihome_list_templates",
      "ihome_state_references",
      "ihome_get_log",
      "ihome_logic_status",
      "ihome_validate_config",
      "ihome_get_state_info",
      "ihome_test_function",
      "ihome_test_logic",
      "ihome_upsert_logic",
      "ihome_delete_logic",
      "ihome_upsert_variable",
      "ihome_delete_variable",
      "ihome_upsert_page",
      "ihome_delete_page",
      "ihome_upsert_section",
      "ihome_delete_section",
      "ihome_upsert_tile",
      "ihome_delete_tile",
      "ihome_upsert_function",
      "ihome_delete_function",
      "ihome_upsert_option",
      "ihome_delete_option",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("returns info with counts and settings", async () => {
    const { call } = await setup();
    const info = await call("ihome_info");
    expect(info).toMatchObject({
      namespace: "ihome.0",
      adapterVersion: "9.9.9",
      writesEnabled: false,
      server: { bind: "127.0.0.1", port: 8098, path: "/mcp" },
      counts: {
        pages: 1,
        logics: 1,
        variables: 1,
        functions: 1,
        options: 1,
      },
    });
  });

  it("lists and gets pages, logics, variables, functions, options and overrides", async () => {
    const { call } = await setup();
    expect(await call("ihome_list_pages")).toEqual([
      { id: "home", title: "Home", icon: undefined, sections: 1, tiles: 1 },
    ]);
    const compact = await call("ihome_get_page", { id: "home", compact: true });
    expect(compact.groups[0].tiles[0].tile.slots[0]).toMatchObject({
      index: 0,
      kind: "value",
      label: "Temperature",
    });
    const full = await call("ihome_get_page", { id: "home" });
    expect(full.groups[0].id).toBe("main");
    await expect(call("ihome_get_page", { id: "missing" })).rejects.toThrow(/Unknown page/);

    const logics = await call("ihome_list_logics");
    expect(logics[0]).toMatchObject({ id: "Test", kind: "function", inputs: ["trigger"] });
    expect(logics[0].expr).toBeUndefined();
    expect((await call("ihome_get_logic", { id: "Test" })).expr.code).toBe('get("Temp")');
    await expect(call("ihome_get_logic", { id: "missing" })).rejects.toThrow(/Unknown logic/);

    expect((await call("ihome_list_variables"))[0]).toMatchObject({
      id: "v1",
      name: "Temp",
      stateId: "0_userdata.0.Temp",
    });
    expect(await call("ihome_get_variable", { name: "temp" })).toMatchObject({ id: "v1" });
    await expect(call("ihome_get_variable", { id: "missing" })).rejects.toThrow(/Unknown variable/);

    expect((await call("ihome_list_functions"))[0]).toMatchObject({
      id: "f1",
      name: "F",
      mode: "expression",
    });

    const options = await call("ihome_list_options");
    expect(options.groups[0]).toMatchObject({ leaf: "General", name: "General" });
    expect(options.groups[0].options[0]).toMatchObject({
      id: `${OPTIONS_ROOT}.General.Mode`,
      leaf: "Mode",
      name: "Mode",
      value: "auto",
    });

    const overrides = await call("ihome_list_overrides");
    expect(overrides.migratedDevices).toBe(true);
    expect(overrides.overrides[0]).toMatchObject({
      id: "o1",
      stateId: "0_userdata.0.Temp",
      unit: "°C",
    });

    const templates = await call("ihome_list_templates");
    expect(templates.tileTemplates[0]).toMatchObject({
      id: "tv",
      name: "TV",
      type: "Custom",
      description: "TV tile",
    });
    expect(templates.tileTemplates.map((t: { id: string }) => t.id)).toEqual(["tv"]);
    expect(templates.logicTemplates[0].id).toBe("logic1");
    expect(templates.apiTemplates[0].id).toBe("api1");
  });

  it("searches and finds state references", async () => {
    const { call } = await setup();
    const search = await call("ihome_search", { query: "temp" });
    expect(search.hits.map((hit: { kind: string }) => hit.kind)).toEqual(
      expect.arrayContaining(["tile", "variable"]),
    );
    const refs = await call("ihome_state_references", {
      stateId: "0_userdata.0.Temp",
    });
    expect(refs.variables).toEqual([{ variableId: "v1", name: "Temp" }]);
    expect(refs.logics.some((hit: { role: string }) => hit.role === "input")).toBe(true);
    expect(refs.logics.some((hit: { role: string }) => hit.role === "read")).toBe(true);
    expect(refs.tiles[0]).toMatchObject({
      pageId: "home",
      sectionId: "main",
      placementId: "t1",
      slotIndex: 0,
    });
  });

  it("filters the iHome log feed by logic, level, time and text", async () => {
    const { call, states } = await setup();
    states.set(
      "ihome.0.info.log",
      JSON.stringify({
        seq: 4,
        entries: [
          { seq: 1, ts: 1000, severity: "info", message: '[logic Test] writes "true"' },
          { seq: 2, ts: 2000, severity: "warn", message: "[logic Test.Wait] timeout" },
          { seq: 3, ts: 3000, severity: "debug", message: "[logic Other] debug" },
          { seq: 4, ts: 4000, severity: "info", message: "plain info" },
        ],
      }),
    );
    const all = await call("ihome_get_log");
    expect(all.total).toBe(4);
    expect(all.entries.map((entry: { seq: number }) => entry.seq)).toEqual([
      1, 2, 3, 4,
    ]);
    const testLog = await call("ihome_get_log", { logicId: "Test" });
    expect(testLog.entries.map((entry: { seq: number }) => entry.seq)).toEqual([
      1, 2,
    ]);
    const warn = await call("ihome_get_log", { level: "warn" });
    expect(warn.entries.map((entry: { seq: number }) => entry.seq)).toEqual([2]);
    const since = await call("ihome_get_log", {
      since: 2500,
      contains: "DEBUG",
    });
    expect(since.entries).toEqual([
      expect.objectContaining({ seq: 3, severity: "debug" }),
    ]);
    const limited = await call("ihome_get_log", { limit: 2 });
    expect(limited.total).toBe(4);
    expect(limited.entries.map((entry: { seq: number }) => entry.seq)).toEqual([
      3, 4,
    ]);
  });

  it("returns live logic status with target snapshot and validation", async () => {
    const { call, states, snapshots } = await setup();
    const doc = JSON.parse(String(states.get("ihome.0.config.logicList")));
    doc.logics.push(
      {
        id: "Light",
        kind: "function",
        inputs: {
          trigger: {
            from: { type: "state", ref: "0_userdata.0.Temp" },
            kind: "event",
          },
        },
        output: { scope: "state", ref: "0_userdata.0.Light", type: "boolean" },
        expr: { code: "true" },
      },
      {
        id: "LegacyMachine",
        kind: "machine",
        inputs: {
          t: {
            from: { type: "state", ref: "0_userdata.0.Temp" },
            kind: "event",
          },
        },
        output: { scope: "memory" },
        init: { run: false },
        start: "Run",
        states: {
          Run: {
            on: [
              {
                on: "t",
                mode: "function",
                do: { code: 'set("0_userdata.0.X", 1);' },
              },
            ],
          },
        },
      },
    );
    states.set("ihome.0.config.logicList", JSON.stringify(doc));
    states.set(
      "ihome.0.info.logic",
      JSON.stringify({
        ts: 5000,
        logics: { Test: { value: 21, ts: 4000 }, Light: { value: true, ts: 4500 } },
      }),
    );
    snapshots.set("0_userdata.0.Light", {
      val: true,
      ts: 4600,
      ack: true,
      from: "zigbee.0",
    });

    const status = await call("ihome_logic_status", { id: "Light" });
    expect(status).toMatchObject({
      id: "Light",
      kind: "function",
      enabled: true,
      reading: { value: true, ts: 4500 },
      target: {
        stateId: "0_userdata.0.Light",
        val: true,
        ts: 4600,
        ack: true,
        from: "zigbee.0",
      },
      issues: [],
    });

    const all = await call("ihome_logic_status");
    expect(all.ts).toBe(5000);
    expect(all.logics.map((entry: { id: string }) => entry.id)).toEqual([
      "Test",
      "Light",
      "LegacyMachine",
    ]);
    await expect(call("ihome_logic_status", { id: "missing" })).rejects.toThrow(
      /Unknown logic/,
    );
  });

  it("validates config with variable-aware warnings, missing objects and hints", async () => {
    const { call, states, objects } = await setup();
    objects.set("0_userdata.0.Temp", { type: "state", common: { name: "Temp" } });
    const doc = JSON.parse(String(states.get("ihome.0.config.logicList")));
    doc.logics.push(
      {
        id: "Wild",
        kind: "function",
        mode: "statements",
        inputs: {
          w: {
            from: { type: "state", ref: "ihome.0.user.*.message" },
            kind: "event",
          },
        },
        output: { scope: "memory", name: "Wild" },
        expr: { code: "get(\"w\");" },
      },
      {
        id: "Legacy",
        kind: "machine",
        inputs: {
          t: {
            from: { type: "state", ref: "0_userdata.0.Temp" },
            kind: "event",
          },
        },
        output: { scope: "memory" },
        init: { run: false },
        start: "Run",
        states: {
          Run: {
            on: [
              {
                on: "t",
                mode: "function",
                do: { code: 'set("0_userdata.0.Missing", 1);' },
              },
            ],
          },
        },
      },
    );
    states.set("ihome.0.config.logicList", JSON.stringify(doc));

    const result = await call("ihome_validate_config");
    expect(result.ok).toBe(true);
    expect(result.documents.pageList.status).toBe("ok");
    expect(result.documents.logicList.status).toBe("ok");
    expect(result.documents.historyList.status).toBe("missing");
    expect(result.issues).toEqual([]);
    expect(result.missingStateIds).toEqual([
      expect.objectContaining({
        stateId: "0_userdata.0.Missing",
        sources: [expect.objectContaining({ kind: "logic", id: "Legacy" })],
      }),
    ]);
    expect(result.hints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "convertible-single-run-machine",
          logicId: "Legacy",
        }),
        expect.objectContaining({
          kind: "mid-wildcard-pattern",
          logicId: "Wild",
          pattern: "ihome.0.user.*.message",
        }),
      ]),
    );
  });

  it("gets state info with history, sparkline, derived entry, override and references", async () => {
    const { call, raw, states, snapshots, objects } = await setup();
    snapshots.set("0_userdata.0.Temp", {
      val: 21.5,
      ts: 1000,
      ack: true,
      from: "zigbee.0",
    });
    objects.set("0_userdata.0.Temp", {
      type: "state",
      common: {
        name: "Temp",
        type: "number",
        role: "value.temperature",
        unit: "°C",
        custom: {
          "influxdb.0": { enabled: true, changesOnly: false },
          "ihome.override": { x: 1 },
        },
      },
    });
    states.set(
      "ihome.0.config.sparkList",
      JSON.stringify({
        version: 1,
        entries: [
          {
            stateId: "0_userdata.0.Temp",
            history: { duration: 24, durationUnit: "hours", chart: "bars" },
          },
        ],
      }),
    );
    states.set(
      "ihome.0.config.historyList",
      JSON.stringify({
        version: 1,
        entries: [
          {
            id: "0_userdata.0.Temp",
            adapter: "influxdb.0",
            interval: "5m",
            startDelay: "0s",
            changesOnly: false,
            relogInterval: "0s",
            function: { code: "return 1" },
          },
        ],
      }),
    );

    const info = await call("ihome_get_state_info", {
      stateId: "0_userdata.0.Temp",
    });
    expect(info).toMatchObject({
      stateId: "0_userdata.0.Temp",
      snapshot: { val: 21.5, ts: 1000, ack: true, from: "zigbee.0" },
      object: { type: "state", common: { name: "Temp" } },
      historyConfigurations: {
        "influxdb.0": { enabled: true, changesOnly: false },
      },
      sparkline: { duration: 24, durationUnit: "hours", chart: "bars" },
      override: { stateId: "0_userdata.0.Temp", id: "o1" },
      references: {
        variables: [{ variableId: "v1", name: "Temp" }],
      },
    });
    expect(info.derivedHistory).toEqual([
      expect.objectContaining({ id: "0_userdata.0.Temp", adapter: "influxdb.0" }),
    ]);
    expect(info.references.tiles[0]).toMatchObject({
      pageId: "home",
      placementId: "t1",
      slotIndex: 0,
    });
    await expect(raw("ihome_get_state_info", { stateId: "" })).rejects.toThrow(
      /stateId is required/,
    );
  });

  it("tests functions in the sandbox and guards action tests by writes", async () => {
    const { call, raw } = await setup();
    const result = await call("ihome_test_function", {
      id: "f1",
      args: [21],
    });
    expect(result).toMatchObject({
      ok: true,
      value: 42,
      logs: ["test log"],
    });
    await expect(raw("ihome_test_logic", { id: "Test" })).rejects.toThrow(
      /Writes are disabled/i,
    );
    const enabled = await setup(true);
    expect(await enabled.call("ihome_test_logic", { id: "Test" })).toEqual({
      ok: true,
      value: 7,
    });
  });

  it("finds indirect state ids in logic code string literals", async () => {
    const { call, states } = await setup();
    const doc = JSON.parse(String(states.get("ihome.0.config.logicList")));
    doc.logics.push({
      id: "powerLogs",
      kind: "function",
      mode: "statements",
      inputs: { tick: { from: { type: "timer", every: "5m" }, kind: "event" } },
      output: { scope: "memory", name: "powerLogs" },
      expr: {
        code: 'const defs = [["washer", "ihome.0.Logic.WashingMachinePowerLog"]]; for (const [key, id] of defs) set(id, 1);',
      },
    });
    states.set("ihome.0.config.logicList", JSON.stringify(doc));
    const refs = await call("ihome_state_references", {
      stateId: "ihome.0.Logic.WashingMachinePowerLog",
    });
    expect(refs.logics).toEqual([
      expect.objectContaining({
        logicId: "powerLogs",
        role: "state",
        detail: 'string literal "ihome.0.Logic.WashingMachinePowerLog"',
      }),
    ]);
  });

  it("refuses reads of missing or unreadable documents", async () => {
    const { states, raw } = await setup();
    states.delete("ihome.0.config.pageList");
    await expect(raw("ihome_list_pages")).rejects.toThrow(/missing or empty/i);
    states.set("ihome.0.config.pageList", "{not json");
    await expect(raw("ihome_list_pages")).rejects.toThrow();
  });
});

describe("MCP write guards and tools", () => {
  it("refuses every write while writes are disabled without touching state", async () => {
    const { raw, writes, objects, states } = await setup();
    const before = JSON.stringify([...states.entries()]);
    for (const [name, args] of [
      ["ihome_upsert_variable", { variable: { id: "v2", name: "New", type: "number", stateId: "0_userdata.0.New" } }],
      ["ihome_delete_variable", { id: "v1" }],
      ["ihome_upsert_logic", { logic: { id: "New", kind: "function", expr: { code: "1" } } }],
      ["ihome_delete_logic", { id: "Test" }],
      ["ihome_upsert_page", { page: { id: "p", title: "P", groups: [] } }],
      ["ihome_delete_page", { id: "home" }],
      ["ihome_upsert_section", { pageId: "home", section: { id: "s", title: "S", tiles: [] } }],
      ["ihome_delete_section", { pageId: "home", sectionId: "main" }],
      ["ihome_upsert_tile", { pageId: "home", sectionId: "main", tile: { id: "t2", tile: { slots: [] } } }],
      ["ihome_delete_tile", { pageId: "home", sectionId: "main", tileId: "t1" }],
      ["ihome_upsert_function", { function: { id: "f2", name: "G", mode: "expression", code: "2" } }],
      ["ihome_delete_function", { id: "f1" }],
      ["ihome_upsert_option", { group: "General", id: "Other", name: "Other" }],
      ["ihome_delete_option", { id: `${OPTIONS_ROOT}.General.Mode` }],
    ] as Array<[string, unknown]>) {
      await expect(raw(name, args)).rejects.toThrow(/Writes are disabled/i);
    }
    expect(writes).toHaveLength(0);
    expect(JSON.stringify([...states.entries()])).toBe(before);
    expect(objects.has(`${OPTIONS_ROOT}.General.Mode`)).toBe(true);
  });

  it("validates and writes variables with snapshots", async () => {
    const { call, raw, dir, states, writes } = await setup(true);
    const result = await call("ihome_upsert_variable", {
      variable: { id: "v2", name: "NewVar", type: "number", stateId: "0_userdata.0.New" },
    });
    expect(result).toMatchObject({ ok: true, document: "variableList", action: "upsert", id: "v2" });
    const saved = JSON.parse(String(states.get("ihome.0.config.variableList")));
    expect(saved.version).toBe(4);
    expect(saved.variables.map((v: { id: string }) => v.id)).toEqual(["v1", "v2"]);
    const files = await readdir(dir);
    expect(files.some((file) => file.startsWith("variableList-"))).toBe(true);
    expect(writes.length).toBeGreaterThan(0);

    await expect(
      raw("ihome_upsert_variable", {
        variable: { id: "bad", name: "bad name", type: "number", stateId: "0_userdata.0.X" },
      }),
    ).rejects.toThrow(/name may only use/);

    const before = String(states.get("ihome.0.config.variableList"));
    await expect(
      raw("ihome_upsert_variable", {
        variable: { id: "v3", name: "Dup", type: "number" },
      }),
    ).rejects.toThrow(/stateId/);
    expect(String(states.get("ihome.0.config.variableList"))).toBe(before);

    await call("ihome_delete_variable", { id: "v1" });
    const afterDelete = JSON.parse(String(states.get("ihome.0.config.variableList")));
    expect(afterDelete.variables.map((v: { id: string }) => v.id)).toEqual(["v2"]);
    await expect(raw("ihome_delete_variable", { id: "missing" })).rejects.toThrow(/Unknown variable/);
  });

  it("validates and writes logics including engine reload document", async () => {
    const { call, raw, states } = await setup(true);
    const logic = {
      id: "NewLogic",
      kind: "function",
      inputs: { t: { from: { type: "timer", every: "5m" }, kind: "event" } },
      output: { scope: "logic", type: "string" },
      expr: { code: '"ok"' },
    };
    await call("ihome_upsert_logic", { logic });
    const saved = JSON.parse(String(states.get("ihome.0.config.logicList")));
    expect(saved.version).toBe(3);
    expect(saved.logics.map((entry: { id: string }) => entry.id)).toEqual([
      "Test",
      "NewLogic",
    ]);
    await expect(
      raw("ihome_upsert_logic", {
        logic: { id: "bad id", kind: "function", expr: { code: "1" } },
      }),
    ).rejects.toThrow(/may only use/);
    await expect(
      raw("ihome_upsert_logic", {
        logic: { id: "Broken", kind: "function", expr: { code: "1 +" } },
      }),
    ).rejects.toThrow(/Rejected update for logicList/);
    const afterBroken = JSON.parse(String(states.get("ihome.0.config.logicList")));
    expect(afterBroken.logics.some((entry: { id: string }) => entry.id === "Broken")).toBe(false);

    await call("ihome_delete_logic", { id: "NewLogic" });
    await expect(raw("ihome_delete_logic", { id: "missing" })).rejects.toThrow(/Unknown logic/);
  });

  it("upserts and deletes pages, sections and tiles", async () => {
    const { call, raw, states } = await setup(true);
    await call("ihome_upsert_page", {
      page: {
        id: "second",
        title: "Second",
        groups: [{ id: "s1", title: "S1", tiles: [] }],
      },
    });
    await call("ihome_upsert_section", {
      pageId: "second",
      section: { id: "s2", title: "S2", tiles: [] },
    });
    await call("ihome_upsert_tile", {
      pageId: "second",
      sectionId: "s2",
      tile: {
        id: "tile1",
        title: "Tile 1",
        tile: { size: { w: 2, h: 2 }, slots: [{ kind: "value", label: "V" }] },
      },
    });
    let saved = JSON.parse(String(states.get("ihome.0.config.pageList")));
    const second = saved.pages.find((page: { id: string }) => page.id === "second");
    expect(second.groups.map((group: { id: string }) => group.id)).toEqual(["s1", "s2"]);
    expect(second.groups[1].tiles[0].id).toBe("tile1");

    await expect(
      raw("ihome_upsert_tile", {
        pageId: "second",
        sectionId: "s2",
        tile: { id: "bad", tile: { slots: [{ label: "no kind" }] } },
      }),
    ).rejects.toThrow(/every slot needs a kind/);
    await expect(
      raw("ihome_upsert_section", {
        pageId: "missing",
        section: { id: "x", tiles: [] },
      }),
    ).rejects.toThrow(/Unknown page/);

    await call("ihome_delete_tile", { pageId: "second", sectionId: "s2", tileId: "tile1" });
    await call("ihome_delete_section", { pageId: "second", sectionId: "s2" });
    await call("ihome_delete_page", { id: "second" });
    saved = JSON.parse(String(states.get("ihome.0.config.pageList")));
    expect(saved.pages.map((page: { id: string }) => page.id)).toEqual(["home"]);
    await expect(raw("ihome_delete_tile", { pageId: "home", sectionId: "main", tileId: "missing" })).rejects.toThrow(/Unknown tile/);
  });

  it("upserts and deletes functions", async () => {
    const { call, raw, states } = await setup(true);
    await call("ihome_upsert_function", {
      function: { id: "f2", name: "G", mode: "statements", code: "return 2;", callable: true, params: ["a"] },
    });
    let saved = JSON.parse(String(states.get("ihome.0.config.functionList")));
    expect(saved.version).toBe(3);
    expect(saved.functions.map((fn: { id: string }) => fn.id)).toEqual(["f1", "f2"]);
    await expect(
      raw("ihome_upsert_function", {
        function: { id: "f3", name: "H", mode: "expression", code: "1 +" },
      }),
    ).rejects.toThrow(/failed to compile|Rejected update/);
    await call("ihome_delete_function", { id: "f2" });
    saved = JSON.parse(String(states.get("ihome.0.config.functionList")));
    expect(saved.functions.map((fn: { id: string }) => fn.id)).toEqual(["f1"]);
    await expect(raw("ihome_delete_function", { id: "missing" })).rejects.toThrow(/Unknown function/);
  });

  it("upserts and deletes option states inside the options tree", async () => {
    const { call, raw, objects, states, dir } = await setup(true);
    await call("ihome_upsert_option", {
      group: "General",
      id: "Level",
      name: "Level",
      type: "number",
      min: 0,
      max: 10,
      value: 3,
    });
    expect(objects.get(`${OPTIONS_ROOT}.General.Level`)).toMatchObject({
      type: "state",
      common: { name: "Level", type: "number", min: 0, max: 10, read: true, write: true },
    });
    expect(states.get(`${OPTIONS_ROOT}.General.Level`)).toBe(3);
    expect((await readdir(dir)).some((file) => file.startsWith("option-General-Level-"))).toBe(true);

    await expect(
      raw("ihome_upsert_option", { group: "General", id: "bad.id", name: "Bad" }),
    ).rejects.toThrow(/without dots/);
    await expect(
      raw("ihome_delete_option", { id: "0_userdata.0.NotOption" }),
    ).rejects.toThrow(/Unknown option/);

    await call("ihome_delete_option", { id: `${OPTIONS_ROOT}.General.Level` });
    expect(objects.has(`${OPTIONS_ROOT}.General.Level`)).toBe(false);
  });
});
