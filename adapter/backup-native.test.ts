import { describe, it, expect, vi, afterEach } from "vitest";
import { PendingNativeConfig, replyAndFlushNative } from "./backup-native";

afterEach(() => {
  vi.useRealTimers();
});

describe("backup native config flush", () => {
  it("coalesces setNative calls and writes only after the reply", async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    const pending = new PendingNativeConfig();
    pending.set({ vapidPublicKey: "old", plugins: [] });
    pending.set({ vapidPublicKey: "new", plugins: [{ id: "clock" }] });

    replyAndFlushNative({
      result: { ok: true, applied: ["plugins", "server"] },
      pending,
      reply: () => events.push("reply"),
      write: async (native) => {
        events.push(["write", native]);
      },
    });

    expect(events).toEqual(["reply"]);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(299);
    expect(events).toEqual(["reply"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual([
      "reply",
      ["write", { vapidPublicKey: "new", plugins: [{ id: "clock" }] }],
    ]);
  });

  it("discards a pending native write when apply failed", async () => {
    vi.useFakeTimers();
    const events: unknown[] = [];
    const pending = new PendingNativeConfig();
    pending.set({ vapidPublicKey: "new" });

    replyAndFlushNative({
      result: { ok: false, error: "server: failed", applied: ["plugins"] },
      pending,
      reply: () => events.push("reply"),
      write: async () => {
        events.push("write");
      },
    });

    await vi.advanceTimersByTimeAsync(1000);
    expect(events).toEqual(["reply"]);
    expect(pending.take()).toBeUndefined();
  });

  it("does not schedule anything without a pending native change", async () => {
    vi.useFakeTimers();
    const reply = vi.fn();
    const write = vi.fn(async () => undefined);
    replyAndFlushNative({
      result: { ok: true, applied: ["ui"] },
      pending: new PendingNativeConfig(),
      reply,
      write,
    });
    expect(reply).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).not.toHaveBeenCalled();
  });

  it("reports a failed native write through onError", async () => {
    vi.useFakeTimers();
    const errors: string[] = [];
    const pending = new PendingNativeConfig();
    pending.set({ a: 1 });
    replyAndFlushNative({
      result: { ok: true, applied: ["server"] },
      pending,
      reply: () => undefined,
      write: async () => {
        throw new Error("update failed");
      },
      onError: (error) => errors.push(String(error)),
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(errors).toEqual(["Error: update failed"]);
  });
});
