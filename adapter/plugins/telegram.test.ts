import { describe, expect, it } from "vitest";
import type { PluginApi } from "../plugin-api";
import {
  createTelegramPlugins,
  detectTelegramChat,
  sendTelegramTest,
  type TelegramFetch,
} from "./telegram";

const TOKEN = "123456:TEST-token_abc";

function fakeApi(settings: Record<string, unknown>): PluginApi {
  return {
    id: "telegram",
    namespace: "ihome.0",
    config: {},
    settings,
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

describe("createTelegramPlugins", () => {
  it("sends a message with the configured token, chat and options", async () => {
    const calls: { url: string; init: Parameters<TelegramFetch>[1] }[] = [];
    const fakeFetch: TelegramFetch = async (url, init) => {
      calls.push({ url, init });
      return { status: 200, body: { ok: true, result: { message_id: 42 } } };
    };
    const plugin = createTelegramPlugins({ fetch: fakeFetch }).telegram(
      fakeApi({
        token: TOKEN,
        chatId: "12345",
        parseMode: "HTML",
        silent: true,
      }),
    );

    await expect(plugin.call?.({ text: "  Hallo\nWelt  " })).resolves.toEqual({
      ok: true,
      messageId: 42,
    });
    expect(calls).toEqual([
      {
        url: `https://api.telegram.org/bot${TOKEN}/sendMessage`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: "12345",
            text: "  Hallo\nWelt  ",
            parse_mode: "HTML",
            disable_notification: true,
          }),
        },
      },
    ]);
  });

  it("lets a call override chat, parse mode and silent", async () => {
    const bodies: unknown[] = [];
    const fakeFetch: TelegramFetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body ?? "{}"));
      return { status: 200, body: { ok: true, result: { message_id: 7 } } };
    };
    const plugin = createTelegramPlugins({ fetch: fakeFetch }).telegram(
      fakeApi({ token: TOKEN, chatId: "123" }),
    );

    await plugin.call?.({
      text: "Hi",
      chatId: -999,
      parseMode: "MarkdownV2",
      silent: false,
    });
    expect(bodies).toEqual([
      { chat_id: "-999", text: "Hi", parse_mode: "MarkdownV2" },
    ]);
  });

  it("rejects missing token, chat id or text without calling Telegram", async () => {
    let called = false;
    const fakeFetch: TelegramFetch = async () => {
      called = true;
      return { status: 200, body: { ok: true } };
    };
    const factories = createTelegramPlugins({ fetch: fakeFetch });
    await expect(
      factories.telegram(fakeApi({ chatId: "1" })).call?.({ text: "x" }),
    ).rejects.toThrow(/token/i);
    await expect(
      factories.telegram(fakeApi({ token: TOKEN })).call?.({ text: "x" }),
    ).rejects.toThrow(/chat id/i);
    await expect(
      factories
        .telegram(fakeApi({ token: TOKEN, chatId: "1" }))
        .call?.({ text: "   " }),
    ).rejects.toThrow(/text/i);
    await expect(
      factories
        .telegram(fakeApi({ token: "bad token", chatId: "1" }))
        .call?.({ text: "x" }),
    ).rejects.toThrow(/token/i);
    expect(called).toBe(false);
  });

  it("reports fetch failures with their cause and supports hot settings", async () => {
    const plugin = createTelegramPlugins({
      fetch: async () => {
        throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
      },
    }).telegram(fakeApi({ token: TOKEN, chatId: "1" }));
    await expect(plugin.call?.({ text: "x" })).rejects.toThrow(
      /Telegram is not reachable: fetch failed \(ENOTFOUND\)/,
    );
    expect(typeof plugin.reload).toBe("function");
    expect(plugin.reload!()).toBeUndefined();
  });

  it("surfaces Telegram errors without echoing the token", async () => {
    const fakeFetch: TelegramFetch = async () => ({
      status: 400,
      body: { ok: false, error_code: 400, description: "Bad Request: chat not found" },
    });
    const plugin = createTelegramPlugins({ fetch: fakeFetch }).telegram(
      fakeApi({ token: TOKEN, chatId: "1" }),
    );
    await expect(plugin.call?.({ text: "x" })).rejects.toThrow(
      "Bad Request: chat not found",
    );
    const unauthorized = createTelegramPlugins({
      fetch: async () => ({
        status: 401,
        body: { ok: false, error_code: 401, description: "Unauthorized" },
      }),
    }).telegram(fakeApi({ token: TOKEN, chatId: "1" }));
    await expect(unauthorized.call?.({ text: "x" })).rejects.toThrow(
      /rejected the bot token/i,
    );
  });
});

describe("sendTelegramTest", () => {
  it("sends a test message that includes the default chat id", async () => {
    const bodies: unknown[] = [];
    const result = await sendTelegramTest(
      TOKEN,
      "253197306",
      {
        fetch: async (_url, init) => {
          bodies.push(JSON.parse(init.body ?? "{}"));
          return { status: 200, body: { ok: true, result: { message_id: 9 } } };
        },
      },
    );
    expect(result).toEqual({ ok: true, messageId: 9 });
    expect(bodies).toEqual([
      {
        chat_id: "253197306",
        text: "iHome test message (chat ID 253197306)",
      },
    ]);
  });

  it("rejects a missing chat id before calling Telegram", async () => {
    let called = false;
    await expect(
      sendTelegramTest(TOKEN, " ", {
        fetch: async () => {
          called = true;
          return { status: 200, body: { ok: true } };
        },
      }),
    ).rejects.toThrow(/chat id/i);
    expect(called).toBe(false);
  });
});

describe("detectTelegramChat", () => {
  it("returns the latest chat from getUpdates", async () => {
    const calls: { url: string; init: Parameters<TelegramFetch>[1] }[] = [];
    const result = await detectTelegramChat(TOKEN, {
      fetch: async (url, init) => {
        calls.push({ url, init });
        return {
          status: 200,
          body: {
            ok: true,
            result: [
              { message: { chat: { id: 111, first_name: "Franz" } } },
              { edited_message: { chat: { id: -222, title: "Family" } } },
            ],
          },
        };
      },
    });
    expect(result).toEqual({ chatId: "-222", title: "Family" });
    expect(calls).toEqual([
      {
        url: `https://api.telegram.org/bot${TOKEN}/getUpdates`,
        init: { method: "GET", headers: {} },
      },
    ]);
  });

  it("builds a title from the username or name when there is no chat title", async () => {
    const updates = {
      ok: true,
      result: [
        { message: { chat: { id: 111, username: "franz" } } },
        { message: { chat: { id: 222, first_name: "Anna", last_name: "M" } } },
      ],
    };
    expect(
      await detectTelegramChat(TOKEN, {
        fetch: async () => ({ status: 200, body: updates }),
      }),
    ).toEqual({ chatId: "222", title: "Anna M" });
    expect(
      await detectTelegramChat(TOKEN, {
        fetch: async () => ({
          status: 200,
          body: { ok: true, result: [updates.result[0]] },
        }),
      }),
    ).toEqual({ chatId: "111", title: "@franz" });
  });

  it("explains the polling conflict and empty updates", async () => {
    await expect(
      detectTelegramChat(TOKEN, {
        fetch: async () => ({
          status: 409,
          body: {
            ok: false,
            error_code: 409,
            description:
              "Conflict: terminated by other getUpdates request; make sure that only one bot instance is running",
          },
        }),
      }),
    ).rejects.toThrow(/old ioBroker Telegram adapter/i);
    await expect(
      detectTelegramChat(TOKEN, {
        fetch: async () => ({
          status: 200,
          body: { ok: true, result: [] },
        }),
      }),
    ).rejects.toThrow(/press Start/i);
    await expect(
      detectTelegramChat("", {
        fetch: async () => ({ status: 200, body: { ok: true, result: [] } }),
      }),
    ).rejects.toThrow(/token/i);
  });
});
