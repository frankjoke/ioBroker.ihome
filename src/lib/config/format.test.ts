import { it, expect } from "vitest";
import {
  contrastColor,
  formatAge,
  formatNumber,
  formatSlotText,
  formatTimestamp,
  formatValue,
  idWithName,
  setAgeHalf,
  splitReading,
  splitValueUnit,
} from "#lib/config/format.ts";

it("returns dark text for light colors", () => {
  expect(contrastColor("#ffcc00")).toBe("#1a1a1a");
});
it("returns light text for dark colors", () => {
  expect(contrastColor("#003366")).toBe("#ffffff");
});
it("expands 3-digit hex", () => {
  expect(contrastColor("#fff")).toBe("#1a1a1a");
});
it("falls back for a non-hex color", () => {
  expect(contrastColor("rebeccapurple")).toBe("#1a1a1a");
});

const now = 1_000_000_000_000;
it("adds a broker name to a state id", () => {
  expect(idWithName("a.0.S", { common: { name: "Lamp" } })).toBe(
    "a.0.S (Lamp)",
  );
  expect(idWithName("a.0.S", { common: { name: { en: "Lamp" } } })).toBe(
    "a.0.S (Lamp)",
  );
  expect(idWithName("a.0.S", { common: { name: "a.0.S" } })).toBe("a.0.S");
  expect(idWithName("a.0.S", { common: { name: "S" } })).toBe("a.0.S");
  expect(idWithName("a.0.S")).toBe("a.0.S");
});
it("formats 'now' under 4s", () =>
  expect(formatAge(now - 1000, now)).toBe("now"));
it("formats seconds", () => expect(formatAge(now - 5000, now)).toBe("5s"));
it("formats minutes", () =>
  expect(formatAge(now - 3 * 60_000, now)).toBe("3m"));
it("formats hours", () =>
  expect(formatAge(now - 2 * 3_600_000, now)).toBe("2h"));
it("formats days", () =>
  expect(formatAge(now - 2 * 86_400_000, now)).toBe("2d"));
it("adds a half step to minutes, hours and days", () => {
  expect(formatAge(now - (3 * 60_000 + 29_999), now)).toBe("3m");
  expect(formatAge(now - (3 * 60_000 + 30_000), now)).toBe("3½m");
  expect(formatAge(now - (2 * 3_600_000 + 29 * 60_000), now)).toBe("2h");
  expect(formatAge(now - (2 * 3_600_000 + 30 * 60_000), now)).toBe("2½h");
  expect(formatAge(now - (2 * 86_400_000 + 11 * 3_600_000), now)).toBe("2d");
  expect(formatAge(now - (2 * 86_400_000 + 12 * 3_600_000), now)).toBe("2½d");
});
it("drops the half step when the UI setting is off", () => {
  setAgeHalf(false);
  expect(formatAge(now - (3 * 60_000 + 30_000), now)).toBe("3m");
  expect(formatAge(now - (2 * 3_600_000 + 30 * 60_000), now)).toBe("2h");
  setAgeHalf(true);
});
it("returns empty for a missing timestamp", () =>
  expect(formatAge(0, now)).toBe(""));
it("formats a value with a unit", () =>
  expect(formatValue(23.5, "°C")).toBe("23.5 °C"));
it("formats booleans", () => expect(formatValue(true)).toBe("true"));
it("formats booleans from an OFF/ON unit pair", () => {
  expect(formatValue(false, "OFF/ON")).toBe("OFF");
  expect(formatValue(true, "OFF/ON")).toBe("ON");
});
it("formats booleans from an arbitrary false/true pair", () => {
  expect(formatValue(false, "CLOSED/OPEN")).toBe("CLOSED");
  expect(formatValue(true, "CLOSED/OPEN")).toBe("OPEN");
});
it("ignores a unit without a pair for booleans", () =>
  expect(formatValue(true, "°C")).toBe("true"));
it("formats objects as JSON", () =>
  expect(formatValue({ a: 1 })).toBe('{"a":1}'));

it("renders a bare boolean as On/Off for a slot", () => {
  expect(formatSlotText(true, undefined)).toBe("On");
  expect(formatSlotText(false, "")).toBe("Off");
  // A configured pair wins, so German installs keep "Ein"/"Aus".
  expect(formatSlotText(true, "Aus/Ein")).toBe("Ein");
  expect(formatSlotText(false, "Aus/Ein")).toBe("Aus");
  // Numbers keep their unit.
  expect(formatSlotText(21.5, "°C")).toBe("21.5 °C");
  expect(formatSlotText(null, "°C")).toBe("—");
});

it("splits a slot's value from its unit so the unit can be styled apart", () => {
  expect(splitValueUnit(11.3, "°C")).toEqual({ value: "11.3", unit: "°C" });
  expect(splitValueUnit(42, "%")).toEqual({ value: "42", unit: "%" });
  expect(splitValueUnit(21.5, undefined)).toEqual({ value: "21.5", unit: "" });
  // a boolean's unit is its false/true pair, so it is consumed as the label
  expect(splitValueUnit(false, "OFF/ON")).toEqual({ value: "OFF", unit: "" });
  expect(splitValueUnit(true, "OFF/ON")).toEqual({ value: "ON", unit: "" });
  expect(splitValueUnit(true, undefined)).toEqual({ value: "On", unit: "" });
  // nothing to show: the unit would be noise
  expect(splitValueUnit(null, "°C")).toEqual({ value: "—", unit: "" });
  expect(splitValueUnit(undefined, "°C")).toEqual({ value: "—", unit: "" });
  expect(splitValueUnit("abc", "x")).toEqual({ value: "abc", unit: "x" });
});

it("renders a states label without a unit", () => {
  expect(splitReading(1, "°C", undefined, { "1": "Heizung" })).toEqual({
    value: "Heizung",
    unit: "",
  });
  expect(splitReading(1.234, "kW", 1)).toEqual({ value: "1.2", unit: "kW" });
  expect(splitReading(false, "Aus/Ein")).toEqual({ value: "Aus", unit: "" });
  expect(splitReading(2, "°C", undefined, { "1": "Heizung" })).toEqual({
    value: "2",
    unit: "°C",
  });
});

it("shows a value.time reading as local date and time", () => {
  const ts = Date.UTC(2026, 0, 2, 3, 4, 5);
  const local = new Date(ts).toLocaleString();
  expect(splitReading(ts, "", undefined, undefined, "value.time")).toEqual({
    value: local,
    unit: "",
  });
  expect(formatValue(ts, "", "value.time")).toBe(local);
  expect(formatValue("0", "", "value.time")).toBe("—");
  expect(formatValue(0, "", "value.time")).toBe("—");
});

it("formats a timestamp with ago/time/date/datetime units", () => {
  const ts = now - 5 * 60_000;
  expect(formatTimestamp(ts, "ago", now)).toBe("5m ago");
  expect(formatTimestamp(now - 1000, "ago", now)).toBe("just now");
  expect(formatTimestamp(ts, "time")).toBe(new Date(ts).toLocaleTimeString());
  expect(formatTimestamp(ts, "date")).toBe(new Date(ts).toLocaleDateString());
  expect(formatTimestamp(ts, "datetime")).toBe(new Date(ts).toLocaleString());
  expect(formatTimestamp(0, "ago", now)).toBe("—");
});

it("formats a timestamp with an explicit pattern", () => {
  const d = new Date(2026, 10, 8, 21, 32, 55);
  expect(formatTimestamp(d.getTime(), "HH:mm:ss")).toBe("21:32:55");
  expect(formatTimestamp(d.getTime(), "DD.MM.YYYY")).toBe("08.11.2026");
  expect(formatTimestamp(d.getTime(), "YYYY-MM-DD HH:mm")).toBe(
    "2026-11-08 21:32",
  );
});

it("parses a date string as well as an epoch number", () => {
  const d = new Date(2026, 10, 8, 21, 32, 55);
  expect(formatTimestamp(d.toISOString(), "HH:mm:ss")).toBe("21:32:55");
});

it("uses a date-format unit on a plain state and consumes it", () => {
  const ts = now - 3 * 60_000;
  expect(splitReading(ts, "ago", undefined, undefined, undefined, now)).toEqual(
    { value: "3m ago", unit: "" },
  );
  expect(formatValue(ts, "ago", undefined, now)).toBe("3m ago");
  // a real unit that is not a date token stays a unit
  expect(splitReading(12.5, "mm")).toEqual({ value: "12.5", unit: "mm" });
});

it("rounds a reading to its slot's precision, trailing zeros dropped", () => {
  expect(formatNumber(54.32, 1)).toBe("54.3");
  expect(formatNumber(54.36, 1)).toBe("54.4");
  expect(formatNumber(54.32, 0)).toBe("54");
  expect(formatNumber(54, 1)).toBe("54");
  expect(formatNumber(0.30000000000000004, 2)).toBe("0.3");
  // adapters that store readings as strings round too
  expect(formatNumber("54.32", 1)).toBe("54.3");
  // no precision (or junk) leaves the value alone
  expect(formatNumber(54.32)).toBe("54.32");
  expect(formatNumber(54.32, -1)).toBe("54.32");
  expect(formatNumber("abc", 1)).toBe("abc");
  // the parse is strict — the whole string must be numeric, so a German comma
  // and a baked-in unit stay untouched (parseFloat would read 54 / 54.32 and
  // mangle them)
  expect(formatNumber("54,32", 1)).toBe("54,32");
  expect(formatNumber("54.32 %", 1)).toBe("54.32 %");
  expect(splitValueUnit(54.32, "%", 1)).toEqual({ value: "54.3", unit: "%" });
});
