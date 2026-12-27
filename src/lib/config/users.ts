import {
  isValidPin,
  pinDefProblem,
  type PinDef,
} from "#lib/config/pin-pattern.ts";

export type UserRole = "admin" | "config" | "ui" | "guest";
const ROLES = new Set<UserRole>(["admin", "config", "ui", "guest"]);

export interface IhomeUser {
  name: string;
  role: UserRole;
  enabled: boolean;
  notes?: string;
  token: string;
  pages?: string[];
  uiPin?: PinDef;
  configPin?: PinDef;
  brokerUser?: string;
  brokerPassword?: string;
  /** Base state id of this user's phone states, e.g. ihome.0.phone.<id>. */
  phone?: string;
  /** Base state id of this user's network presence states, e.g. ihome.0.network.<id>. */
  network?: string;
}

export interface UserListDocument {
  version: 1;
  updatedAt: number;
  users: IhomeUser[];
}

export const USER_LIST_VERSION = 1 as const;
export const USER_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export function validUserName(name: unknown): name is string {
  return typeof name === "string" && USER_NAME_PATTERN.test(name);
}

const STATE_BASE_PATTERN =
  /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){3,}$/;

/** A full state base path such as ihome.0.phone.<id> or ihome.0.network.<id>. */
export function validStateBase(value: unknown): value is string {
  return typeof value === "string" && STATE_BASE_PATTERN.test(value.trim());
}

function optionalStateBase(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return undefined;
  return STATE_BASE_PATTERN.test(text) ? text : null;
}

export function userNameProblem(
  users: IhomeUser[],
  name: string,
  exceptName?: string,
): string | null {
  const text = String(name ?? "").trim();
  if (!validUserName(text)) return "Use letters, digits, _ or - (no spaces or dots).";
  const except = (exceptName ?? "").toLowerCase();
  if (users.some((u) => u.name !== exceptName && u.name.toLowerCase() === text.toLowerCase() && u.name.toLowerCase() !== except)) {
    return "That name is already used.";
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function normalizePin(value: unknown): PinDef | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) return null;
  if (value.kind === "static") {
    if (typeof value.value !== "string" || !isValidPin(value.value)) return null;
    return { kind: "static", value: value.value };
  }
  if (value.kind === "variable") {
    if (typeof value.pattern !== "string") return null;
    const pin: PinDef = { kind: "variable", pattern: value.pattern };
    return pinDefProblem(pin) ? null : pin;
  }
  return null;
}

function normalizeUser(raw: unknown): IhomeUser | null {
  if (!isRecord(raw)) return null;
  if (!validUserName(raw.name)) return null;
  if (!ROLES.has(raw.role as UserRole)) return null;
  if (typeof raw.token !== "string" || !raw.token.trim()) return null;
  if (typeof raw.enabled !== "boolean") return null;
  if (raw.notes !== undefined && typeof raw.notes !== "string") return null;
  if (
    raw.pages !== undefined &&
    (!Array.isArray(raw.pages) || !raw.pages.every((p) => typeof p === "string"))
  )
    return null;
  const uiPin = normalizePin(raw.uiPin);
  const configPin = normalizePin(raw.configPin);
  if (uiPin === null || configPin === null) return null;
  if (raw.brokerUser !== undefined && typeof raw.brokerUser !== "string")
    return null;
  if (raw.brokerPassword !== undefined && typeof raw.brokerPassword !== "string")
    return null;
  const phone = optionalStateBase(raw.phone);
  const network = optionalStateBase(raw.network);
  if (phone === null || network === null) return null;
  return {
    name: raw.name,
    role: raw.role as UserRole,
    enabled: raw.enabled,
    ...(raw.notes ? { notes: raw.notes as string } : {}),
    token: raw.token,
    ...(raw.pages ? { pages: [...(raw.pages as string[])] } : {}),
    ...(uiPin ? { uiPin } : {}),
    ...(configPin ? { configPin } : {}),
    ...(raw.brokerUser ? { brokerUser: raw.brokerUser as string } : {}),
    ...(raw.brokerPassword
      ? { brokerPassword: raw.brokerPassword as string }
      : {}),
    ...(phone ? { phone } : {}),
    ...(network ? { network } : {}),
  };
}

export function userListProblem(doc: UserListDocument): string | null {
  if (!doc || doc.version !== USER_LIST_VERSION || !Array.isArray(doc.users))
    return "Unreadable user list.";
  const seen = new Set<string>();
  const phones = new Map<string, string>();
  const networks = new Map<string, string>();
  let admins = 0;
  for (const user of doc.users) {
    if (!validUserName(user.name)) return "A user name is invalid.";
    const key = user.name.toLowerCase();
    if (seen.has(key)) return `Duplicate user name: ${user.name}`;
    seen.add(key);
    if (user.phone !== undefined) {
      if (!validStateBase(user.phone))
        return `Invalid phone state base for ${user.name}.`;
      const phone = user.phone.trim();
      const owner = phones.get(phone);
      if (owner) return `Phone state base is already used by ${owner}.`;
      phones.set(phone, user.name);
    }
    if (user.network !== undefined) {
      if (!validStateBase(user.network))
        return `Invalid network state base for ${user.name}.`;
      const network = user.network.trim();
      const owner = networks.get(network);
      if (owner) return `Network state base is already used by ${owner}.`;
      networks.set(network, user.name);
    }
    if (!ROLES.has(user.role)) return `Unknown role for ${user.name}`;
    if (!user.token?.trim()) return `Missing token for ${user.name}`;
    if (user.role === "guest" && !user.uiPin)
      return "A guest needs a UI PIN.";
    if (user.role === "guest" && user.configPin)
      return "A guest cannot have a config PIN.";
    if (user.uiPin && pinDefProblem(user.uiPin))
      return `Invalid UI PIN for ${user.name}.`;
    if (user.configPin && pinDefProblem(user.configPin))
      return `Invalid config PIN for ${user.name}.`;
    if (!!user.brokerUser !== !!user.brokerPassword)
      return `ioBroker user and password must be set together for ${user.name}.`;
    if (user.role === "admin" && user.enabled) admins++;
  }
  if (admins < 1) return "Keep at least one enabled administrator.";
  return null;
}

export function parseUserList(raw: unknown): UserListDocument | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  if (value.version !== USER_LIST_VERSION || !Array.isArray(value.users))
    return null;
  if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt))
    return null;
  const users: IhomeUser[] = [];
  for (const entry of value.users) {
    const parsed = normalizeUser(entry);
    if (!parsed) return null;
    users.push(parsed);
  }
  const doc: UserListDocument = {
    version: USER_LIST_VERSION,
    updatedAt: value.updatedAt,
    users,
  };
  return userListProblem(doc) ? null : doc;
}

export function generateToken(): string {
  const bytes = new Uint8Array(24);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = (Math.random() * 256) | 0;
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function makeUser(name: string, role: UserRole = "ui"): IhomeUser {
  return {
    name,
    role,
    enabled: true,
    token: generateToken(),
  };
}

export function seedUserDocument(
  now: number,
  token: string,
): UserListDocument {
  return {
    version: USER_LIST_VERSION,
    updatedAt: now,
    users: [
      {
        name: "admin",
        role: "admin",
        enabled: true,
        token,
      },
    ],
  };
}

export function userByToken(
  users: IhomeUser[],
  token: string,
): IhomeUser | undefined {
  const wanted = String(token ?? "").trim();
  if (!wanted) return undefined;
  return users.find((u) => u.enabled && u.token === wanted);
}

export function userByName(
  users: IhomeUser[],
  name: string,
): IhomeUser | undefined {
  const wanted = String(name ?? "").trim().toLowerCase();
  if (!wanted) return undefined;
  return users.find((u) => u.enabled && u.name.toLowerCase() === wanted);
}

export function defaultLocalUser(users: IhomeUser[]): IhomeUser | undefined {
  return users.find((u) => u.enabled && u.role === "admin");
}

export function visiblePages<T extends { id: string }>(
  user: IhomeUser | null,
  pages: T[],
): T[] {
  if (!user) return [];
  if (user.role !== "guest") return [...pages];
  const allowed = new Set(user.pages ?? []);
  return pages.filter((page) => allowed.has(page.id));
}

export function canConfigure(user: IhomeUser | null): boolean {
  return !!user && user.enabled && (user.role === "admin" || user.role === "config");
}

export function canAdmin(user: IhomeUser | null): boolean {
  return !!user && user.enabled && user.role === "admin";
}

const CONFIG_ROUTES = new Set([
  "/ui",
  "/states",
  "/variables",
  "/templates",
  "/logic",
  "/formulas",
]);
const ADMIN_ROUTES = ["/server", "/plugins", "/setup", "/admin", "/plugin/"];
const CONFIG_SETTINGS_TABS = [
  "interface",
  "pages",
  "templates",
  "icons",
];

export function routeAllowed(user: IhomeUser | null, routeId: string): boolean {
  if (!user || !user.enabled) return false;
  const [route, query = ""] = String(routeId ?? "/").split("?");
  if (route === "/" || route.startsWith("/p/")) return true;
  if (user.role === "admin") return true;
  if (user.role === "config") {
    if (CONFIG_ROUTES.has(route)) return true;
    if (route === "/tool/workbench") return true;
    if (route === "/tool/settings") {
      const tab = new URLSearchParams(query).get("tab") || "interface";
      return CONFIG_SETTINGS_TABS.includes(tab);
    }
  }
  if (ADMIN_ROUTES.some((prefix) => route === prefix || route.startsWith(prefix)))
    return false;
  if (route.startsWith("/tool/")) return false;
  return false;
}

export interface IdentityResult {
  user: IhomeUser | null;
  denied: boolean;
  tokenToStore?: string;
  localUserToStore?: string;
  reason:
    | "token"
    | "stored-token"
    | "local-user"
    | "stored-local-user"
    | "local-default"
    | "denied";
}

export function resolveIdentity(args: {
  users: IhomeUser[];
  search: string;
  storedToken: string;
  storedLocalUser?: string;
  local: boolean;
}): IdentityResult {
  const denied: IdentityResult = {
    user: null,
    denied: true,
    reason: "denied",
  };
  const byToken = (token: string) =>
    String(token ?? "").trim()
      ? args.users.find((u) => u.token === String(token).trim())
      : undefined;
  const byName = (name: string) => {
    const wanted = String(name ?? "").trim().toLowerCase();
    return wanted
      ? args.users.find((u) => u.name.toLowerCase() === wanted)
      : undefined;
  };
  const params = new URLSearchParams(String(args.search ?? ""));
  const tokenParam = (params.get("token") ?? "").trim();
  if (tokenParam) {
    const user = byToken(tokenParam);
    if (user?.enabled)
      return {
        user,
        denied: false,
        tokenToStore: tokenParam,
        reason: "token",
      };
    // A disabled user's token is a deliberate deny, not an unknown token that
    // may fall back to the local default admin.
    if (user || !args.local) return denied;
  }
  if (args.local) {
    const nameParam = (params.get("user") ?? "").trim();
    if (nameParam) {
      const named = byName(nameParam);
      if (named?.enabled)
        return {
          user: named,
          denied: false,
          localUserToStore: named.name,
          reason: "local-user",
        };
      if (named) return denied;
    }
    if (args.storedLocalUser) {
      const remembered = byName(args.storedLocalUser);
      if (remembered?.enabled)
        return {
          user: remembered,
          denied: false,
          reason: "stored-local-user",
        };
      if (remembered) return denied;
    }
    const stored = byToken(args.storedToken);
    if (stored && !stored.enabled) return denied;
    const fallback = defaultLocalUser(args.users);
    return fallback
      ? { user: fallback, denied: false, reason: "local-default" }
      : denied;
  }
  if (args.storedToken) {
    const stored = byToken(args.storedToken);
    if (stored?.enabled)
      return { user: stored, denied: false, reason: "stored-token" };
  }
  return denied;
}

function normalizeBase(path: string): string {
  const text = String(path ?? "/").trim() || "/";
  return `/${text.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/+/, "/");
}

/** iPlugin hosts pass an absolute base URL; strip it back to the mount path. */
function basePathOf(basePath: string): string {
  const raw = String(basePath ?? "/").trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      return normalizeBase(new URL(raw).pathname);
    } catch {
      return "/";
    }
  }
  return normalizeBase(raw);
}

export function buildUserLinks(args: {
  origin: string;
  basePath: string;
  publicUrl?: string;
  user: IhomeUser;
}): { external: string; local: string } {
  const base = basePathOf(args.basePath);
  const origin = String(args.origin ?? "").replace(/\/+$/, "");
  const publicBase = String(args.publicUrl ?? "").trim().replace(/\/+$/, "") || origin;
  const token = encodeURIComponent(args.user.token);
  const name = encodeURIComponent(args.user.name);
  return {
    external: `${publicBase}${base}?token=${token}`,
    local: `${origin}${base}?user=${name}`,
  };
}

export function userStateFrom(namespace: string, userName?: string): string {
  const ns = String(namespace ?? "").trim();
  const name = String(userName ?? "").trim();
  return name && ns ? `${ns}.${name}` : ns;
}
