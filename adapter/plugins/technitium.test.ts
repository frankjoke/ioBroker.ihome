import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import type { PluginApi } from "../plugin-api";
import { createTechnitiumPlugins, type TechnitiumFetch } from "./technitium";

const dirs: string[] = [];

async function makeTokenFile(value: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "technitium-"));
  dirs.push(dir);
  const file = join(dir, "technitium.token");
  await writeFile(file, value, "utf8");
  return file;
}

function fakeApi(): PluginApi {
  return {
    namespace: "ihome.0",
    config: {},
    log: { debug() {}, info() {}, warn() {}, error() {} },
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
}

afterEach(async () => {
  while (dirs.length) {
    const dir = dirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("createTechnitiumPlugins", () => {
  it("pauses blocking with the token file and returns the until time", async () => {
    const tokenFile = await makeTokenFile("secret-token\n");
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fakeFetch: TechnitiumFetch = async (url, init) => {
      calls.push({ url, headers: init.headers });
      return {
        status: 200,
        body: {
          status: "ok",
          response: { temporaryDisableBlockingTill: "2026-12-07T20:00:00Z" },
        },
      };
    };
    const plugin = createTechnitiumPlugins({
      tokenFile,
      url: "http://technitium.test/",
      fetch: fakeFetch,
      env: {},
    }).technitium(fakeApi());

    await expect(plugin.call?.({ minutes: 5 })).resolves.toEqual({
      ok: true,
      minutes: 5,
      till: "2026-12-07T20:00:00Z",
    });
    expect(calls).toEqual([
      {
        url: "http://technitium.test/api/settings/temporaryDisableBlocking?minutes=5",
        headers: { Authorization: "Bearer secret-token" },
      },
    ]);
  });

  it("defaults to 2 minutes and clamps the range", async () => {
    const tokenFile = await makeTokenFile("token");
    const urls: string[] = [];
    const fakeFetch: TechnitiumFetch = async (url) => {
      urls.push(url);
      return { status: 200, body: { status: "ok", response: {} } };
    };
    const plugins = createTechnitiumPlugins({
      tokenFile,
      url: "http://technitium.test",
      fetch: fakeFetch,
      env: {},
    });
    const api = fakeApi();
    await plugins.technitium(api).call?.({});
    await plugins.technitium(api).call?.({ minutes: 0 });
    await plugins.technitium(api).call?.({ minutes: 999 });
    expect(urls).toEqual([
      "http://technitium.test/api/settings/temporaryDisableBlocking?minutes=2",
      "http://technitium.test/api/settings/temporaryDisableBlocking?minutes=1",
      "http://technitium.test/api/settings/temporaryDisableBlocking?minutes=60",
    ]);
  });

  it("rejects a missing or empty token file without exposing a token", async () => {
    const dir = await mkdtemp(join(tmpdir(), "technitium-"));
    dirs.push(dir);
    const missing = join(dir, "missing.token");
    const plugin = createTechnitiumPlugins({
      tokenFile: missing,
      fetch: async () => ({ status: 200, body: { status: "ok" } }),
      env: {},
    }).technitium(fakeApi());

    await expect(plugin.call?.({ minutes: 2 })).rejects.toThrow(/not readable/);
    expect(missing).not.toContain("secret");
  });

  it("reports the API error and never echoes the token", async () => {
    const tokenFile = await makeTokenFile("very-secret-token");
    const plugin = createTechnitiumPlugins({
      tokenFile,
      fetch: async () => ({
        status: 200,
        body: { status: "error", errorMessage: "invalid-token" },
      }),
      env: {},
    }).technitium(fakeApi());

    await expect(plugin.call?.({ minutes: 2 })).rejects.toThrow(
      "invalid-token",
    );
    await expect(plugin.call?.({ minutes: 2 })).rejects.not.toThrow(
      "very-secret-token",
    );
  });
});
