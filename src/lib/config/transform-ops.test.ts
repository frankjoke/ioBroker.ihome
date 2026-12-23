import { describe, it, expect } from "vitest";
import { runStep, resolveJsonPath } from "#lib/config/transform-ops.ts";

describe("runStep scale", () => {
  it("maps the input range to the output range", () => {
    expect(
      runStep({ kind: "scale", inMin: 0, inMax: 100, outMin: 0, outMax: 1 }, 50)
        .value,
    ).toBe(0.5);
  });
  it("clamps when clamp is not false", () => {
    expect(
      runStep(
        { kind: "scale", inMin: 0, inMax: 100, outMin: 0, outMax: 1 },
        200,
      ).value,
    ).toBe(1);
  });
  it("does not divide by zero when inMin === inMax", () => {
    expect(
      runStep({ kind: "scale", inMin: 5, inMax: 5, outMin: 7, outMax: 9 }, 5)
        .value,
    ).toBe(7);
  });
  it("rounds to the given number of decimals", () => {
    expect(
      runStep(
        { kind: "scale", inMin: 0, inMax: 3, outMin: 0, outMax: 1, round: 2 },
        1,
      ).value,
    ).toBe(0.33);
  });
  it("ignores an out-of-range round instead of throwing", () => {
    const r = runStep(
      { kind: "scale", inMin: 0, inMax: 100, outMin: 0, outMax: 1, round: -1 },
      50,
    );
    expect(r.value).toBe(0.5);
  });
});

describe("runStep map", () => {
  it("maps known keys", () => {
    expect(
      runStep({ kind: "map", map: { ON: true, OFF: false } }, "ON").value,
    ).toBe(true);
  });
  it("passes unknown keys through", () => {
    expect(runStep({ kind: "map", map: { ON: true } }, "X").value).toBe("X");
  });
});

describe("runStep formula", () => {
  it("evaluates a valid expression", () => {
    expect(runStep({ kind: "formula", expr: "x*2+1" }, 3).value).toBe(7);
  });
  it("falls back to the raw value and reports an error on invalid syntax", () => {
    const r = runStep({ kind: "formula", expr: "x*" }, 3);
    expect(r.value).toBe(3);
    expect(r.error).toBeTruthy();
  });
  it("falls back to the raw value and reports an error on a runtime throw", () => {
    const r = runStep({ kind: "formula", expr: "x.foo.bar" }, 3);
    expect(r.value).toBe(3);
    expect(r.error).toBeTruthy();
  });
});

describe("runStep jsonpath", () => {
  it("extracts a nested value", () => {
    expect(
      runStep({ kind: "jsonpath", path: "a.b" }, { a: { b: 42 } }).value,
    ).toBe(42);
  });
  it("extracts an array index", () => {
    expect(
      runStep({ kind: "jsonpath", path: "s[0].v" }, { s: [{ v: 9 }] }).value,
    ).toBe(9);
  });
  it("returns the original value when the path is missing", () => {
    expect(
      runStep({ kind: "jsonpath", path: "a.z" }, { a: { b: 1 } }).value,
    ).toEqual({ a: { b: 1 } });
  });
});

describe("resolveJsonPath", () => {
  it("returns undefined for a missing segment", () => {
    expect(resolveJsonPath({ a: 1 }, "a.b")).toBeUndefined();
  });
});
