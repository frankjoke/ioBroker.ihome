import { expect, it } from "vitest";
import type {
  SettingsField,
  SettingsObjectSchema,
} from "#adapter/settings-schema.ts";
import {
  itemDefaults,
  nextFreeSlot,
  objectProblem,
  rowSummary,
  selectChoices,
  structuredValue,
  valueProblem,
  visibleFields,
} from "./schema-values";

it("reads legacy JSON strings and reports broken ones", () => {
  const arrayField: SettingsField = {
    name: "rows",
    label: "Rows",
    type: "array",
    item: "string",
  };
  expect(structuredValue(arrayField, '["a","b"]')).toEqual({
    value: ["a", "b"],
  });
  expect(structuredValue(arrayField, ["a"])).toEqual({ value: ["a"] });
  expect(structuredValue(arrayField, undefined)).toEqual({ value: [] });
  expect(structuredValue(arrayField, "nope")).toMatchObject({
    problem: /JSON/,
  });
});

it("validates required, select and exactlyOne", () => {
  const path: SettingsField = {
    name: "path",
    label: "Path",
    type: "string",
    required: true,
  };
  expect(valueProblem(path, "")).toMatch(/required/);
  expect(valueProblem(path, "/a")).toBeNull();
  const method: SettingsField = {
    name: "method",
    label: "Method",
    type: "select",
    options: ["GET", "POST"],
  };
  expect(valueProblem(method, "PUT")).toMatch(/GET/);
  const item: SettingsObjectSchema = {
    fields: [
      { name: "target", label: "Target", type: "string" },
      { name: "targets", label: "Targets", type: "array", item: "string" },
    ],
    exactlyOne: ["target", "targets"],
  };
  expect(objectProblem(item, {})).toMatch(/one/);
  expect(objectProblem(item, { target: "s", targets: ["x"] })).toMatch(/one/);
  expect(objectProblem(item, { target: "s" })).toBeNull();
});

it("defaults new rows and filters hidden fields", () => {
  expect(
    itemDefaults({
      fields: [
        { name: "method", label: "Method", type: "string", default: "GET" },
        { name: "enabled", label: "Enabled", type: "boolean", default: true },
      ],
    }),
  ).toEqual({ method: "GET", enabled: true });
  expect(
    visibleFields(
      [
        { name: "path", label: "Path", type: "string" },
        {
          name: "strip",
          label: "Strip",
          type: "boolean",
          visibleWhen: { field: "kind", equals: "proxy" },
        },
      ],
      { kind: "webhook" },
    ).map((field) => field.name),
  ).toEqual(["path"]);
  expect(
    rowSummary(
      [
        { name: "path", label: "Path", type: "string" },
        { name: "upstream", label: "Upstream", type: "string" },
      ],
      { path: "/a", upstream: "127.0.0.1:1" },
    ),
  ).toBe("/a · 127.0.0.1:1");
  expect(
    rowSummary(
      [
        { name: "path", label: "Path", type: "string" },
        { name: "token", label: "Token", type: "string" },
      ],
      { path: "/a", token: "secret" },
    ),
  ).toBe("/a");
});

it("validates state, icon and colour values as text", () => {
  for (const type of ["state", "icon", "color"] as const) {
    const field: SettingsField = {
      name: "value",
      label: "Value",
      type,
      required: true,
    };
    expect(valueProblem(field, "ihome.0.Logic.power")).toBeNull();
    expect(valueProblem(field, "")).toMatch(/required/);
    expect(valueProblem(field, 42)).toMatch(/must be text/);
  }
  expect(
    rowSummary(
      [
        { name: "state", label: "State", type: "state" },
        { name: "icon", label: "Icon", type: "icon" },
      ],
      { state: "ihome.0.Logic.power", icon: "bolt" },
    ),
  ).toBe("ihome.0.Logic.power · bolt");
});

it("builds select choices from sibling array rows", () => {
  const field: SettingsField = {
    name: "from",
    label: "From cell",
    type: "select",
    optionsFrom: {
      array: "cells",
      fields: ["row", "col"],
      labelField: "label",
      separator: "-",
    },
  };
  const context = {
    cells: [
      { row: "1", col: "1", label: "Solar" },
      { row: "1", col: "2" },
      { row: "2", col: "4", label: "Battery" },
      { row: "", col: "3" },
    ],
  };
  expect(selectChoices(field, context, "")).toEqual([
    { value: "1-1", label: "Solar (1 · 1)" },
    { value: "1-2", label: "1 · 2" },
    { value: "2-4", label: "Battery (2 · 4)" },
  ]);
  // A stored value that no longer matches a cell stays selectable.
  expect(selectChoices(field, context, "3-5")[0]).toEqual({
    value: "3-5",
    label: "3-5",
  });
  expect(selectChoices(field, {}, "")).toEqual([]);
  expect(valueProblem(field, "1-1")).toBeNull();
  expect(valueProblem(field, 5)).toMatch(/must be text/);
  const idField: SettingsField = {
    ...field,
    optionsFrom: {
      array: "cells",
      fields: ["row", "col"],
      valueField: "id",
      labelField: "label",
      separator: "-",
    },
  };
  expect(
    selectChoices(
      idField,
      {
        cells: [
          { id: "c1", row: "2", col: "4", label: "House" },
          { id: "c2", row: "1", col: "1" },
          { row: "3", col: "3", label: "No id" },
        ],
      },
      "",
    ),
  ).toEqual([
    { value: "c1", label: "House (2 · 4)" },
    { value: "c2", label: "1 · 1" },
    { value: "3-3", label: "No id (3 · 3)" },
  ]);
  expect(
    selectChoices(
      { name: "mode", label: "Mode", type: "select", options: ["a", "b"] },
      {},
      "a",
    ),
  ).toEqual([
    { value: "a", label: "a" },
    { value: "b", label: "b" },
  ]);
});

it("shows a dash placeholder for an empty cell label and skips number defaults", () => {
  const fields: SettingsField[] = [
    { name: "row", label: "Row", type: "select", options: ["1", "2"] },
    { name: "col", label: "Col", type: "select", options: ["1", "2"] },
    { name: "label", label: "Label", type: "string" },
    { name: "decimals", label: "Decimals", type: "number", default: 1 },
  ];
  expect(rowSummary(fields, { row: "1", col: "2", decimals: 1 })).toBe(
    "1 · 2 · -",
  );
  expect(
    rowSummary(fields, { row: "1", col: "2", label: "Solar", decimals: 1 }),
  ).toBe("1 · 2 · Solar");
});

it("finds the next free row/column slot combination", () => {
  const item = {
    fields: [
      {
        name: "row",
        label: "Row",
        type: "select" as const,
        options: ["1", "2"],
      },
      {
        name: "col",
        label: "Col",
        type: "select" as const,
        options: ["1", "2"],
      },
      { name: "label", label: "Label", type: "string" as const },
    ],
  };
  expect(nextFreeSlot(item, [], ["row", "col"])).toEqual({
    row: "1",
    col: "1",
  });
  expect(
    nextFreeSlot(item, [{ row: "1", col: "1" }], ["row", "col"]),
  ).toEqual({ row: "1", col: "2" });
  expect(
    nextFreeSlot(
      item,
      [
        { row: "1", col: "1" },
        { row: "1", col: "2" },
        { row: "2", col: "1" },
      ],
      ["row", "col"],
    ),
  ).toEqual({ row: "2", col: "2" });
  expect(
    nextFreeSlot(
      item,
      [
        { row: "1", col: "1" },
        { row: "1", col: "2" },
        { row: "2", col: "1" },
        { row: "2", col: "2" },
      ],
      ["row", "col"],
    ),
  ).toBeNull();
  // A deleted slot becomes free again; duplicates don't consume two slots.
  expect(
    nextFreeSlot(
      item,
      [
        { row: "1", col: "1" },
        { row: "1", col: "1" },
        { row: "2", col: "2" },
      ],
      ["row", "col"],
    ),
  ).toEqual({ row: "1", col: "2" });
  expect(nextFreeSlot(item, [], ["missing"])).toBeNull();
});

it("skips required fields that are hidden for the current kind", () => {
  const schema: SettingsObjectSchema = {
    fields: [
      { name: "kind", label: "Kind", type: "string" },
      {
        name: "path",
        label: "Path",
        type: "string",
        required: true,
        visibleWhen: { field: "kind", equals: "proxy" },
      },
    ],
  };
  expect(objectProblem(schema, { kind: "site" })).toBeNull();
  expect(objectProblem(schema, { kind: "proxy" })).toMatch(/required/);
});
