import { it, expect, vi } from "vitest";

const h = vi.hoisted(() => {
  const pageList = "ihome.42.config.pageList";
  const state = { pageRaw: null as unknown };
  return {
    state,
    pageList,
    setState: vi.fn(async (id: string, value: unknown) => {
      if (id === pageList) state.pageRaw = value;
    }),
  };
});

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: {
    namespace: "ihome.42",
    connected: true,
    getState: vi.fn(async (id: string) =>
      id === h.pageList ? { val: h.state.pageRaw } : null,
    ),
    setState: h.setState,
    getObject: vi.fn(async () => ({})),
    emitAsync: vi.fn(async () => ({})),
    wait: vi.fn(async () => {}),
    states: new Map(),
    objects: new Map(),
    enums: { getList: () => [{ id: "rooms.0" }] },
  },
}));

it("materialises a fresh seed in memory without writing it", async () => {
  vi.resetModules();
  const mod = await import("./pages.svelte");
  h.state.pageRaw = "";
  h.setState.mockClear();

  await mod.initPages(() => ({
    version: 0,
    updatedAt: 1,
    pages: [
      {
        id: "rooms",
        title: "Rooms",
        groups: [{ id: "g", title: "Lights", member: { type: "Light" } }],
      },
    ],
  }));
  expect(h.setState).not.toHaveBeenCalled();
  expect(mod.getPageRegistry().pages[0].id).toBe("rooms");
});
