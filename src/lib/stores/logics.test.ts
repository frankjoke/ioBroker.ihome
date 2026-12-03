import { it, expect, vi } from "vitest";

const h = vi.hoisted(() => {
  const state = { value: null as unknown };
  const setState = vi.fn(async (_id: string, value: unknown) => {
    state.value = value;
  });
  return { state, setState };
});

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: {
    namespace: "ihome.42",
    connected: true,
    wait: vi.fn(async () => {}),
    getState: vi.fn(async () =>
      h.state.value === null ? null : { value: h.state.value },
    ),
    getObject: vi.fn(async () => ({ _id: "doc" })),
    emitAsync: vi.fn(async () => {}),
    setState: h.setState,
  },
}));

vi.mock("#lib/stores/program-states.svelte.ts", () => ({
  registerProgramStateId: vi.fn(),
}));

const withLogics = (logics: unknown[]) =>
  JSON.stringify({ version: 3, logics });

const brokenLogic = (id = "broken") => ({
  id,
  name: id,
  kind: "function" as const,
  output: { scope: "memory" as const },
  expr: { code: "set(, 1)" },
});

async function load(value: string) {
  h.state.value = value;
  h.setState.mockClear();
  vi.resetModules();
  const store = await import("./logics.svelte");
  await store.initLogics();
  return store;
}

it("lets an already-broken document be disabled", async () => {
  const store = await load(withLogics([brokenLogic()]));
  const doc = store.getLogicDocument();
  const next = {
    ...doc,
    logics: doc.logics.map((logic) => ({ ...logic, enabled: false })),
  };
  store.commitLogics(next);
  expect(await store.flushLogics()).toBe(true);
  expect(h.setState).toHaveBeenCalledTimes(1);
  const written = JSON.parse(String(h.state.value));
  expect(written.logics[0].enabled).toBe(false);
});

it("still refuses to add a new error over a clean document", async () => {
  const store = await load(withLogics([]));
  const doc = store.getLogicDocument();
  store.commitLogics({ ...doc, logics: [brokenLogic("bad")] });
  expect(await store.flushLogics()).toBe(false);
  expect(h.setState).not.toHaveBeenCalled();
});
