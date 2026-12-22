/** Static and time-derived numeric PIN definitions. */

export type PinDef =
  | { kind: "static"; value: string }
  | { kind: "variable"; pattern: string };

const TOKENS = [
  "year",
  "year2",
  "month",
  "month2",
  "day",
  "day2",
  "hour",
  "hour1",
  "hour2",
] as const;
type PinToken = (typeof TOKENS)[number];

const TOKEN_SET = new Set<string>(TOKENS);
const MAX_WIDTH: Record<PinToken, number> = {
  year: 4,
  year2: 2,
  month: 2,
  month2: 2,
  day: 2,
  day2: 2,
  hour: 2,
  hour1: 2,
  hour2: 2,
};

/** Digits only, 4 to 6, as a string — a number is not a PIN. */
export function isValidPin(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{4,6}$/.test(value);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parsePattern(
  pattern: string,
): { tokens: PinToken[]; offset: number | null } | null {
  const text = String(pattern ?? "");
  if (!text || /\s/.test(text)) return null;
  const match = /^(.*?)([+-]\d+)?$/.exec(text);
  if (!match) return null;
  const core = match[1];
  if (!core) return null;
  const tokens = core.split(":");
  if (!tokens.every((token) => TOKEN_SET.has(token))) return null;
  const width = tokens.reduce(
    (sum, token) => sum + MAX_WIDTH[token as PinToken],
    0,
  );
  if (width < 1 || width > 6) return null;
  return {
    tokens: tokens as PinToken[],
    offset: match[2] ? Number(match[2]) : null,
  };
}

export function pinPatternProblem(pattern: string): string | null {
  const text = String(pattern ?? "");
  if (!text) return "Enter a variable PIN pattern.";
  if (/\s/.test(text) || text.includes(".")) {
    return "Use tokens separated by ':' with an optional +N/-N offset.";
  }
  const match = /^(.*?)([+-]\d+)?$/.exec(text);
  const core = match?.[1] ?? "";
  if (!core) return "Enter a variable PIN pattern.";
  const tokens = core.split(":");
  for (const token of tokens) {
    if (!TOKEN_SET.has(token)) {
      return `Unknown PIN token: ${token || "(empty)"}.`;
    }
  }
  const width = tokens.reduce(
    (sum, token) => sum + MAX_WIDTH[token as PinToken],
    0,
  );
  if (width > 6) return "A variable PIN can be at most 6 digits.";
  return null;
}

function tokenValue(token: PinToken, now: Date): string {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const hour = now.getHours();
  switch (token) {
    case "year":
      return String(year);
    case "year2":
      return pad2(year % 100);
    case "month":
      return String(month);
    case "month2":
      return pad2(month);
    case "day":
      return String(day);
    case "day2":
      return pad2(day);
    case "hour":
      return String(hour);
    case "hour1":
      return String(hour % 12 || 12);
    case "hour2":
      return pad2(hour);
  }
}

export function deriveVariablePin(pattern: string, now: Date): string | null {
  if (pinPatternProblem(pattern)) return null;
  const parsed = parsePattern(pattern);
  if (!parsed) return null;
  const raw = parsed.tokens.map((token) => tokenValue(token, now)).join("");
  if (!raw) return null;
  if (parsed.offset === null) return raw;
  const value = Number(raw) + parsed.offset;
  if (!Number.isFinite(value) || value < 0) return null;
  const next = String(Math.trunc(value));
  if (next.length > raw.length || next.length > 6) return null;
  return next.padStart(raw.length, "0");
}

export function pinDefProblem(pin: PinDef): string | null {
  if (!pin || typeof pin !== "object") return "A PIN definition is required.";
  if (pin.kind === "static") {
    return isValidPin(pin.value) ? null : "A static PIN must be 4-6 digits.";
  }
  if (pin.kind === "variable") return pinPatternProblem(pin.pattern);
  return "Unknown PIN type.";
}

export function derivePin(pin: PinDef, now: Date): string | null {
  if (pinDefProblem(pin)) return null;
  return pin.kind === "static"
    ? pin.value
    : deriveVariablePin(pin.pattern, now);
}

export function pinStillValid(
  pin: PinDef,
  unlocked: string,
  now: Date,
): boolean {
  const current = derivePin(pin, now);
  return !!current && unlocked === current;
}
