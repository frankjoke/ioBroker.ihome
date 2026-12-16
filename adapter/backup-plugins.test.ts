import { describe, it, expect } from "vitest";
import type { AdapterPlugin } from "./plugin-ops";
import type { PluginSettingsDocument } from "./plugin-config";
import { restorePluginRuntime } from "./backup-plugins";

function clockPlugin(extra: Partial<AdapterPlugin> = {}): AdapterPlugin {
  return {
    id: "clock",
    name: "Clock",
    enabled: true,
    builtin: false,
    timeoutMs: 5000,
    debug: false,
    ...extra,
  };
}

function emptyDoc(
  settings: PluginSettingsDocument["settings"] = {},
): PluginSettingsDocument {
  return { version: 1, settings, staged: [], removals: [] };
}

describe("restorePluginRuntime", () => {
  it("passes restored settings to file merging so stale target settings cannot leak", async () => {
    const calls: string[] = [];
    let mergedSettings: PluginSettingsDocument | null = null;
    let committed: PluginSettingsDocument | null = null;
    const restored = emptyDoc({
      clock: { enabled: true, timeoutMs: 5000, debug: false },
    });
    await restorePluginRuntime({
      seeded: [clockPlugin()],
      restored,
      mergeFiles: async (plugins, settings) => {
        calls.push("mergeFiles");
        mergedSettings = settings;
        // Same fallback mergePluginFiles uses: settings come only from the
        // restored doc, never from the target's previous document.
        const entry = settings.settings.clock;
        expect(entry?.settings).toBeUndefined();
        return plugins.map((plugin) => ({
          ...plugin,
          ...(entry?.settings ? { settings: entry.settings } : {}),
        }));
      },
      commit: async (_plugins, settings) => {
        calls.push("commit");
        committed = settings;
      },
      syncCollections: async () => {
        calls.push("syncCollections");
        return false;
      },
      reloadNetworkDevices: async () => {
        calls.push("reloadNetworkDevices");
      },
      loadLogics: async () => {
        calls.push("loadLogics");
      },
      stopHost: async () => {
        calls.push("stopHost");
      },
      startHost: async () => {
        calls.push("startHost");
      },
    });
    expect(mergedSettings).not.toBeNull();
    expect(committed).not.toBeNull();
    expect(JSON.stringify(committed)).not.toContain("old-target-token");
    expect((committed as unknown as PluginSettingsDocument).settings.clock)
      .toMatchObject({ enabled: true, timeoutMs: 5000, debug: false });
    expect(calls).toEqual([
      "mergeFiles",
      "commit",
      "syncCollections",
      "reloadNetworkDevices",
      "stopHost",
      "startHost",
    ]);
  });

  it("reloads logics only when collections changed, after network devices", async () => {
    const calls: string[] = [];
    await restorePluginRuntime({
      seeded: [],
      restored: emptyDoc(),
      mergeFiles: async (plugins) => {
        calls.push("mergeFiles");
        return plugins;
      },
      commit: async () => {
        calls.push("commit");
      },
      syncCollections: async () => {
        calls.push("syncCollections");
        return true;
      },
      reloadNetworkDevices: async () => {
        calls.push("reloadNetworkDevices");
      },
      loadLogics: async () => {
        calls.push("loadLogics");
      },
      stopHost: async () => {
        calls.push("stopHost");
      },
      startHost: async () => {
        calls.push("startHost");
      },
    });
    expect(calls).toEqual([
      "mergeFiles",
      "commit",
      "syncCollections",
      "reloadNetworkDevices",
      "loadLogics",
      "stopHost",
      "startHost",
    ]);
  });

  it("leaves the old plugin host running when file merging fails", async () => {
    const calls: string[] = [];
    await expect(
      restorePluginRuntime({
        seeded: [clockPlugin()],
        restored: emptyDoc(),
        mergeFiles: async () => {
          calls.push("mergeFiles");
          throw new Error("broken folder");
        },
        commit: async () => {
          calls.push("commit");
        },
        syncCollections: async () => {
          calls.push("syncCollections");
          return false;
        },
        reloadNetworkDevices: async () => {
          calls.push("reloadNetworkDevices");
        },
        loadLogics: async () => {
          calls.push("loadLogics");
        },
        stopHost: async () => {
          calls.push("stopHost");
        },
        startHost: async () => {
          calls.push("startHost");
        },
      }),
    ).rejects.toThrow("broken folder");
    expect(calls).toEqual(["mergeFiles"]);
  });
});
