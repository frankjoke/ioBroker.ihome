import { createServer } from "node:net";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { PluginApi } from "../plugin-api";
import { createMcpPlugins } from "./mcp";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

const temps: string[] = [];
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!().catch(() => {});
  while (temps.length) await rm(temps.pop()!, { recursive: true, force: true });
});

async function setup(options: {
  settings?: Record<string, unknown>;
  port?: number;
} = {}) {
  const dir = await mkdtemp(join(tmpdir(), "ihome-mcp-plugin-"));
  temps.push(dir);
  const port = options.port ?? (await freePort());
  const states = new Map<string, unknown>([
    [
      "ihome.0.config.pageList",
      JSON.stringify({
        version: 2,
        updatedAt: 1,
        pages: [{ id: "home", title: "Home", groups: [] }],
      }),
    ],
    [
      "ihome.0.config.logicList",
      JSON.stringify({ version: 3, logics: [] }),
    ],
    [
      "ihome.0.config.variableList",
      JSON.stringify({
        version: 1,
        updatedAt: 1,
        variables: [
          { id: "v1", name: "Temp", type: "number", stateId: "0_userdata.0.Temp" },
        ],
      }),
    ],
    [
      "ihome.0.config.functionList",
      JSON.stringify({ version: 1, updatedAt: 1, functions: [] }),
    ],
  ]);
  const objects = new Map<string, Record<string, unknown>>([
    [
      "0_userdata.0.Temp",
      {
        type: "state",
        common: {
          name: "Temp",
          type: "number",
          custom: { ihome: { version: 1, variableName: "Temp" } },
        },
        native: {},
      },
    ],
  ]);
  const settings: Record<string, unknown> = {
    port,
    backupDir: dir,
    ...(options.settings ?? {}),
  };
  const api: PluginApi = {
    id: "mcp.server",
    namespace: "ihome.0",
    config: {},
    get settings() {
      return { ...settings };
    },
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    state: {
      get: async (id) => states.get(id),
      set: async (id, value) => {
        states.set(id, value);
      },
      getForeign: async (id) => states.get(id),
      setForeign: async (id, value) => {
        states.set(id, value);
      },
    },
    objects: {
      get: async (id) => objects.get(id),
      getForeign: async (id) => objects.get(id),
      list: async () => Object.fromEntries(objects),
      set: async (id, object) => {
        objects.set(id, object);
      },
      setForeign: async (id, object) => {
        objects.set(id, object);
        states.set(`${id}.__object`, object);
      },
    },
    network: { list: () => [], get: () => undefined },
    sendTo: async () => ({ ok: false, error: "not implemented" }),
  };
  const plugin = createMcpPlugins("9.9.9")["mcp.server"](api);
  await plugin.start?.();
  closers.push(async () => {
    await plugin.stop?.();
  });
  return { api, plugin, settings, states, objects, dir, port };
}

async function connect(
  port: number,
  options: { token?: string; modern?: boolean } = {},
) {
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${port}/mcp`),
    options.token
      ? {
          requestInit: {
            headers: { Authorization: `Bearer ${options.token}` },
          },
        }
      : undefined,
  );
  const client = new Client(
    { name: "ihome-test", version: "1.0.0" },
    options.modern === false
      ? undefined
      : { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(transport);
  closers.push(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });
  return { client, transport };
}

function textOf(result: { content?: unknown }): string {
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content[0] as { text?: string } | undefined;
  return first?.text ?? "";
}

describe("iHome MCP plugin server", () => {
  it("serves the modern and legacy protocols over streamable HTTP", async () => {
    const { port, plugin } = await setup();
    const modern = await connect(port, { modern: true });
    expect(modern.client.getProtocolEra()).toBe("modern");
    const listed = await modern.client.listTools();
    const names = listed.tools.map((tool) => tool.name);
    expect(names).toContain("ihome_info");
    expect(names.every((name) => name.startsWith("ihome_"))).toBe(true);

    const prompts = await modern.client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name)).toEqual([
      "overview",
      "find",
      "trace-state",
      "inspect-tile",
      "diagnose-logic",
      "explain-state",
      "audit-config",
    ]);
    const findPrompt = await modern.client.getPrompt({
      name: "find",
      arguments: { query: "Helligkeit" },
    });
    expect(
      findPrompt.messages[0].content.type === "text"
        ? findPrompt.messages[0].content.text
        : "",
    ).toContain("Helligkeit");

    const info = await modern.client.callTool({ name: "ihome_info", arguments: {} });
    expect(info.isError).not.toBe(true);
    expect(JSON.parse(textOf(info))).toMatchObject({
      namespace: "ihome.0",
      adapterVersion: "9.9.9",
      writesEnabled: false,
      counts: { pages: 1, variables: 1 },
    });

    const denied = await modern.client.callTool({
      name: "ihome_delete_logic",
      arguments: { id: "Test" },
    });
    expect(denied.isError).toBe(true);
    expect(textOf(denied)).toMatch(/Writes are disabled/i);

    const legacy = await connect(port, { modern: false });
    expect(legacy.client.getProtocolEra()).toBe("legacy");
    const legacyInfo = await legacy.client.callTool({
      name: "ihome_info",
      arguments: {},
    });
    expect(JSON.parse(textOf(legacyInfo))).toMatchObject({ namespace: "ihome.0" });

    const status = (await plugin.call?.({})) as Record<string, unknown>;
    expect(status).toMatchObject({
      ok: true,
      listening: true,
      bind: "127.0.0.1",
      path: "/mcp",
      allowWrites: false,
    });
  });

  it("enforces path and bearer token before MCP handling", async () => {
    const { port } = await setup({ settings: { token: "secret" } });
    const wrongPath = await fetch(`http://127.0.0.1:${port}/other`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(wrongPath.status).toBe(404);

    const missing = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toMatch(/Bearer/);

    const wrong = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer nope",
      },
      body: "{}",
    });
    expect(wrong.status).toBe(401);

    const { client } = await connect(port, { token: "secret" });
    const result = await client.callTool({ name: "ihome_info", arguments: {} });
    expect(JSON.parse(textOf(result))).toMatchObject({ namespace: "ihome.0" });
  });

  it("refuses to start when a non-loopback bind has no token", async () => {
    const port = await freePort();
    const dir = await mkdtemp(join(tmpdir(), "ihome-mcp-plugin-"));
    temps.push(dir);
    const api: PluginApi = {
      id: "mcp.server",
      namespace: "ihome.0",
      config: {},
      settings: { bind: "0.0.0.0", port, backupDir: dir },
      log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      state: {
        get: async () => undefined,
        set: async () => {},
        getForeign: async () => undefined,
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
    };
    const plugin = createMcpPlugins("1")["mcp.server"](api);
    await expect(plugin.start?.()).rejects.toThrow(/token/i);
  });

  it("applies writes, snapshots and reloads settings without restarting", async () => {
    const { port, plugin, settings, states, dir } = await setup({
      settings: { allowWrites: true },
    });
    const { client } = await connect(port);
    const result = await client.callTool({
      name: "ihome_upsert_function",
      arguments: {
        function: {
          id: "f2",
          name: "NewFn",
          mode: "expression",
          code: "1 + 1",
        },
      },
    });
    expect(result.isError).not.toBe(true);
    expect(JSON.parse(textOf(result))).toMatchObject({
      ok: true,
      document: "functionList",
      action: "upsert",
      id: "f2",
    });
    const saved = JSON.parse(String(states.get("ihome.0.config.functionList")));
    expect(saved.functions.map((entry: { id: string }) => entry.id)).toEqual([
      "f2",
    ]);
    expect((await readdir(dir)).some((file) => file.startsWith("functionList-"))).toBe(true);

    settings.allowWrites = false;
    await plugin.reload?.();
    const reconnected = await connect(port);
    const denied = await reconnected.client.callTool({
      name: "ihome_delete_function",
      arguments: { id: "f2" },
    });
    expect(denied.isError).toBe(true);
    expect(textOf(denied)).toMatch(/Writes are disabled/i);

    await plugin.stop?.();
    expect(plugin.call && (await plugin.call({}))).toMatchObject({
      listening: false,
    });
  });
});
