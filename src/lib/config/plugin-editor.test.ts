import { describe, expect, it } from "vitest";
import type { PluginView } from "#adapter/plugin-admin.ts";
import { pluginEditorTabs, pluginShowsTimeout } from "./plugin-editor";

function view(extra: Partial<PluginView> = {}): PluginView {
  return {
    id: "u",
    name: "U",
    enabled: true,
    builtin: false,
    timeoutMs: 5000,
    debug: false,
    status: "running",
    hotSettings: false,
    hasCode: false,
    codeLength: 0,
    restartRequired: false,
    staged: false,
    removalPending: false,
    ...extra,
  } as PluginView;
}

describe("pluginShowsTimeout", () => {
  it("shows it for built-ins and code plugins, not content-only ones", () => {
    expect(pluginShowsTimeout(view({ builtin: true }))).toBe(true);
    expect(pluginShowsTimeout(view({ hasCode: true }))).toBe(true);
    expect(pluginShowsTimeout(view())).toBe(false);
  });
});

describe("pluginEditorTabs", () => {
  it("shows Contributions for a content-only user plugin, no Code", () => {
    expect(pluginEditorTabs(view()).map((tab) => tab.id)).toEqual([
      "settings",
      "help",
      "contributions",
    ]);
  });

  it("shows Code only when the plugin has code", () => {
    expect(
      pluginEditorTabs(view({ hasCode: true })).map((tab) => tab.id),
    ).toEqual(["settings", "help", "contributions", "code"]);
  });

  it("keeps built-ins to Settings and Help unless they ship contributions", () => {
    expect(
      pluginEditorTabs(view({ builtin: true, hasCode: false })).map(
        (tab) => tab.id,
      ),
    ).toEqual(["settings", "help"]);
    expect(
      pluginEditorTabs(
        view({
          builtin: true,
          hasCode: false,
          contributions: {
            counts: { logic: 1, functions: 1 },
            total: 2,
          },
        }),
      ).map((tab) => tab.id),
    ).toEqual(["settings", "help", "contributions"]);
  });

  it("keeps declared settings tabs after Settings", () => {
    expect(
      pluginEditorTabs(
        view({
          settingsTabs: [{ id: "zone", label: "Zone", fields: [] }],
        }),
      ).map((tab) => tab.id),
    ).toEqual(["settings", "zone", "help", "contributions"]);
  });
});
