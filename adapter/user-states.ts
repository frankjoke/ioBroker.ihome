// Mirrors the user list document into per-user states under `user.<name>` and
// one tracked-user list for the presence logics. Pure parsing stays testable.

export interface SyncedUser {
  name: string;
  phone: string;
  network: string;
}

export interface TrackedUser extends SyncedUser {
  message: string;
}

export interface UserStatesPlan {
  users: SyncedUser[];
  tracked: TrackedUser[];
}

const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const STATE_BASE = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){3,}$/;

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function base(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return STATE_BASE.test(text) ? text : "";
}

export function parseUserStates(raw: unknown, namespace: string): UserStatesPlan {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return { users: [], tracked: [] };
    }
  }
  if (!record(value) || !Array.isArray(value.users)) {
    return { users: [], tracked: [] };
  }
  const ns = String(namespace ?? "").trim() || "ihome.0";
  const users: SyncedUser[] = [];
  const tracked: TrackedUser[] = [];
  const seen = new Set<string>();
  for (const entry of value.users) {
    if (!record(entry)) continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!NAME.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (entry.enabled === false) continue;
    const phone = base(entry.phone);
    const network = base(entry.network);
    users.push({ name, phone, network });
    if (phone) {
      tracked.push({
        name,
        phone,
        network,
        message: `${ns}.user.${name}.message`,
      });
    }
  }
  return { users, tracked };
}
