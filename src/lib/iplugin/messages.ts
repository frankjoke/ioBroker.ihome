import { TOOL_QUERY_KEYS } from "./tool-links";

export type IPluginMessage =
  | { type: "ready"; id: string }
  | { type: "navigate"; path: string }
  | { type: "error"; message: string }
  | { type: "query"; query: Record<string, string> };

export type HostMessage =
  | { type: "theme"; dark: boolean }
  | { type: "pinUnlocked" }
  | { type: "settingsChanged" }
  | { type: "selectTab"; tab: string };

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** Only paths inside the main UI are allowed; external URLs and // are not. */
export function safeNavigatePath(path: string): string | null {
  if (typeof path !== "string") return null;
  if (!path.startsWith("/")) return null;
  if (path.startsWith("//") || path.startsWith("/\\")) return null;
  return path;
}

export function isIPluginMessage(value: unknown): value is IPluginMessage {
  if (!record(value)) return false;
  if (value.type === "ready") {
    return typeof value.id === "string" && value.id.length > 0;
  }
  if (value.type === "navigate") {
    return (
      typeof value.path === "string" && safeNavigatePath(value.path) !== null
    );
  }
  if (value.type === "error") {
    return typeof value.message === "string" && value.message.length > 0;
  }
  if (value.type === "query") {
    if (!record(value.query)) return false;
    return Object.entries(value.query).every(
      ([key, entry]) =>
        (TOOL_QUERY_KEYS as readonly string[]).includes(key) &&
        typeof entry === "string" &&
        entry.length <= 200,
    );
  }
  return false;
}

export function isHostMessage(value: unknown): value is HostMessage {
  if (!record(value)) return false;
  if (value.type === "theme") return typeof value.dark === "boolean";
  if (value.type === "selectTab") {
    return (
      typeof value.tab === "string" &&
      value.tab.length > 0 &&
      value.tab.length <= 40
    );
  }
  return value.type === "pinUnlocked" || value.type === "settingsChanged";
}
