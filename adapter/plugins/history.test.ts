import { expect, it } from "vitest";
import type { PluginApi } from "../plugin-api";
import { createHistoryPlugins } from "./history";

function fakeApi(object: unknown, reply: unknown) {
  const calls: unknown[][] = [];
  const api = {
    objects: {
      getForeign: async () => object,
    },
    sendTo: async (...args: unknown[]) => {
      calls.push(args);
      return reply;
    },
  } as unknown as PluginApi;
  return { api, calls };
}

const state = {
  common: {
    custom: { "influxdb.0": { enabled: true } },
  },
};

it("reads the value from the configured history adapter", async () => {
  const { api, calls } = fakeApi(state, [{ val: 123.4, ts: 555 }]);
  const plugin = createHistoryPlugins()["history.at"](api);
  expect(await plugin.call!({ id: "0_userdata.0.Meter", at: 1000 })).toEqual({
    val: 123.4,
    ts: 555,
    adapter: "influxdb.0",
  });
  expect(calls[0]?.[0]).toBe("influxdb.0");
  expect(calls[0]?.[1]).toBe("getHistory");
  expect(calls[0]?.[2]).toMatchObject({
    id: "0_userdata.0.Meter",
    options: {
      start: 1000 - 24 * 60 * 60 * 1000,
      end: 1000,
      limit: 1,
      returnNewestEntries: true,
      aggregate: "none",
    },
  });
});

it("accepts an explicit adapter and wrapper replies", async () => {
  const { api, calls } = fakeApi(state, {
    result: [{ val: "12.5", ts: 7 }],
  });
  const plugin = createHistoryPlugins()["history.at"](api);
  expect(
    await plugin.call!({
      id: "0_userdata.0.Meter",
      at: 1000,
      adapter: "history.0",
    }),
  ).toEqual({ val: 12.5, ts: 7, adapter: "history.0" });
  expect(calls[0]?.[0]).toBe("history.0");
});

it("rejects a state with no history adapter", async () => {
  const { api } = fakeApi({ common: { custom: {} } }, []);
  const plugin = createHistoryPlugins()["history.at"](api);
  await expect(
    plugin.call!({ id: "0_userdata.0.Meter", at: 1000 }),
  ).rejects.toThrow("no history adapter");
});

it("returns null when no sample exists", async () => {
  const { api } = fakeApi(state, []);
  const plugin = createHistoryPlugins()["history.at"](api);
  await expect(
    plugin.call!({ id: "0_userdata.0.Meter", at: 1000 }),
  ).resolves.toBeNull();
});
