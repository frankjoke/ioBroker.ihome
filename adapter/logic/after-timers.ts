import { parseDuration } from "./duration";

/** Node's setTimeout limit; larger delays would fire immediately. */
export const AFTER_MAX_DELAY_MS = 2_147_483_647;
export const AFTER_MAX_PENDING = 100;

/** Parse an `after` delay: milliseconds number or a duration string like "10s". */
export function parseAfterDelay(raw: unknown): number {
  let ms: number;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) {
      throw new Error("after needs a finite non-negative millisecond delay");
    }
    ms = Math.floor(raw);
  } else if (typeof raw === "string") {
    const parsed = parseDuration(raw);
    if (parsed === null) {
      throw new Error('after needs a duration like "10s" or milliseconds');
    }
    ms = parsed;
  } else {
    throw new Error('after needs a duration like "10s" or milliseconds');
  }
  if (ms > AFTER_MAX_DELAY_MS) {
    throw new Error(`after delay is too long (max ${AFTER_MAX_DELAY_MS} ms)`);
  }
  return ms;
}

export interface AfterTimers {
  schedule(delayMs: number, run: () => void, depth: number): number | undefined;
  cancel(handle: number): boolean;
  stop(): void;
  pending(): number;
}

/** Per-logic one-shot callbacks; cleared on logic stop/update. */
export function createAfterTimers(deps: {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(handle: number): void;
  isStarted(): boolean;
  fire(run: () => void, depth: number): void;
}): AfterTimers {
  let nextHandle = 1;
  const timers = new Map<
    number,
    { native: number; run: () => void; depth: number }
  >();
  return {
    schedule(delayMs, run, depth) {
      if (timers.size >= AFTER_MAX_PENDING) return undefined;
      const handle = nextHandle++;
      const native = deps.setTimeout(() => {
        const entry = timers.get(handle);
        if (!entry) return;
        timers.delete(handle);
        if (!deps.isStarted()) return;
        deps.fire(entry.run, entry.depth);
      }, delayMs);
      timers.set(handle, { native, run, depth });
      return handle;
    },
    cancel(handle) {
      const entry = timers.get(handle);
      if (!entry) return false;
      timers.delete(handle);
      deps.clearTimeout(entry.native);
      return true;
    },
    stop() {
      for (const entry of timers.values()) deps.clearTimeout(entry.native);
      timers.clear();
    },
    pending() {
      return timers.size;
    },
  };
}
