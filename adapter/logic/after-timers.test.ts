import { describe, expect, it } from "vitest";
import {
  AFTER_MAX_DELAY_MS,
  AFTER_MAX_PENDING,
  createAfterTimers,
  parseAfterDelay,
} from "./after-timers";

describe("parseAfterDelay", () => {
  it("accepts duration strings and millisecond numbers", () => {
    expect(parseAfterDelay("100ms")).toBe(100);
    expect(parseAfterDelay("90s")).toBe(90_000);
    expect(parseAfterDelay("2m")).toBe(120_000);
    expect(parseAfterDelay("1h")).toBe(3_600_000);
    expect(parseAfterDelay(1500)).toBe(1500);
    expect(parseAfterDelay(0)).toBe(0);
  });

  it("rejects invalid or negative delays and too long delays", () => {
    expect(() => parseAfterDelay("soon")).toThrow(/duration|millisecond/i);
    expect(() => parseAfterDelay(-1)).toThrow(/non-negative|millisecond/i);
    expect(() => parseAfterDelay(Number.NaN)).toThrow(/finite|millisecond/i);
    expect(() => parseAfterDelay(Number.POSITIVE_INFINITY)).toThrow(
      /finite|millisecond/i,
    );
    expect(() => parseAfterDelay(AFTER_MAX_DELAY_MS + 1)).toThrow(/too long/i);
  });
});

describe("createAfterTimers", () => {
  it("fires once with depth, cancels, and clears on stop", () => {
    let next = 1;
    const native = new Map<number, () => void>();
    const fired: Array<{ run: () => void; depth: number }> = [];
    let started = true;
    const timers = createAfterTimers({
      setTimeout(fn) {
        const handle = next++;
        native.set(handle, fn);
        return handle;
      },
      clearTimeout(handle) {
        native.delete(handle);
      },
      isStarted: () => started,
      fire: (run, depth) => fired.push({ run, depth }),
    });
    const run = () => {};
    const handle = timers.schedule(1000, run, 3);
    expect(handle).toBeTypeOf("number");
    expect(timers.pending()).toBe(1);
    timers.cancel(handle!);
    expect(timers.pending()).toBe(0);
    expect(native.size).toBe(0);

    const second = timers.schedule(1000, run, 4);
    expect(second).toBeTypeOf("number");
    const fn = [...native.values()][0];
    native.clear();
    fn();
    expect(fired).toEqual([{ run, depth: 4 }]);
    expect(timers.pending()).toBe(0);

    timers.schedule(1000, run, 5);
    started = false;
    timers.stop();
    expect(timers.pending()).toBe(0);
  });

  it("caps pending timers", () => {
    let next = 1;
    const timers = createAfterTimers({
      setTimeout: () => next++,
      clearTimeout: () => {},
      isStarted: () => true,
      fire: () => {},
    });
    for (let i = 0; i < AFTER_MAX_PENDING; i++)
      expect(timers.schedule(1000, () => {}, 0)).toBeTypeOf("number");
    expect(timers.schedule(1000, () => {}, 0)).toBeUndefined();
  });
});
