import { timingSafeEqual } from "node:crypto";

export interface McpSettings {
  bind: string;
  port: number;
  path: string;
  token: string;
  allowWrites: boolean;
  backupDir: string;
}

export const DEFAULT_MCP_BIND = "127.0.0.1";
export const DEFAULT_MCP_PORT = 8098;
export const DEFAULT_MCP_PATH = "/mcp";
export const DEFAULT_MCP_BACKUP_DIR =
  "/opt/iobroker/iobroker-data/files/ihome.meta/mcp/backups";

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function normalizePath(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_MCP_PATH;
  }
  if (typeof value !== "string") throw new Error("path must be text");
  let path = value.trim();
  if (!path) return DEFAULT_MCP_PATH;
  if (!path.startsWith("/")) path = `/${path}`;
  if (/\s/.test(path) || path.includes("..")) {
    throw new Error("path must not contain whitespace or ..");
  }
  path = path.replace(/\/+$/, "") || "/";
  return path;
}

export function parseMcpSettings(raw: unknown): McpSettings {
  const settings = record(raw) ? raw : {};
  const bind =
    typeof settings.bind === "string" && settings.bind.trim()
      ? settings.bind.trim()
      : DEFAULT_MCP_BIND;
  const portValue = settings.port;
  let port = DEFAULT_MCP_PORT;
  if (portValue !== undefined && portValue !== null && portValue !== "") {
    const parsed = typeof portValue === "number" ? portValue : Number(portValue);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
      throw new Error("port must be an integer 1-65535");
    }
    port = parsed;
  }
  if (typeof settings.token !== "string" && settings.token !== undefined) {
    throw new Error("token must be text");
  }
  const token =
    typeof settings.token === "string" ? settings.token.trim() : "";
  if (
    typeof settings.backupDir !== "string" &&
    settings.backupDir !== undefined
  ) {
    throw new Error("backupDir must be text");
  }
  const backupDir =
    typeof settings.backupDir === "string" && settings.backupDir.trim()
      ? settings.backupDir.trim()
      : DEFAULT_MCP_BACKUP_DIR;
  return {
    bind,
    port,
    path: normalizePath(settings.path),
    token,
    allowWrites: settings.allowWrites === true,
    backupDir,
  };
}

export function isLoopbackBind(bind: string): boolean {
  const value = bind.trim().toLowerCase();
  return (
    value === "127.0.0.1" ||
    value === "localhost" ||
    value === "::1" ||
    value === "[::1]"
  );
}

export function mcpConfigProblem(settings: McpSettings): string | null {
  if (!isLoopbackBind(settings.bind) && !settings.token) {
    return "A bearer token is required when the bind address is not loopback.";
  }
  return null;
}

export function authorized(
  header: string | string[] | undefined,
  token: string,
): boolean {
  if (!token) return true;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return false;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  if (!match) return false;
  const given = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(token, "utf8");
  return (
    given.length === expected.length && timingSafeEqual(given, expected)
  );
}

export function normalizeRequestPath(url: string | undefined): string {
  try {
    const pathname = new URL(url ?? "/", "http://localhost").pathname;
    return pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "/";
  }
}
