import { it, expect } from "vitest";
import type { LogicDef } from "#logic/types.ts";
import {
  renameLogicInDocument,
  renameLogicRefs,
  renameMemoryRefs,
  renameStateRefs,
} from "#lib/config/logic-rename.ts";

it("rewrites bare memory refs, not states or the output name", () => {
  const logic = {
    id: "reader",
    name: "reader",
    kind: "function",
    inputs: {
      m: { from: { type: "memory", ref: "old" }, kind: "variable" },
      s: { from: { type: "state", ref: "old.state" }, kind: "event" },
    },
    output: { scope: "memory", name: "out" },
    expr: { code: 'get("old") + 1' },
  } as LogicDef;

  const next = renameMemoryRefs(logic, "old", "new");
  expect(next.inputs?.m.from).toEqual({ type: "memory", ref: "new" });
  expect(next.inputs?.s.from).toEqual({ type: "state", ref: "old.state" });
  expect((next as { expr?: unknown }).expr).toEqual({
    code: 'get("new") + 1',
  });
  expect(next.output).toEqual({ scope: "memory", name: "out" });
  // The source document is untouched.
  expect(logic.inputs?.m.from).toEqual({ type: "memory", ref: "old" });
});

it("rewrites state names inside code calls", () => {
  const logic = {
    id: "writer",
    name: "writer",
    kind: "function",
    expr: { code: 'state("old").set(1)' },
  } as LogicDef;
  expect(
    (renameMemoryRefs(logic, "old", "new") as { expr: unknown }).expr,
  ).toEqual({ code: 'state("new").set(1)' });

  const plain = {
    ...logic,
    expr: { code: 'set("old", 1)' },
  } as LogicDef;
  expect(
    (renameMemoryRefs(plain, "old", "new") as { expr: unknown }).expr,
  ).toEqual({ code: 'set("new", 1)' });
});

it("rewrites $logic triggers, and only the renamed one", () => {
  const logic = {
    id: "sink",
    name: "sink",
    kind: "machine",
    states: {
      A: { on: [{ on: "$logic.old" }, { on: "$logic.other" }] },
    },
  } as LogicDef;
  const next = renameLogicRefs(logic, "old", "new");
  const rows = (next as unknown as { states: { A: { on: { on: string }[] } } })
    .states.A.on;
  expect(rows[0].on).toBe("$logic.new");
  expect(rows[1].on).toBe("$logic.other");
});

it("rewrites state references in code and structured fields", () => {
  const logic = {
    id: "m",
    name: "M",
    kind: "machine",
    start: "old",
    init: { state: "old" },
    states: {
      old: {
        enter: { code: 'goto("old")' },
        exit: { code: 'goto("old")' },
        after: { time: "1m", goto: "old" },
        on: [
          {
            on: "e",
            mode: "function",
            do: { code: 'goto("old")\nif (get("x")) goto("old")' },
          },
          { on: "e", goto: "old" },
        ],
      },
    },
    all: { on: [{ on: "e", goto: "old", do: { code: 'goto("old")' } }] },
  } as const;
  const next = renameStateRefs(logic as never, "old", "new") as any;
  expect(next.start).toBe("new");
  expect(next.init.state).toBe("new");
  expect(next.states.old.after.goto).toBe("new");
  expect(next.states.old.on[0].do.code).toBe(
    'goto("new")\nif (get("x")) goto("new")',
  );
  expect(next.states.old.on[1].goto).toBe("new");
  expect(next.states.old.enter.code).toBe('goto("new")');
  expect(next.states.old.exit.code).toBe('goto("new")');
  expect(next.all.on[0].goto).toBe("new");
  expect(next.all.on[0].do.code).toBe('goto("new")');
});

it("leaves output maps and non-action state payloads untouched", () => {
  const logic = {
    id: "m",
    name: "M",
    kind: "machine",
    init: { state: { code: 'goto("old")' } },
    output: {
      scope: "state",
      ref: "x",
      type: "string",
      map: { code: 'goto("old")', state: "old" },
    },
    states: {
      A: {
        on: [
          {
            on: "e",
            if: { code: 'goto("old")' },
            log: { text: "old" },
            is: { op: "eq", value: { state: "old", code: 'goto("old")' } },
          },
        ],
      },
    },
  } as const;
  const next = renameStateRefs(logic as never, "old", "new");
  expect(next).toEqual(logic);
  const memoryLogic = {
    ...logic,
    output: {
      ...logic.output,
      map: { code: 'get("old")', state: "old", ref: "old" },
    },
  };
  expect(renameMemoryRefs(memoryLogic as never, "old", "new").output).toEqual(
    memoryLogic.output,
  );
});

it("renames a logic with its default memory and references, refusing duplicates", () => {
  const target = {
    id: "old",
    name: "Old label",
    kind: "function",
    output: { scope: "memory" },
    expr: { code: 'get("old")' },
  } as LogicDef;
  const sink = {
    id: "sink",
    name: "Sink",
    kind: "machine",
    inputs: {
      m: { from: { type: "memory", ref: "old" }, kind: "variable" },
    },
    states: { A: { on: [{ on: "$logic.old" }] } },
  } as LogicDef;
  const next = renameLogicInDocument([target, sink], "old", "fresh");
  expect(next).not.toBeNull();
  expect(next![0].id).toBe("fresh");
  expect((next![0] as { name?: string }).name).toBeUndefined();
  expect(next![0].output).toEqual({ scope: "memory", name: "fresh" });
  expect((next![0] as { expr: { code: string } }).expr.code).toBe(
    'get("fresh")',
  );
  expect(next![1].inputs?.m.from).toEqual({ type: "memory", ref: "fresh" });
  expect(
    (next![1] as unknown as { states: { A: { on: { on: string }[] } } })
      .states.A.on[0].on,
  ).toBe("$logic.fresh");
  expect(renameLogicInDocument([target, sink], "old", "sink")).toBeNull();
});

it("rewrites memory refs inside statement code", () => {
  const logic = {
    id: "m",
    name: "M",
    kind: "machine",
    states: {
      A: {
        on: [
          {
            on: "e",
            mode: "function",
            do: { code: 'set("old", 1)\nget("old")' },
          },
        ],
      },
    },
  } as const;
  const next = renameMemoryRefs(logic as never, "old", "new") as any;
  expect(next.states.A.on[0].do.code).toBe('set("new", 1)\nget("new")');
});
