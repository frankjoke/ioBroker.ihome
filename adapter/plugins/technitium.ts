import { readFile } from "node:fs/promises";
import type { PluginFactory } from "../plugin-host";

const DEFAULT_TOKEN_FILE = "/etc/ihome/technitium.token";
const DEFAULT_URL = "http://127.0.0.1:5380";

/** The HTTP result shape the plugin needs; tests inject a fake. */
export type TechnitiumFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{ status: number; body: unknown }>;

export interface TechnitiumOptions {
  /** Defaults to `/etc/ihome/technitium.token`. */
  tokenFile?: string;
  /** Defaults to `TECHNITIUM_URL`, then `http://127.0.0.1:5380`. */
  url?: string;
  fetch?: TechnitiumFetch;
  env?: Record<string, string | undefined>;
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** A local HTTP call; the token is only ever sent in the header. */
async function defaultFetch(
  url: string,
  init: { headers: Record<string, string> },
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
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
  } finally {
    clearTimeout(timer);
  }
}

/** `TECHNITIUM_TOKEN` wins; otherwise the root-managed token file. */
async function readToken(options: TechnitiumOptions): Promise<string> {
  const env = options.env ?? process.env;
  const fromEnv = String(env.TECHNITIUM_TOKEN ?? "").trim();
  if (fromEnv) return fromEnv;
  const file = options.tokenFile ?? DEFAULT_TOKEN_FILE;
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    throw new Error(
      `Technitium token file ${file} is not readable: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const token = text.trim();
  if (!token) throw new Error(`Technitium token file ${file} is empty`);
  return token;
}

function minutesOf(payload: unknown): number {
  const raw = record(payload) ? Number(payload.minutes) : NaN;
  const minutes = Number.isFinite(raw) ? Math.round(raw) : 2;
  return Math.max(1, Math.min(60, minutes));
}

/** The shipped `technitium` plugin: pause the block lists for N minutes. */
export function createTechnitiumPlugins(
  options: TechnitiumOptions = {},
): Record<string, PluginFactory> {
  return {
    technitium: (api) => ({
      async call(payload: unknown): Promise<unknown> {
        const minutes = minutesOf(payload);
        const token = await readToken(options);
        const env = options.env ?? process.env;
        const base = String(
          options.url ?? env.TECHNITIUM_URL ?? DEFAULT_URL,
        ).replace(/\/+$/, "");
        const url = `${base}/api/settings/temporaryDisableBlocking?minutes=${minutes}`;
        const callFetch = options.fetch ?? defaultFetch;

        let response: { status: number; body: unknown };
        try {
          response = await callFetch(url, {
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch (error) {
          throw new Error(
            `Technitium is not reachable: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }

        const data = record(response.body) ? response.body : {};
        if (
          response.status < 200 ||
          response.status >= 300 ||
          data.status !== "ok"
        ) {
          const message =
            typeof data.errorMessage === "string" && data.errorMessage
              ? data.errorMessage
              : `Technitium returned HTTP ${response.status}`;
          api.log.warn(`pause failed: ${message}`);
          throw new Error(message);
        }

        const details = record(data.response) ? data.response : {};
        const till =
          typeof details.temporaryDisableBlockingTill === "string"
            ? details.temporaryDisableBlockingTill
            : "";
        api.log.info(
          `ad blocking paused for ${minutes} min${till ? ` until ${till}` : ""}`,
        );
        return { ok: true, minutes, till };
      },
    }),
  };
}
