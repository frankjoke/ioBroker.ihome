import { describe, expect, it, vi } from "vitest";
import {
  buildDeviceLogic,
  pickPath,
  templateStateSpecs,
  validateDeviceTemplate,
} from "./device-templates";
import { validateLogicDocument } from "./validate";
import type { DeviceTemplateShape } from "./types";

const SOURCE = `({
  params: [
    { name: "baseUrl", label: "Base URL", type: "string" },
    { name: "token", label: "Token", type: "state" },
    { name: "poll", label: "Poll", type: "duration", default: "30s" },
  ],
  itemList: [
    { name: "power", type: "boolean", role: "switch", source: "data.power",
      foreignWriteName: "power", conversion: (r, raw) => raw === "1",
      setConversion: (v) => (v ? "1" : "0") },
    { name: "level", type: "number", role: "level", unit: "%",
      states: '{"0":"Off","100":"Full"}', source: "data.level",
      foreignWriteName: "level", readOnly: false },
    { name: "config", type: "object", source: "data.config", readOnly: true },
  ],
  readRequest(p) { return { url: p.baseUrl + "/status", options: { headers: { authorization: "Bearer " + p.token } } }; },
  writeRequest(v, item, p) { return { url: p.baseUrl + "/set?" + item.foreignWriteName + "=" + item.setConversion(v) }; },
})`;

const template = new Function(
  "return (" + SOURCE + ")",
)() as DeviceTemplateShape;

describe("validateDeviceTemplate", () => {
  it("accepts a valid template", () => {
    expect(validateDeviceTemplate(template).errors).toEqual([]);
  });

  it("rejects duplicate, reserved or invalid item names", () => {
    expect(
      validateDeviceTemplate({
        ...template,
        itemList: [template.itemList[0], template.itemList[0]],
      }).errors,
    ).toContain("duplicate item name: power");
    expect(
      validateDeviceTemplate({
        ...template,
        itemList: [{ ...template.itemList[0], name: "$init" }],
      }).errors.length,
    ).toBeGreaterThan(0);
    expect(
      validateDeviceTemplate({
        ...template,
        itemList: [{ ...template.itemList[0], name: "bad name" }],
      }).errors.length,
    ).toBeGreaterThan(0);
  });

  it("rejects a writable item without a write name and ack false", () => {
    const item = { ...template.itemList[0], foreignWriteName: undefined };
    expect(
      validateDeviceTemplate({ ...template, itemList: [item] }).errors,
    ).toContain("power needs foreignWriteName");
    const loop = { ...template.itemList[0], ack: false };
    expect(
      validateDeviceTemplate({ ...template, itemList: [loop] }).errors,
    ).toContain("power: ack false on a writable item would loop");
  });

  it("rejects invalid states JSON", () => {
    const item = { ...template.itemList[1], states: "{" };
    expect(
      validateDeviceTemplate({ ...template, itemList: [item] }).errors.length,
    ).toBeGreaterThan(0);
  });
});

describe("templateStateSpecs", () => {
  it("builds state specs with types, labels, limits and readOnly", () => {
    const specs = templateStateSpecs(template, "ihome.0.Variables.Garten");
    expect(specs[0]).toMatchObject({
      id: "ihome.0.Variables.Garten.power",
      common: { type: "boolean", role: "switch", write: true, def: false },
    });
    expect(specs[1]).toMatchObject({
      common: {
        type: "number",
        role: "level",
        unit: "%",
        states: { "0": "Off", "100": "Full" },
        def: 0,
      },
    });
    expect(specs[2]).toMatchObject({
      common: {
        type: "string",
        role: "text.json",
        write: false,
        def: "{}",
      },
    });
  });
});

describe("buildDeviceLogic", () => {
  it("builds an action that validates and uses fetchJson", () => {
    const logic = buildDeviceLogic(
      template,
      SOURCE,
      {
        baseUrl: "https://x",
        token: "0_userdata.0.Token",
        poll: "30s",
      },
      "ihome.0.Variables.Garten",
      "garden",
      "Garden",
    );
    expect(logic.kind).toBe("function");
    if (logic.kind !== "function") throw new Error("expected action");
    expect(logic.mode).toBe("statements");
    expect(logic.output).toEqual({ scope: "memory", name: "garden" });
    expect(logic.inputs?.poll).toEqual({
      from: { type: "timer", every: "30s" },
      kind: "event",
    });
    expect(logic.inputs?.power).toEqual({
      from: { type: "state", ref: "ihome.0.Variables.Garten.power" },
      kind: "event",
      ack: "false",
    });
    expect(logic.inputs?.config).toBeUndefined();
    const code = logic.expr.code;
    expect(code).toContain("fetchJson");
    expect(code).toContain('P.token = get("0_userdata.0.Token")');
    expect(code).toContain("item.ack ?? true");
    expect(code).toContain("JSON.stringify");
    expect(code).toContain('$input === "poll"');
    expect(code).toContain('$input === "power"');
    expect(code).toContain("if ($value === $previous) return;");
    expect(
      validateLogicDocument({ version: 3, logics: [logic] }).filter(
        (issue) => issue.severity === "error",
      ),
    ).toEqual([]);
  });

  it("uses edge any for updateAlways", () => {
    const t = {
      ...template,
      itemList: [{ ...template.itemList[0], updateAlways: true }],
    };
    const logic = buildDeviceLogic(
      t,
      SOURCE,
      {},
      "ihome.0.Variables.Garten",
      "garden",
      "Garden",
    );
    expect(logic.kind).toBe("function");
    if (logic.kind !== "function") throw new Error("expected action");
    expect(logic.expr.code).not.toContain("$value === $previous");
  });
});

it("rejects async request or conversion functions", () => {
  expect(
    validateDeviceTemplate({
      ...template,
      readRequest: async () => ({ url: "https://x" }),
    }).errors,
  ).toContain("readRequest must be synchronous");
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [
        {
          ...template.itemList[0],
          conversion: async (_result, raw) => raw,
        },
      ],
    }).errors,
  ).toContain("power: conversion must be synchronous");
});

const MQTT_PAYLOAD = `{
  "timestamp": "2026-11-06T20:44:30",
  "1.8.0": "21557698",
  "2.8.0": "10956548",
  "1.7.0": "388",
  "2.7.0": "0",
  "32.7.0": "230.90",
  "uptime": "0000:03:17:29"
}`;

describe("pickPath", () => {
  it("splits a string path on dots", () => {
    expect(pickPath({ data: { power: true } }, "data.power")).toBe(true);
  });

  it("uses array segments literally, so dotted keys work", () => {
    const payload = JSON.parse(MQTT_PAYLOAD);
    expect(pickPath(payload, ["1.8.0"])).toBe("21557698");
    expect(pickPath(payload, ["32.7.0"])).toBe("230.90");
    expect(pickPath(payload, "1.8.0")).toBeUndefined();
  });

  it("supports nested array segments", () => {
    expect(pickPath({ data: { "1.8.0": 7 } }, ["data", "1.8.0"])).toBe(7);
  });
});

const STATE_SOURCE = `({
  readFrom: "state",
  params: [{ name: "source", label: "Source state", type: "state" }],
  itemList: [
    { name: "energy", label: "Energy", type: "number", role: "value.energy",
      unit: "kWh", source: ["1.8.0"], readOnly: true },
    { name: "power", label: "Power", type: "number", role: "value.power",
      unit: "W", source: ["1.7.0"], readOnly: true },
  ],
})`;
const stateTemplate = new Function(
  "return (" + STATE_SOURCE + ")",
)() as DeviceTemplateShape;

describe("state source templates", () => {
  it("validates a read-only state template", () => {
    expect(validateDeviceTemplate(stateTemplate).errors).toEqual([]);
  });

  it("requires a source state param", () => {
    expect(
      validateDeviceTemplate({ ...stateTemplate, params: [] }).errors,
    ).toContain("state template needs a source param");
  });

  it("rejects writable items in a state template", () => {
    expect(
      validateDeviceTemplate({
        ...stateTemplate,
        itemList: [
          {
            ...stateTemplate.itemList[0],
            readOnly: false,
            foreignWriteName: "energy",
          },
        ],
      }).errors,
    ).toContain("energy: state templates are read-only");
  });

  it("builds an action that listens to the state and parses JSON", () => {
    const logic = buildDeviceLogic(
      stateTemplate,
      STATE_SOURCE,
      { source: "mqtt.0.SHRDZM.3C6105FB24B9.3C6105FB24B9.sensor" },
      "ihome.0.Variables.Meter",
      "meter",
      "Meter",
    );
    expect(logic.kind).toBe("function");
    if (logic.kind !== "function") throw new Error("expected action");
    expect(logic.mode).toBe("statements");
    expect(logic.output).toEqual({ scope: "memory", name: "meter" });
    expect(logic.init).toEqual({ run: false });
    expect(logic.inputs).toEqual({
      source: {
        from: {
          type: "state",
          ref: "mqtt.0.SHRDZM.3C6105FB24B9.3C6105FB24B9.sensor",
        },
        kind: "event",
      },
    });
    expect(logic.expr.code).toContain("JSON.parse");
    expect(logic.expr.code).toContain("Array.isArray");
    expect(
      validateLogicDocument({ version: 3, logics: [logic] }).filter(
        (issue) => issue.severity === "error",
      ),
    ).toEqual([]);
  });
});

it("accepts a param description and rejects a non-string", () => {
  const params = template.params ?? [];
  const withDescription = {
    ...template,
    params: [
      { ...params[0], description: "e.g. http://192.168.1.50:8099" },
      ...params.slice(1),
    ],
  };
  expect(validateDeviceTemplate(withDescription).errors).toEqual([]);

  const bad = {
    ...template,
    params: [{ ...params[0], description: 1 }, ...params.slice(1)],
  };
  expect(validateDeviceTemplate(bad).errors).toContain(
    "baseUrl: description must be a string",
  );
});

it("accepts decimals on number items and rejects invalid values", () => {
  const level = template.itemList[1];
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, decimals: 2 }],
    }).errors,
  ).toEqual([]);
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, decimals: -1 }],
    }).errors,
  ).toContain("level: decimals must be an integer 0-100");
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, decimals: 1.5 }],
    }).errors,
  ).toContain("level: decimals must be an integer 0-100");
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...template.itemList[0], decimals: 2 }],
    }).errors,
  ).toContain("power: decimals is only for number items");
});

it("validates averaged items", () => {
  const level = { ...template.itemList[1], readOnly: true, average: "15m" };
  expect(
    validateDeviceTemplate({ ...template, itemList: [level] }).errors,
  ).toEqual([]);
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, readOnly: false }],
    }).errors,
  ).toContain("level: average needs a read-only item");
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, type: "boolean" }],
    }).errors,
  ).toContain("level: average is only for number items");
  expect(
    validateDeviceTemplate({
      ...template,
      itemList: [{ ...level, average: "soon" }],
    }).errors,
  ).toContain('level: average must be a duration like "15m"');
});

const AVERAGE_SOURCE = `({
  readFrom: "state",
  params: [{ name: "source", label: "Source state", type: "state" }],
  itemList: [
    { name: "power", label: "Power", type: "number", role: "value.power",
      unit: "W", source: ["power"], readOnly: true, decimals: 0,
      average: "15m" },
  ],
})`;
const averageTemplate = new Function(
  "return (" + AVERAGE_SOURCE + ")",
)() as DeviceTemplateShape;

describe("averaged items", () => {
  it("adds a window timer and emits the time-weighted mean", () => {
    const logic = buildDeviceLogic(
      averageTemplate,
      AVERAGE_SOURCE,
      { source: "mqtt.0.meter" },
      "ihome.0.Devices.Meter",
      "meter-average",
      "Meter",
    );
    expect(logic.kind).toBe("function");
    if (logic.kind !== "function") throw new Error("expected action");
    expect(logic.inputs?.average0).toEqual({
      from: { type: "timer", every: "15m" },
      kind: "event",
    });
    expect(logic.expr.code).toContain('item.average !== "15m"');
    expect(logic.expr.code).toContain('$input === "source"');

    // Run the generated action blocks against a fake clock.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const self: Record<string, unknown> = {};
    const writes: { id: string; value: unknown }[] = [];
    let sample = 100;
    const run = (input: string) =>
      new Function("get", "set", "log", "$input", logic.expr.code).call(
        self,
        () => JSON.stringify({ power: sample }),
        (id: string, value: unknown) => writes.push({ id, value }),
        () => {},
        input,
      );

    run("source"); // 100 W at t=0
    expect(writes).toEqual([]);
    vi.advanceTimersByTime(5 * 60_000);
    sample = 200;
    run("source"); // 200 W at t=5m
    vi.advanceTimersByTime(10 * 60_000);
    run("average0"); // window closes at t=15m
    expect(writes).toEqual([{ id: "ihome.0.Devices.Meter.power", value: 167 }]);

    // The next window starts fresh at the boundary.
    writes.length = 0;
    vi.advanceTimersByTime(5 * 60_000);
    sample = 300;
    run("source");
    vi.advanceTimersByTime(10 * 60_000);
    run("average0");
    expect(writes).toEqual([{ id: "ihome.0.Devices.Meter.power", value: 267 }]);
    vi.useRealTimers();
  });
});
