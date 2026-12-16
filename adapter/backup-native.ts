// Native config changes from a backup restore are persisted only after the
// apply reply, once, coalescing plugin/server snapshots into the final native.

export class PendingNativeConfig {
  private pending?: Record<string, unknown>;

  set(next: Record<string, unknown>): void {
    this.pending = structuredClone(next);
  }

  take(): Record<string, unknown> | undefined {
    const next = this.pending;
    this.pending = undefined;
    return next;
  }
}

export function replyAndFlushNative(options: {
  result: unknown;
  pending: PendingNativeConfig;
  reply: () => void;
  write: (native: Record<string, unknown>) => Promise<unknown>;
  delayMs?: number;
  onError?: (error: unknown) => void;
}): void {
  const ok =
    options.result != null &&
    typeof options.result === "object" &&
    (options.result as { ok?: unknown }).ok === true;
  const native = options.pending.take();
  options.reply();
  if (!ok || !native) return;
  setTimeout(() => {
    void options.write(native).catch((error) => options.onError?.(error));
  }, options.delayMs ?? 300);
}
