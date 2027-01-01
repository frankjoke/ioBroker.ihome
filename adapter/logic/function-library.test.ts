import { createContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { compileFunctions, type CallableDefinition } from "./function-library";
import {
  createLogicRuntime,
  type NameInfo,
  type RuntimeHooks,
} from "./runtime";
import type { FunctionLogic } from "./types";

const def = (over: Partial<CallableDefinition> = {}): CallableDefinition => ({
  id: "cToF",
  name: "cToF",
  mode: "expression",
  code: "v*9/5+32",
  callable: true,
  params: ["v"],
  ...over,
});

function runtimeWith(
  functions: CallableDefinition[],
  source: string,
  names: Record<string, NameInfo> = {},
) {
  const writes: unknown[][] = [];
  const hooks: RuntimeHooks = {
    describe: (name) => names[name],
    write: (...args) => writes.push(args),
    log: () => {},
    message: () => {},
    notify: () => {},
    fetchJson: () => {},
    callPlugin: () => {},
    after: () => 1,
    cancelAfter: () => false,
    now: () => 1000,
  };
  const def: FunctionLogic = {
    id: "f",
    name: "F",
    kind: "function",
    mode: "statements",
    expr: { code: source },
  };
  const runtime = createLogicRuntime(def, hooks, { functions });
  return { runtime, writes };
}

describe("compileFunctions", () => {
  it("compiles a pure callable and calls it with arguments", () => {
    const context = createContext({});
    const fns = compileFunctions([def()], context, (entry) => entry.id);
    expect(fns.get("cToF")?.call(null, [21.5])).toBe(70.7);
  });

  it("applies optional defaults and lets a caller override them", () => {
    const context = createContext({});
    const fns = compileFunctions(
      [
        def({
          id: "add",
          name: "add",
          mode: "statements",
          code: "return a + b",
          params: ["a", "b"],
          optional: ["b"],
          defaults: { b: "a * 2" },
        }),
      ],
      context,
      (entry) => entry.id,
    );
    const add = fns.get("add");
    expect(add?.call(null, [3])).toBe(9);
    expect(add?.call(null, [3, 4])).toBe(7);
    expect(add?.call(null, [3, undefined])).toBe(9);
    expect(add?.call(null, [3, null])).toBe(9);
  });

  it("rejects an illegal parameter name", () => {
    const context = createContext({});
    expect(() =>
      compileFunctions([def({ params: ["a-b"] })], context, (e) => e.id),
    ).toThrow(/parameter/i);
  });
});

describe("fn in a logic runtime", () => {
  it("calls a pure user function from an action", () => {
    const { runtime, writes } = runtimeWith(
      [def()],
      'set("out", fn("cToF", 21.5)); return this.NOOP',
    );
    runtime.runStatements(
      { code: 'set("out", fn("cToF", 21.5)); return this.NOOP' },
      0,
    );
    expect(writes.at(-1)?.[1]).toBe(70.7);
  });

  it("always binds the caller's this", () => {
    const functions = [
      def({
        id: "hit",
        name: "hit",
        mode: "statements",
        code: "this.hits = (this.hits ?? 0) + 1; return this.hits",
        params: [],
      }),
      def({
        id: "see",
        name: "see",
        mode: "expression",
        code: "this.hits ?? 'none'",
        params: [],
      }),
      def({
        id: "plain",
        name: "plain",
        mode: "expression",
        code: "this.hits ?? 'none'",
        params: [],
      }),
    ];
    const { runtime, writes } = runtimeWith(
      functions,
      'this.hits = 7; set("a", fn("hit")); set("b", fn("hit")); set("c", fn("see")); set("d", fn("plain")); return this.NOOP',
    );
    runtime.runStatements(
      {
        code: 'this.hits = 7; set("a", fn("hit")); set("b", fn("hit")); set("c", fn("see")); set("d", fn("plain")); return this.NOOP',
      },
      0,
    );
    expect(writes.map((w) => w[1])).toEqual([8, 9, 9, 9]);
  });

  it("rejects unknown functions and recursion depth", () => {
    const missing = runtimeWith([], 'return fn("missing")');
    expect(() =>
      missing.runtime.runStatements({ code: 'return fn("missing")' }, 0),
    ).toThrow(/unknown function/);

    const recursive = runtimeWith(
      [
        def({
          id: "loop",
          name: "loop",
          mode: "statements",
          code: 'return fn("loop")',
          params: [],
        }),
      ],
      'return fn("loop")',
    );
    expect(() =>
      recursive.runtime.runStatements({ code: 'return fn("loop")' }, 0),
    ).toThrow(/depth|recursion|stack/i);
  });
});
