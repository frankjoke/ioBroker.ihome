import { describe, expect, it } from "vitest";
import { runFunctionTest, type FunctionTestHost } from "./function-test";
import type { CallableDefinition } from "./function-library";

const functions: CallableDefinition[] = [
  {
    id: "cToF",
    name: "cToF",
    mode: "expression",
    code: "v*9/5+32",
    callable: true,
    params: ["v"],
  },
  {
    id: "side",
    name: "side",
    mode: "statements",
    code: 'log("x"); set("0_userdata.0.X", 1); return 7',
    callable: true,
    params: [],
  },
  {
    id: "read",
    name: "read",
    mode: "expression",
    code: 'get("0_userdata.0.T") + 1',
    callable: true,
    params: [],
  },
  {
    id: "async",
    name: "async",
    mode: "statements",
    code: 'fetchJson("https://example.com", () => {}); return 1',
    callable: true,
    params: [],
  },
];

function host(): FunctionTestHost {
  return {
    functions,
    describe: (name) =>
      name === "0_userdata.0.T"
        ? {
            value: 3,
            ack: true,
            ts: 1,
            changed: false,
            writable: true,
          }
        : undefined,
    now: () => 1000,
  };
}

describe("runFunctionTest", () => {
  it("returns a value and captures side effects", () => {
    expect(runFunctionTest(host(), "side", [])).toMatchObject({
      ok: true,
      value: 7,
      logs: ["x"],
      writes: [{ name: "0_userdata.0.X", value: 1 }],
    });
  });

  it("reads states through the host without writing them", () => {
    expect(runFunctionTest(host(), "read", [])).toMatchObject({
      ok: true,
      value: 4,
    });
  });

  it("passes arguments and reports unknown functions", () => {
    expect(runFunctionTest(host(), "cToF", [21.5])).toMatchObject({
      ok: true,
      value: 70.7,
    });
    expect(runFunctionTest(host(), "missing", [])).toMatchObject({
      ok: false,
    });
  });

  it("rejects async work in the dry run", () => {
    const result = runFunctionTest(host(), "async", []);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not available/i);
  });
});
