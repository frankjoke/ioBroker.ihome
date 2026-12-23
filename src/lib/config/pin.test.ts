import { it, expect } from "vitest";
import {
  DEFAULT_PIN,
  isDefaultPin,
  isValidPin,
  tileNeedsPin,
} from "#lib/config/pin.svelte.ts";

it("isValidPin takes digits-only 4-6 and nothing else", () => {
  expect(isValidPin("4321")).toBe(true);
  expect(isValidPin("12345")).toBe(true);
  expect(isValidPin("123456")).toBe(true);
  expect(isValidPin("123")).toBe(false);
  expect(isValidPin("1234567")).toBe(false);
  expect(isValidPin("12a4")).toBe(false);
  expect(isValidPin("1234 ")).toBe(false);
  expect(isValidPin(" 1234")).toBe(false);
  expect(isValidPin("")).toBe(false);
  expect(isValidPin(null)).toBe(false);
  expect(isValidPin(undefined)).toBe(false);
  expect(isValidPin(4321)).toBe(false); // a number is not a PIN
});

it("isDefaultPin counts a missing or malformed value as still on the default", () => {
  expect(isDefaultPin("")).toBe(true);
  expect(isDefaultPin(undefined)).toBe(true);
  expect(isDefaultPin(null)).toBe(true);
  expect(isDefaultPin("4321")).toBe(true);
  expect(isDefaultPin("not-a-pin")).toBe(true); // a hand-edited key cannot stick
  expect(isDefaultPin("12345")).toBe(false);
  expect(isDefaultPin("0000")).toBe(false);
});

it("tileNeedsPin asks only for a valid pin on a tile that has a detail page", () => {
  expect(tileNeedsPin("1234", true)).toBe(true);
  expect(tileNeedsPin("123456", true)).toBe(true);
  expect(tileNeedsPin("", true)).toBe(false); // empty means no lock
  expect(tileNeedsPin(undefined, true)).toBe(false); // the field ships empty
  expect(tileNeedsPin("12", true)).toBe(false); // a half-typed draft is not a lock
  expect(tileNeedsPin("12a4", true)).toBe(false);
  expect(tileNeedsPin(4321, true)).toBe(false); // a number is not a PIN
  expect(tileNeedsPin("1234", false)).toBe(false); // nothing to protect
});

it("the shipped default is the constant", () => {
  expect(DEFAULT_PIN).toBe("4321");
});
