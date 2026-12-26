import { expect, it } from "vitest";
import {
  parseSettingsSchema,
  parseSettingsTabs,
  settingsProblem,
} from "./settings-schema";

it("parses nested objects, arrays and tabs", () => {
  const schema = parseSettingsSchema([
    { name: "port", label: "Port", type: "number" },
    {
      name: "endpoints",
      label: "Endpoints",
      type: "array",
      item: {
        fields: [
          { name: "path", label: "Path", type: "string", required: true },
          { name: "target", label: "Target", type: "string" },
          {
            name: "targets",
            label: "Targets",
            type: "array",
            item: {
              fields: [{ name: "state", label: "State", type: "string" }],
            },
          },
        ],
        exactlyOne: ["target", "targets"],
      },
    },
  ]);
  expect(schema).toHaveLength(2);
  expect(schema?.[1].item).toMatchObject({
    exactlyOne: ["target", "targets"],
  });
  expect(
    parseSettingsTabs(
      [{ id: "endpoints", label: "Endpoints", fields: ["endpoints"] }],
      schema!,
    ),
  ).toEqual([{ id: "endpoints", label: "Endpoints", fields: ["endpoints"] }]);
});

it("rejects malformed schemas whole", () => {
  expect(
    parseSettingsSchema([{ name: "x", label: "X", type: "magic" }]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([{ name: "x", label: "", type: "string" }]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      {
        name: "a",
        label: "A",
        type: "object",
        fields: [
          { name: "a", label: "A", type: "string" },
          { name: "a", label: "A again", type: "string" },
        ],
      },
    ]),
  ).toBeUndefined(); // duplicate name inside the object
  expect(
    parseSettingsTabs([{ id: "help", label: "Nope", fields: [] }], []),
  ).toBeUndefined();
  const fields = [{ name: "a", label: "A", type: "string" }] as const;
  expect(
    parseSettingsTabs(
      [{ id: "x", label: "X", fields: ["missing"] }],
      [...fields],
    ),
  ).toBeUndefined();
  expect(
    parseSettingsTabs(
      [
        { id: "x", label: "X", fields: ["a"] },
        { id: "y", label: "Y", fields: ["a"] },
      ],
      [...fields],
    ),
  ).toBeUndefined();
});

it("validates nested settings and exactlyOne", () => {
  const schema = parseSettingsSchema([
    {
      name: "endpoints",
      label: "Endpoints",
      type: "array",
      item: {
        fields: [
          { name: "path", label: "Path", type: "string", required: true },
          { name: "target", label: "Target", type: "string" },
          {
            name: "targets",
            label: "Targets",
            type: "array",
            item: {
              fields: [{ name: "state", label: "State", type: "string" }],
            },
          },
        ],
        exactlyOne: ["target", "targets"],
      },
    },
  ])!;
  expect(
    settingsProblem(schema, {
      endpoints: [{ path: "/a", targets: [{ state: "x" }] }],
    }),
  ).toBeNull();
  expect(settingsProblem(schema, { endpoints: [{ path: "/a" }] })).toMatch(
    /target/,
  );
  expect(
    settingsProblem(schema, {
      endpoints: [{ path: "/a", target: "s", targets: [{ state: "x" }] }],
    }),
  ).toMatch(/one/);
  expect(
    settingsProblem(schema, { endpoints: '[{"path":"/a","target":"s"}]' }),
  ).toBeNull(); // legacy JSON string
  expect(settingsProblem(schema, { endpoints: "not json" })).toMatch(/JSON/);
});

it("accepts state, icon and colour field types", () => {
  const schema = parseSettingsSchema([
    { name: "source", label: "Source", type: "state" },
    { name: "glyph", label: "Glyph", type: "icon" },
    { name: "tint", label: "Tint", type: "color" },
    {
      name: "cells",
      label: "Cells",
      type: "array",
      item: {
        fields: [
          { name: "state", label: "State", type: "state", required: true },
          { name: "icon", label: "Icon", type: "icon" },
          { name: "bg", label: "Background", type: "color", default: "#fff" },
        ],
      },
    },
  ]);
  expect(schema?.map((field) => field.type)).toEqual([
    "state",
    "icon",
    "color",
    "array",
  ]);
  expect(schema?.[3].item).toMatchObject({
    fields: [
      { name: "state", type: "state", required: true },
      { name: "icon", type: "icon" },
      { name: "bg", type: "color", default: "#fff" },
    ],
  });
  expect(
    settingsProblem(schema!, {
      source: "ihome.0.Logic.power",
      glyph: "bolt",
      tint: "var(--primary-color)",
      cells: [{ state: "ihome.0.Logic.power", icon: "bolt", bg: "#fff" }],
    }),
  ).toBeNull();
  expect(
    settingsProblem(schema!, {
      source: 7,
      glyph: "bolt",
      tint: "#fff",
      cells: [{ state: "ihome.0.Logic.power" }],
    }),
  ).toMatch(/must be a string/);
});

it("keeps next-free slot fields on array schemas", () => {
  const fields = [
    { name: "row", label: "Row", type: "select", options: ["1", "2"] },
    { name: "col", label: "Col", type: "select", options: ["1", "2"] },
    { name: "label", label: "Label", type: "string" },
  ];
  const schema = parseSettingsSchema([
    {
      name: "cells",
      label: "Cells",
      type: "array",
      slots: ["row", "col"],
      item: { fields },
    },
  ]);
  expect(schema?.[0].slots).toEqual(["row", "col"]);
  expect(
    parseSettingsSchema([
      {
        name: "cells",
        label: "Cells",
        type: "array",
        slots: ["label"],
        item: { fields },
      },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      {
        name: "cells",
        label: "Cells",
        type: "array",
        slots: ["missing"],
        item: { fields },
      },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      { name: "x", label: "X", type: "string", slots: ["row"] },
    ]),
  ).toBeUndefined();
});

it("accepts compact field hints and rejects non-boolean values", () => {
  expect(
    parseSettingsSchema([
      { name: "row", label: "Row", type: "select", options: ["1", "2"], compact: true },
      { name: "label", label: "Label", type: "string" },
    ]),
  ).toMatchObject([
    { name: "row", compact: true },
    { name: "label" },
  ]);
  expect(
    parseSettingsSchema([
      { name: "row", label: "Row", type: "string", compact: "yes" },
    ]),
  ).toBeUndefined();
});

it("accepts dynamic select options from a sibling array", () => {
  const schema = parseSettingsSchema([
    {
      name: "cells",
      label: "Cells",
      type: "array",
      item: {
        fields: [
          { name: "row", label: "Row", type: "string" },
          { name: "col", label: "Col", type: "string" },
        ],
      },
    },
    {
      name: "books",
      label: "Books",
      type: "array",
      item: {
        fields: [
          {
            name: "from",
            label: "From",
            type: "select",
            optionsFrom: {
              array: "cells",
              fields: ["row", "col"],
              valueField: "id",
              labelField: "label",
              separator: "-",
            },
          },
        ],
      },
    },
  ]);
  expect(schema?.[1].item).toMatchObject({
    fields: [
      {
        name: "from",
        type: "select",
        optionsFrom: {
          array: "cells",
          fields: ["row", "col"],
          valueField: "id",
          labelField: "label",
          separator: "-",
        },
      },
    ],
  });
  expect(
    settingsProblem(schema!, {
      cells: [{ row: "1", col: "1" }],
      books: [{ from: "1-1" }],
    }),
  ).toBeNull();
  expect(
    settingsProblem(schema!, {
      cells: [{ row: "1", col: "1" }],
      books: [{ from: 5 }],
    }),
  ).toMatch(/must be a string/);
  expect(
    parseSettingsSchema([
      {
        name: "from",
        label: "From",
        type: "string",
        optionsFrom: { array: "cells", fields: ["row"] },
      },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      {
        name: "from",
        label: "From",
        type: "select",
        optionsFrom: { array: "cells", fields: [] },
      },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      {
        name: "from",
        label: "From",
        type: "select",
        optionsFrom: { fields: ["row"] },
      },
    ]),
  ).toBeUndefined();
});

it("accepts a mac lookup only on a string field", () => {
  expect(
    parseSettingsSchema([
      { name: "mac", label: "MAC", type: "string", lookup: "mac" },
    ])?.[0],
  ).toMatchObject({ lookup: "mac" });
  expect(
    parseSettingsSchema([
      { name: "mac", label: "MAC", type: "number", lookup: "mac" },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      { name: "mac", label: "MAC", type: "string", lookup: "other" },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      { name: "chatId", label: "Chat ID", type: "string", lookup: "telegram-chat" },
    ])?.[0],
  ).toMatchObject({ lookup: "telegram-chat" });
  expect(
    parseSettingsSchema([
      { name: "chatId", label: "Chat ID", type: "number", lookup: "telegram-chat" },
    ]),
  ).toBeUndefined();
  expect(
    parseSettingsSchema([
      {
        name: "chatId",
        label: "Chat ID",
        type: "string",
        action: "telegram-test",
      },
    ])?.[0],
  ).toMatchObject({ action: "telegram-test" });
  expect(
    parseSettingsSchema([
      {
        name: "chatId",
        label: "Chat ID",
        type: "number",
        action: "telegram-test",
      },
    ]),
  ).toBeUndefined();
});
