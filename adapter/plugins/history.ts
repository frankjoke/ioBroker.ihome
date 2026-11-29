import type { PluginApi } from "../plugin-api";
import type { PluginFactory } from "../plugin-host";

/** A row as the history adapters return it. */
interface HistoryRow {
  val?: unknown;
  ts?: unknown;
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** The history adapter configured for a state, or undefined. */
function configuredAdapter(object: unknown): string | undefined {
  const common = record(object) ? object.common : undefined;
  const custom = record(common) ? common.custom : undefined;
  if (!record(custom)) return undefined;
  return Object.keys(custom)
    .filter(
      (key) =>
        /^(history|influxdb|sql)\.\d+$/.test(key) &&
        record(custom[key]) &&
        (custom[key] as Record<string, unknown>).enabled !== false,
    )
    .sort()[0];
}

/** Normalize the adapter replies: array, `{ result: [...] }`, `{ rows: [...] }`. */
function rowsOf(reply: unknown): HistoryRow[] {
  if (Array.isArray(reply)) return reply as HistoryRow[];
  if (!record(reply)) return [];
  if (Array.isArray(reply.result)) return reply.result as HistoryRow[];
  if (Array.isArray(reply.rows)) return reply.rows as HistoryRow[];
  if (record(reply.result) && Array.isArray(reply.result.rows)) {
    return reply.result.rows as HistoryRow[];
  }
  return [];
}

/** A read-only history lookup for logic code. */
export function createHistoryPlugins(): Record<string, PluginFactory> {
  return {
    "history.at": (api: PluginApi) => ({
      async call(payload: unknown) {
        if (!record(payload)) {
          throw new Error("history.at needs { id, at }");
        }
        const id = typeof payload.id === "string" ? payload.id.trim() : "";
        const at = payload.at;
        if (!id || !id.includes(".")) {
          throw new Error("history.at needs a state id");
        }
        if (typeof at !== "number" || !Number.isFinite(at)) {
          throw new Error("history.at needs a finite epoch-millisecond time");
        }
        const requested =
          typeof payload.adapter === "string"
            ? payload.adapter.trim()
            : undefined;
        const adapter =
          requested || configuredAdapter(await api.objects.getForeign(id));
        if (!adapter) {
          throw new Error(`no history adapter configured for ${id}`);
        }
        const reply = await api.sendTo(adapter, "getHistory", {
          id,
          options: {
            start: at - 24 * 60 * 60 * 1000,
            end: at,
            limit: 1,
            returnNewestEntries: true,
            aggregate: "none",
          },
        });
        const rows = rowsOf(reply);
        const last = rows[rows.length - 1];
        if (!last) return null;
        const value = Number(last.val);
        if (!Number.isFinite(value)) return null;
        return {
          val: value,
          ts: typeof last.ts === "number" ? last.ts : undefined,
          adapter,
        };
      },
    }),
  };
}
