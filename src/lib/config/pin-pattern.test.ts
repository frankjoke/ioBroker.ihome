import { expect, it } from "vitest";
import {
  derivePin,
  isValidPin,
  pinDefProblem,
  pinStillValid,
  type PinDef,
} from "#lib/config/pin-pattern.ts";

const at = (year: number, month: number, day: number, hour = 0) =>
  new Date(year, month - 1, day, hour, 0, 0, 0);

it("validates static pins as 4-6 digits", () => {
  expect(isValidPin("1234")).toBe(true);
  expect(isValidPin("123456")).toBe(true);
  expect(isValidPin("123")).toBe(false);
  expect(isValidPin("1234567")).toBe(false);
  expect(isValidPin("12a4")).toBe(false);
  expect(pinDefProblem({ kind: "static", value: "123" })).toMatch(/4-6/);
  expect(pinDefProblem({ kind: "static", value: "1234" })).toBeNull();
});

it("evaluates month/day with whole-number offset", () => {
  expect(derivePin({ kind: "variable", pattern: "month:day2-3" }, at(2026, 12, 22))).toBe(
    "1219",
  );
  expect(derivePin({ kind: "variable", pattern: "year2:hour2" }, at(2026, 12, 22, 18))).toBe(
    "2618",
  );
});

it("preserves leading zero width for variable pins", () => {
  expect(derivePin({ kind: "variable", pattern: "month2:day2" }, at(2026, 1, 2))).toBe(
    "0102",
  );
  expect(derivePin({ kind: "variable", pattern: "month2:day2-3" }, at(2026, 1, 2))).toBe(
    "0099",
  );
  expect(derivePin({ kind: "variable", pattern: "month:day2-3" }, at(2026, 1, 1))).toBe(
    "098",
  );
});

it("returns null when an offset result leaves the digit width", () => {
  expect(derivePin({ kind: "variable", pattern: "day2-99" }, at(2026, 12, 22))).toBeNull();
  const invalid = derivePin({ kind: "variable", pattern: "day2-23" }, at(2026, 1, 1));
  expect(invalid).toBeNull();
});

it("derives hour, hour1 and hour2 correctly", () => {
  expect(derivePin({ kind: "variable", pattern: "hour" }, at(2026, 1, 1, 0))).toBe("0");
  expect(derivePin({ kind: "variable", pattern: "hour" }, at(2026, 1, 1, 9))).toBe("9");
  expect(derivePin({ kind: "variable", pattern: "hour" }, at(2026, 1, 1, 13))).toBe("13");
  expect(derivePin({ kind: "variable", pattern: "hour2" }, at(2026, 1, 1, 9))).toBe("09");
  expect(derivePin({ kind: "variable", pattern: "hour2" }, at(2026, 1, 1, 13))).toBe("13");
  expect(derivePin({ kind: "variable", pattern: "hour1" }, at(2026, 1, 1, 0))).toBe("12");
  expect(derivePin({ kind: "variable", pattern: "hour1" }, at(2026, 1, 1, 9))).toBe("9");
  expect(derivePin({ kind: "variable", pattern: "hour1" }, at(2026, 1, 1, 12))).toBe("12");
  expect(derivePin({ kind: "variable", pattern: "hour1" }, at(2026, 1, 1, 13))).toBe("1");
});

it("rejects unknown tokens, spaces, dots and over-wide patterns", () => {
  const bad = (pattern: string) => pinDefProblem({ kind: "variable", pattern });
  expect(bad("month:day2-3")).toBeNull();
  expect(bad("month:minute")).toMatch(/token|unknown/i);
  expect(bad("month:day 2")).not.toBeNull();
  expect(bad("month.day2")).not.toBeNull();
  expect(bad("")).not.toBeNull();
  expect(bad("year:month:day:year")).not.toBeNull();
});

it("tracks unlock validity against the derived value", () => {
  const staticPin: PinDef = { kind: "static", value: "1234" };
  expect(pinStillValid(staticPin, "1234", at(2026, 1, 1))).toBe(true);
  expect(pinStillValid(staticPin, "9999", at(2026, 1, 1))).toBe(false);

  const variable: PinDef = { kind: "variable", pattern: "hour2" };
  const unlocked = derivePin(variable, at(2026, 1, 1, 18))!;
  expect(pinStillValid(variable, unlocked, at(2026, 1, 1, 18))).toBe(true);
  expect(pinStillValid(variable, unlocked, at(2026, 1, 1, 19))).toBe(false);
  expect(derivePin(variable, at(2026, 1, 1, 19))).toBe("19");
});
