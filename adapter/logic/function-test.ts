import { createLogicRuntime, type NameInfo } from "./runtime";
import type { CallableDefinition } from "./function-library";
import type { FunctionLogic } from "./types";

export interface FunctionTestWrite {
  name: string;
  value: unknown;
  ack: boolean;
  ts?: number;
}

export interface FunctionTestResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  logs: string[];
  writes: FunctionTestWrite[];
  messages: string[];
  notifications: string[];
}

/** Everything the tester needs from the adapter; no state is written. */
export interface FunctionTestHost {
  functions: readonly CallableDefinition[];
  describe(name: string): NameInfo | undefined;
  now(): number;
  nextAstro?(event: string, offset: number, from: number): number | undefined;
  sunPosition?(at: number): { altitude: number; azimuth: number } | undefined;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Run one saved callable against a fresh `this`, capturing side effects. */
export function runFunctionTest(
  host: FunctionTestHost,
  id: string,
  args: unknown[],
): FunctionTestResult {
  const logs: string[] = [];
  const writes: FunctionTestWrite[] = [];
  const messages: string[] = [];
  const notifications: string[] = [];
  const entry = host.functions.find(
    (candidate) => candidate.id === id && candidate.callable === true,
  );
  if (!entry) {
    return {
      ok: false,
      error: `unknown function "${id}"`,
      logs,
      writes,
      messages,
      notifications,
    };
  }
  const definition: FunctionLogic = {
    id: "__function_test",
    name: "Function test",
    kind: "function",
    mode: "statements",
    expr: { code: "return this.NOOP" },
  };
  try {
    const runtime = createLogicRuntime(
      definition,
      {
        describe: host.describe,
        write: (name, value, ack, _forward, _depth, ts) =>
          writes.push({
            name,
            value,
            ack,
            ...(ts === undefined ? {} : { ts }),
          }),
        log: (_level, text) => logs.push(text),
        message: (_level, text) => messages.push(text),
        notify: (_level, title, body) =>
          notifications.push(`${title}: ${body}`),
        fetchJson: () => {
          throw new Error("fetchJson is not available in the function test");
        },
        callPlugin: () => {
          throw new Error(
            "plugin calls are not available in the function test",
          );
        },
        after: () => {
          throw new Error("after is not available in the function test");
        },
        cancelAfter: () => false,
        now: host.now,
        nextAstro: host.nextAstro,
        sunPosition: host.sunPosition,
      },
      { functions: host.functions },
    );
    const value = runtime.callFunction(entry.name, args, Object.create(null));
    return { ok: true, value, logs, writes, messages, notifications };
  } catch (error) {
    return {
      ok: false,
      error: message(error),
      logs,
      writes,
      messages,
      notifications,
    };
  }
}
