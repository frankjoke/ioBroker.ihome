// Built-in Telegram plugin: sends messages through the official Bot API.
// The bot token and chat id live in the plugin's settings; detecting a chat
// calls getUpdates on the adapter side so the token never needs the browser.

import type { PluginFactory } from "../plugin-host";
import type { PluginApi } from "../plugin-api";

const API_BASE = "https://api.telegram.org/bot";
const DEFAULT_TIMEOUT_MS = 10_000;

export interface TelegramFetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export type TelegramFetch = (
  url: string,
  init: TelegramFetchInit,
) => Promise<{ status: number; body: unknown }>;

export interface TelegramOptions {
  fetch?: TelegramFetch;
  timeoutMs?: number;
}

export interface TelegramChatDetection {
  chatId: string;
  title?: string;
}

export interface TelegramSendSettings {
  token?: unknown;
  chatId?: unknown;
  parseMode?: unknown;
  silent?: unknown;
}

export interface TelegramSendResult {
  ok: true;
  messageId: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function networkError(error: unknown): Error {
  const cause =
    error instanceof Error
      ? (error as Error & { cause?: { code?: unknown; message?: unknown } })
          .cause
      : undefined;
  const detail =
    typeof cause?.code === "string" && cause.code
      ? `${messageOf(error)} (${cause.code})`
      : typeof cause?.message === "string" && cause.message
        ? `${messageOf(error)} (${cause.message})`
        : messageOf(error);
  return new Error(`Telegram is not reachable: ${detail}`);
}

function tokenOf(raw: unknown, emptyMessage: string): string {
  const token = typeof raw === "string" ? raw.trim() : "";
  if (!token) throw new Error(emptyMessage);
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error("The Telegram bot token looks invalid.");
  }
  return token;
}

function chatIdOf(raw: unknown): string {
  return typeof raw === "number"
    ? String(raw)
    : typeof raw === "string"
      ? raw.trim()
      : "";
}

async function defaultFetch(
  url: string,
  init: TelegramFetchInit,
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, body };
  } catch (error) {
    throw networkError(error);
  } finally {
    clearTimeout(timer);
  }
}

function fetcher(
  options: TelegramOptions,
): (url: string, init: TelegramFetchInit) => Promise<{ status: number; body: unknown }> {
  return (
    options.fetch ??
    ((url, init) =>
      defaultFetch(url, init, options.timeoutMs ?? DEFAULT_TIMEOUT_MS))
  );
}

function descriptionOf(body: Record<string, unknown>): string {
  return typeof body.description === "string" ? body.description : "";
}

function apiError(status: number, body: unknown): Error {
  const data = isRecord(body) ? body : {};
  if (status === 401 || data.error_code === 401) {
    return new Error("Telegram rejected the bot token.");
  }
  const description = descriptionOf(data);
  return new Error(`Telegram API: ${description || `HTTP ${status}`}`);
}

function chatFromUpdate(update: unknown): Record<string, unknown> | null {
  if (!isRecord(update)) return null;
  const message = isRecord(update.message)
    ? update.message
    : isRecord(update.edited_message)
      ? update.edited_message
      : isRecord(update.channel_post)
        ? update.channel_post
        : null;
  return message && isRecord(message.chat) ? message.chat : null;
}

function chatTitle(chat: Record<string, unknown>): string | undefined {
  for (const key of ["title", "username"] as const) {
    const value = chat[key];
    if (typeof value === "string" && value.trim()) {
      return key === "username" ? `@${value.trim()}` : value.trim();
    }
  }
  const parts = [chat.first_name, chat.last_name].filter(
    (part): part is string => typeof part === "string" && !!part.trim(),
  );
  return parts.length ? parts.map((part) => part.trim()).join(" ") : undefined;
}

async function callTelegram(
  url: string,
  init: TelegramFetchInit,
  callFetch: (url: string, init: TelegramFetchInit) => Promise<{ status: number; body: unknown }>,
): Promise<{ status: number; body: unknown }> {
  try {
    return await callFetch(url, init);
  } catch (error) {
    if (error instanceof Error && /not reachable/.test(error.message)) {
      throw error;
    }
    throw networkError(error);
  }
}

/** Read the latest chat that messaged the bot (getUpdates). */
export async function detectTelegramChat(
  rawToken: unknown,
  options: TelegramOptions = {},
): Promise<TelegramChatDetection> {
  const token = tokenOf(rawToken, "Enter the Telegram bot token first.");
  const response = await callTelegram(
    `${API_BASE}${token}/getUpdates`,
    { method: "GET", headers: {} },
    fetcher(options),
  );
  const data = isRecord(response.body) ? response.body : {};
  const description = descriptionOf(data);
  if (
    response.status === 409 ||
    data.error_code === 409 ||
    /getUpdates/i.test(description) ||
    /terminated by other/i.test(description)
  ) {
    throw new Error(
      "Telegram returned 409: another client or webhook is blocking getUpdates (disable the old ioBroker Telegram adapter) and try again.",
    );
  }
  if (response.status < 200 || response.status >= 300 || data.ok !== true) {
    throw apiError(response.status, response.body);
  }
  const updates = Array.isArray(data.result) ? data.result : [];
  for (let index = updates.length - 1; index >= 0; index -= 1) {
    const chat = chatFromUpdate(updates[index]);
    if (!chat) continue;
    if (typeof chat.id !== "number" && typeof chat.id !== "string") continue;
    const chatId = String(chat.id);
    const title = chatTitle(chat);
    return { chatId, ...(title ? { title } : {}) };
  }
  throw new Error(
    "No chat found — open the bot in Telegram, press Start, send a message, then try again.",
  );
}

/** Send one Telegram message with explicit settings (plugin call or test). */
export async function sendTelegramMessage(
  settings: TelegramSendSettings,
  payload: unknown,
  options: TelegramOptions = {},
): Promise<TelegramSendResult> {
  const token = tokenOf(
    settings.token,
    "Telegram bot token is not configured.",
  );
  const request = isRecord(payload) ? payload : {};
  const text = typeof request.text === "string" ? request.text : "";
  if (!text.trim()) throw new Error("Telegram message text is required.");
  const chatId =
    chatIdOf(request.chatId) ||
    chatIdOf(settings.chatId);
  if (!chatId) throw new Error("Telegram chat ID is not configured.");
  const rawParse =
    typeof request.parseMode === "string"
      ? request.parseMode
      : settings.parseMode;
  const parseMode =
    typeof rawParse === "string" &&
    ["HTML", "MarkdownV2"].includes(rawParse.trim())
      ? rawParse.trim()
      : undefined;
  const silent =
    typeof request.silent === "boolean"
      ? request.silent
      : settings.silent === true;
  const body = {
    chat_id: chatId,
    text,
    ...(parseMode ? { parse_mode: parseMode } : {}),
    ...(silent ? { disable_notification: true } : {}),
  };
  const response = await callTelegram(
    `${API_BASE}${token}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    fetcher(options),
  );
  const data = isRecord(response.body) ? response.body : {};
  if (response.status < 200 || response.status >= 300 || data.ok !== true) {
    throw apiError(response.status, response.body);
  }
  const messageId =
    isRecord(data.result) && typeof data.result.message_id === "number"
      ? data.result.message_id
      : null;
  return { ok: true, messageId };
}

/** Send the settings test message; the text names the default chat id. */
export async function sendTelegramTest(
  rawToken: unknown,
  rawChatId: unknown,
  options: TelegramOptions = {},
): Promise<TelegramSendResult> {
  const chatId = chatIdOf(rawChatId);
  if (!chatId) throw new Error("Telegram chat ID is not configured.");
  return await sendTelegramMessage(
    { token: rawToken, chatId },
    { text: `iHome test message (chat ID ${chatId})` },
    options,
  );
}

export function createTelegramPlugins(
  options: TelegramOptions = {},
): Record<string, PluginFactory> {
  return {
    telegram: (api: PluginApi) => ({
      async call(payload: unknown): Promise<TelegramSendResult> {
        const result = await sendTelegramMessage(api.settings, payload, options);
        api.log.info("message sent");
        return result;
      },
      reload: () => undefined,
    }),
  };
}
