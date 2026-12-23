import { describe, it, expect } from "vitest";
import { BUILTIN_FORMULAS, SEED_TEMPLATES } from "#lib/config/formulas.ts";

describe("BUILTIN_FORMULAS", () => {
  it("ships the absolute humidity formula", () => {
    const humidity = BUILTIN_FORMULAS.find(
      (t) => t.name === "Absolute humidity",
    );
    expect(humidity?.unit).toBe("g/m³");
    expect(humidity?.expr).toContain("Math.exp");
    expect(humidity?.expr).toContain("relativeHumidity");
  });
});

describe("SEED_TEMPLATES", () => {
  it("ships five examples", () => {
    expect(SEED_TEMPLATES).toHaveLength(5);
  });
  it("dew point uses the real Magnus formula", () => {
    const dew = SEED_TEMPLATES.find((t) => t.name === "Dew point");
    expect(dew?.expr).toContain("Math.log");
    expect(dew?.unit).toBe("°C");
    expect(dew?.precision).toBe(1);
  });
});
