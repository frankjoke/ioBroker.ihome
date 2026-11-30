import { expect, it } from "vitest";
import {
  ipluginIndexUrl,
  ipluginUrl,
  loadIPluginIndex,
  parseIPluginIndex,
  parseIPluginManifest,
  sortIPlugins,
  toolEntries,
} from "./manifest";

it("parses a manifest and the index", () => {
  const manifest = {
    id: "diagnostics",
    title: "iPlugin diagnostics",
    optional: true,
    order: 900,
    icon: "troubleshoot",
    version: "0.1.0",
  };
  expect(parseIPluginManifest(manifest)).toEqual(manifest);
  expect(
    parseIPluginIndex({ version: 1, builtAt: 42, plugins: [manifest] }),
  ).toEqual({ version: 1, builtAt: 42, plugins: [manifest] });
  expect(parseIPluginManifest({ id: "Bad Id", title: "x" })).toBeNull();
  expect(parseIPluginManifest({ id: "x", title: "" })).toBeNull();
  expect(parseIPluginIndex({ version: 2, builtAt: 1, plugins: [] })).toBeNull();
});

it("parses tool flags and filters the tools list", () => {
  expect(
    parseIPluginManifest({
      id: "settings",
      title: "Settings",
      tools: true,
      defaultMode: "tab",
    }),
  ).toEqual({
    id: "settings",
    title: "Settings",
    tools: true,
    defaultMode: "tab",
  });
  expect(
    parseIPluginManifest({ id: "x", title: "X", defaultMode: "popup" }),
  ).toEqual({ id: "x", title: "X" });
  expect(
    toolEntries({
      version: 1,
      builtAt: 1,
      plugins: [
        { id: "settings", title: "Settings", order: 20, tools: true },
        { id: "plugins", title: "Plugins", order: 10 },
        { id: "chart", title: "Chart", order: 30, tools: true },
      ],
    }).map((entry) => entry.id),
  ).toEqual(["settings", "chart"]);
  expect(toolEntries(null)).toEqual([]);
});

it("sorts by order then title", () => {
  const plugins = [
    { id: "b", title: "B", order: 20 },
    { id: "a", title: "A", order: 10 },
    { id: "c", title: "C" },
  ];
  expect(sortIPlugins(plugins).map((p) => p.id)).toEqual(["a", "b", "c"]);
});

it("builds URLs from the app base", () => {
  expect(ipluginIndexUrl("https://h/ihome/")).toBe(
    "https://h/ihome/iplugins/index.json",
  );
  expect(ipluginUrl("https://h/ihome", "diagnostics", 42)).toBe(
    "https://h/ihome/iplugins/diagnostics.html?v=42",
  );
});

it("loads a valid index and tolerates a missing/broken one", async () => {
  const index = { version: 1 as const, builtAt: 1, plugins: [] };
  const ok = async () => ({ ok: true, json: async () => index }) as Response;
  const missing = async () => ({ ok: false }) as Response;
  const broken = async () => ({ ok: true, json: async () => ({}) }) as Response;
  expect(await loadIPluginIndex("https://h/ihome/", ok)).toEqual(index);
  expect(await loadIPluginIndex("https://h/ihome/", missing)).toBeNull();
  expect(await loadIPluginIndex("https://h/ihome/", broken)).toBeNull();
});
