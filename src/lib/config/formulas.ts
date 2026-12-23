import { checkExpression } from "#logic/expr-code.ts";
import type { FormulaTemplate } from "#lib/types/device.ts";

/** The first problem with a legacy formula template file, or null. */
export function formulaTemplateProblem(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "A formula template must be an object.";
  }
  const template = value as Partial<FormulaTemplate>;
  if (typeof template.id !== "string" || !template.id.trim()) {
    return "A formula template needs a non-empty id.";
  }
  if (typeof template.name !== "string" || !template.name.trim()) {
    return "A formula template needs a name.";
  }
  if (typeof template.expr !== "string" || !template.expr.trim()) {
    return "The expression is empty.";
  }
  if (
    template.precision !== undefined &&
    (typeof template.precision !== "number" ||
      !Number.isFinite(template.precision))
  ) {
    return "precision must be a number.";
  }
  if (template.unit !== undefined && typeof template.unit !== "string") {
    return "unit must be a string.";
  }
  if (template.notes !== undefined && typeof template.notes !== "string") {
    return "notes must be a string.";
  }
  return checkExpression(template.expr);
}

const DEW_POINT =
  "(237.7 * (Math.log(humidity / 100) + (17.27 * temperature) / (237.7 + temperature))) / (17.27 - (Math.log(humidity / 100) + (17.27 * temperature) / (237.7 + temperature)))";

export const BUILTIN_FORMULAS: FormulaTemplate[] = [
  {
    id: "builtin-absolute-humidity",
    name: "Absolute humidity",
    expr: "216.7 * 6.112 * Math.exp((17.62 * temperature) / (243.12 + temperature)) * (relativeHumidity / 100) / (temperature + 273.15)",
    precision: 1,
    unit: "g/m³",
    notes:
      'Absolute humidity in g/m³ from relative humidity (%) and temperature (°C), Magnus formula. Needs locals "relativeHumidity" and "temperature"; replace them with your labels or get("state.id") reads.',
  },
  {
    id: "builtin-w-to-kw",
    name: "W → kW",
    expr: "power / 1000",
    precision: 3,
    unit: "kW",
    notes:
      'Watts to kilowatts. Replace "power" with the label of the W control, or use get("state.id") / 1000. A formula is an expression, not a function.',
  },
];

export const SEED_TEMPLATES: FormulaTemplate[] = [
  {
    id: "seed-dew-point",
    name: "Dew point",
    expr: DEW_POINT,
    precision: 1,
    unit: "°C",
    notes: "Magnus formula; needs locals temperature (°C) and humidity (%).",
  },
  {
    id: "seed-low-battery",
    name: "Count low battery",
    expr: 'count({ role: "value.battery" }, v => v < 20)',
    notes: "Number of battery states below 20%.",
  },
  {
    id: "seed-any-motion",
    name: "Any motion active",
    expr: 'any({ role: "sensor.motion" })',
  },
  {
    id: "seed-sum-power",
    name: "Sum of active power",
    expr: 'sum({ feature: "power" })',
    unit: "W",
  },
  {
    id: "seed-avg-temp",
    name: "Average temperature",
    expr: 'avg({ role: "value.temperature" })',
    unit: "°C",
    precision: 1,
  },
];

