import { describe, it, expect } from "vitest";
import {
  BACKUP_PARTS,
  type BackupBundle,
  type BackupFile,
  type PortableObject,
} from "./backup-model";
import {
  applyBackup,
  exportBackup,
  parseBackupMessage,
  previewBackup,
  type BackupHost,
} from "./backup";

function glob(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
}

class FakeHost implements BackupHost {
  readonly namespace: string;
  readonly adapterVersion = "0.6.28";
  objects = new Map<string, Record<string, any>>();
  states = new Map<string, { val: unknown; ack?: boolean }>();
  files = new Map<string, string | Uint8Array>();
  native: Record<string, unknown> = {};
  nativeWrites: Record<string, unknown>[] = [];
  writes: { op: string; id: string }[] = [];
  failOn?: { op: string; id: string };

  constructor(namespace = "ihome.0") {
    this.namespace = namespace;
  }

  private record(op: string, id: string): void {
    if (this.failOn?.op === op && this.failOn.id === id) {
      throw new Error(`injected ${op} failure at ${id}`);
    }
    this.writes.push({ op, id });
  }

  async listObjects(pattern: string): Promise<Record<string, Record<string, unknown>>> {
    const re = glob(pattern);
    const out: Record<string, Record<string, unknown>> = {};
    for (const [id, object] of this.objects) {
      if (re.test(id)) out[id] = object;
    }
    return out;
  }
  async getObject(id: string): Promise<Record<string, unknown> | null> {
    return (this.objects.get(id) as Record<string, unknown>) ?? null;
  }
  async objectExists(id: string): Promise<boolean> {
    return this.objects.has(id);
  }
  async getState(id: string): Promise<{ val: unknown; ack?: boolean } | null> {
    return this.states.get(id) ?? null;
  }
  async setObject(id: string, object: PortableObject): Promise<void> {
    this.record("setObject", id);
    this.objects.set(id, { _id: id, ...structuredClone(object) });
  }
  async deleteObject(id: string): Promise<void> {
    this.record("deleteObject", id);
    this.objects.delete(id);
  }
  async setState(id: string, state: { val: unknown; ack: boolean }): Promise<void> {
    this.record("setState", id);
    this.states.set(id, { ...state });
  }
  async deleteState(id: string): Promise<void> {
    this.record("deleteState", id);
    this.states.delete(id);
  }
  async ensureStateObject(id: string, name: string): Promise<void> {
    if (this.objects.has(id)) return;
    this.record("ensureStateObject", id);
    this.objects.set(id, {
      _id: id,
      type: "state",
      common: {
        name,
        type: "string",
        role: "text.json",
        read: true,
        write: true,
      },
      native: {},
    });
  }
  getNative(): Record<string, unknown> {
    return structuredClone(this.native);
  }
  async setNative(next: Record<string, unknown>): Promise<void> {
    this.nativeWrites.push(structuredClone(next));
    this.native = structuredClone(next);
  }
  async listFiles(root: string): Promise<string[]> {
    const prefix = `${root.replace(/\/+$/, "")}/`;
    return [...this.files.keys()].filter((path) => path.startsWith(prefix)).sort();
  }
  async readFile(path: string): Promise<string | Uint8Array> {
    const data = this.files.get(path);
    if (data === undefined) throw new Error(`missing file: ${path}`);
    return data;
  }
  async writeFile(path: string, data: string | Uint8Array): Promise<void> {
    this.record("writeFile", path);
    this.files.set(path, structuredClone(data));
  }
  async deleteFile(path: string): Promise<void> {
    this.record("deleteFile", path);
    this.files.delete(path);
  }
}

function setState(host: FakeHost, id: string, val: unknown, ack = true): void {
  host.states.set(id, { val, ack });
}

function setObject(
  host: FakeHost,
  id: string,
  type = "state",
  common: Record<string, unknown> = {},
  native: Record<string, unknown> = {},
): void {
  host.objects.set(id, { _id: id, type, common, native });
}

function addSetup(host: FakeHost): void {
  const ns = host.namespace;
  // Config documents and their state objects.
  const docs: Record<string, unknown> = {
    pageList: {
      version: 1,
      updatedAt: 1,
      pages: [
        {
          id: "p1",
          tiles: [
            {
              id: "t1",
              rule: `${ns}.Devices.A == 1 && zigbee.0.living.temp > 0 && alias.0.Missing.x == 1`,
            },
          ],
        },
      ],
    },
    overrideList: { version: 1, updatedAt: 1, overrides: [] },
    iconPool: { version: 1, updatedAt: 1, icons: [] },
    settings: { pin: "1234" },
    pluginPages: { version: 1, pages: [] },
    logicList: {
      version: 1,
      updatedAt: 1,
      logics: [{ id: "L1", state: `${ns}.Devices.A` }],
    },
    functionList: { version: 1, updatedAt: 1, functions: [] },
    variableList: {
      version: 1,
      updatedAt: 1,
      variables: [{ id: "v", stateId: `${ns}.Devices.A.temp` }],
    },
    historyList: { version: 1, updatedAt: 1, entries: [] },
    pluginSettings: {
      version: 1,
      settings: {
        clock: { enabled: true, timeoutMs: 5000, debug: false },
      },
      staged: [],
      removals: [],
    },
  };
  for (const [name, val] of Object.entries(docs)) {
    const id = `${ns}.config.${name}`;
    setObject(host, id, "state", { name, type: "string", role: "text.json" });
    setState(host, id, JSON.stringify(val));
  }
  // Legacy states that must not be exported.
  setObject(host, `${ns}.config.pageListV1`, "state", {});
  setState(host, `${ns}.config.pageListV1`, "{}");

  // Reserved roots and owned state tree.
  setObject(host, `${ns}.phone.home`, "state", {});
  setState(host, `${ns}.phone.home`, "{}");
  setObject(host, `${ns}.info.pushSubscriptions`, "state", {});
  setState(host, `${ns}.info.pushSubscriptions`, "[]");
  setObject(host, `${ns}.Logic.L1`, "state", {});
  setState(host, `${ns}.Logic.L1`, "0");
  setObject(host, `${ns}.Devices.A`, "channel", {});
  setObject(host, `${ns}.Devices.A.temp`, "state", {
    custom: {
      ihome: { version: 1, variableName: "Temp", overrides: [{ id: "o" }] },
      "iot.0": { smartName: { de: "Temperatur", smartType: "LIGHT" }, keep: 1 },
    },
  });
  setState(host, `${ns}.Devices.A.temp`, 3.5);
  setObject(host, "system.adapter.alias.0", "instance", {});

  // Options tree.
  setObject(host, "ihome.meta.Options", "device", {}, { ihomeOptions: true });
  setObject(host, "ihome.meta.Options.G", "channel", {});
  setObject(host, "ihome.meta.Options.G.Soll", "state", {});
  setState(host, "ihome.meta.Options.G.Soll", 20);

  // Files.
  host.files.set("icons/a.svg", "<svg/>");
  host.files.set(
    `templates/device/a.json`,
    JSON.stringify({
      format: "ihome-template",
      version: 2,
      kind: "device",
      definition: { id: "a", ref: `${ns}.Devices.A` },
    }),
  );
  host.files.set(
    "plugins/clock/plugin.json",
    JSON.stringify({ id: "clock", name: "Clock" }),
  );
  host.files.set("plugins/clock/index.js", "module.exports = () => ({ call() {} });");
  host.files.set(
    "external-access/users.json",
    JSON.stringify({ version: 1, users: [] }),
  );

  host.native = {
    vapidPublicKey: "pub",
    vapidPrivateKey: "priv",
    networkDevices: [],
    plugins: [
      { id: "external-access", name: "External", builtin: true, enabled: true, timeoutMs: 5000, debug: false },
      { id: "clock", name: "Clock", builtin: false, enabled: true, timeoutMs: 5000, debug: false },
    ],
  };
}

function fakeWithSetup(namespace = "ihome.0"): FakeHost {
  const host = new FakeHost(namespace);
  addSetup(host);
  return host;
}

function fakeEmpty(namespace: string): FakeHost {
  const host = new FakeHost(namespace);
  host.native = {
    vapidPublicKey: "",
    vapidPrivateKey: "",
    plugins: [
      { id: "external-access", name: "External", builtin: true, enabled: true, timeoutMs: 5000, debug: false },
    ],
  };
  return host;
}

function snapshot(host: FakeHost): unknown {
  const sorted = <T>(map: Map<string, T>) =>
    [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  return {
    objects: sorted(host.objects),
    states: sorted(host.states),
    files: sorted(host.files),
    native: host.native,
  };
}

describe("backup export", () => {
  it("exports all nine parts, excludes legacy/reserved ids and includes secrets", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    expect(bundle.format).toBe("ihome-backup");
    expect(bundle.version).toBe(1);
    expect(bundle.source.namespace).toBe("ihome.0");
    expect(bundle.generatedBy.adapter).toBe("0.6.28");
    expect(bundle.sensitive).toBe(true);
    expect(Object.keys(bundle.parts)).toEqual([...BACKUP_PARTS]);

    const states = JSON.stringify(bundle.parts.states);
    expect(states).not.toContain("ihome.0.config.");
    expect(states).not.toContain("ihome.0.phone.");
    expect(states).not.toContain("ihome.0.info.");
    expect(states).not.toContain("ihome.0.Logic.");
    expect(states).toContain("ihome.0.Devices.A.temp");
    expect(bundle.parts.states.objects.find((o) => o.id === "ihome.0.Devices.A.temp"))
      .toMatchObject({ state: { val: 3.5, ack: true } });
    expect(bundle.parts.states.objects).not.toContainEqual(
      expect.objectContaining({ object: expect.objectContaining({ _id: expect.anything() }) }),
    );

    expect(bundle.parts.ui.documents).toMatchObject({
      pageList: { version: 1 },
      sparkList: null,
    });
    expect(bundle.parts.ui.documents).not.toHaveProperty("pageListV1");
    expect(bundle.parts.ui.files).toContainEqual(
      expect.objectContaining({ path: "icons/a.svg", encoding: "utf8" }),
    );
    expect(bundle.parts.templates.files[0].path).toBe("templates/device/a.json");
    expect(bundle.parts.plugins.files.map((f) => f.path).sort()).toEqual([
      "external-access/users.json",
      "plugins/clock/index.js",
      "plugins/clock/plugin.json",
    ]);
    expect(bundle.parts.plugins.nativePlugins).toEqual([
      expect.objectContaining({ id: "clock" }),
    ]);
    expect(bundle.parts.server.native).toMatchObject({
      vapidPublicKey: "pub",
      vapidPrivateKey: "priv",
    });
    expect(bundle.parts.server.native).not.toHaveProperty("plugins");
    expect(bundle.parts.server.objects.map((o) => o.id).sort()).toEqual(
      ["ihome.0.info.pushSubscriptions", "ihome.0.phone.home"].sort(),
    );
    expect(bundle.parts.options.objects.map((o) => o.id)).toContain(
      "ihome.meta.Options.G.Soll",
    );
    expect(bundle.parts.variables.names).toContainEqual({
      stateId: "ihome.0.Devices.A.temp",
      variableName: "Temp",
      smartName: { de: "Temperatur", smartType: "LIGHT" },
    });
    expect(JSON.stringify(bundle)).not.toContain("password");
    expect(bundle.parts.plugins.files.find((f) => f.path === "external-access/users.json")?.encoding).toBe("utf8");
  });
});

describe("backup apply", () => {
  it("applies ui only and leaves every other part untouched", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    const before = snapshot(host) as any;
    const result = await applyBackup(host, bundle, ["ui"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.applied).toEqual(["ui"]);
    expect(result.restartRequired).toBe(false);
    expect(host.states.get("ihome.0.config.logicList")).toEqual(
      before.states.find(([id]: [string]) => id === "ihome.0.config.logicList")?.[1],
    );
    expect(host.files.get("templates/device/a.json")).toBe(
      before.files.find(([id]: [string]) => id === "templates/device/a.json")?.[1],
    );
    expect(host.native).toEqual(before.native);
    expect(host.files.has("icons/a.svg")).toBe(true);
    const pageList = JSON.parse(String(host.states.get("ihome.0.config.pageList")?.val));
    expect(pageList.updatedAt).toBeGreaterThan(1);
    expect(pageList.pages[0].tiles[0].rule).toContain("ihome.0.Devices.A");
  });

  it("restores variable/smartName metadata by merging only custom keys", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    const target = fakeEmpty("ihome.0");
    setObject(
      target,
      "ihome.0.Devices.A.temp",
      "state",
      {
        name: "Existing",
        custom: {
          "influxdb.0": { enabled: true },
          ihome: { version: 1, updatedAt: 1, overrides: [{ id: "o" }] },
          "iot.0": { keep: 1 },
        },
      },
      { keep: true },
    );
    const result = await applyBackup(target, bundle, ["variables"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const object = target.objects.get("ihome.0.Devices.A.temp")!;
    expect(object.common.name).toBe("Existing");
    expect(object.common.custom["influxdb.0"]).toEqual({ enabled: true });
    expect(object.common.custom.ihome).toMatchObject({
      variableName: "Temp",
      overrides: [{ id: "o" }],
    });
    expect(object.common.custom["iot.0"]).toMatchObject({
      keep: 1,
      smartName: { de: "Temperatur", smartType: "LIGHT" },
    });
    expect(object.native).toEqual({ keep: true });
  });

  it("warns and skips missing name targets and converts legacy variableList backups", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    (bundle.parts as any).variables = {
      documents: {
        variableList: {
          version: 1,
          variables: [
            { id: "v", name: "Legacy", stateId: "ihome.0.Devices.A.temp" },
            { id: "m", name: "Gone", stateId: "missing.0.state" },
          ],
        },
      },
    };
    const beforeVariableList = JSON.stringify(
      host.states.get("ihome.0.config.variableList"),
    );
    const result = await applyBackup(host, bundle, ["variables"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings.join("\n")).toMatch(/missing\.0\.state/);
    expect(
      host.objects.get("ihome.0.Devices.A.temp")!.common.custom.ihome
        .variableName,
    ).toBe("Legacy");
    expect(JSON.stringify(host.states.get("ihome.0.config.variableList"))).toBe(
      beforeVariableList,
    );
  });

  it("applies legacy variable names after restored state objects", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    const legacyState = bundle.parts.states.objects.find(
      (entry) => entry.id === "ihome.0.Devices.A.temp",
    )!;
    delete legacyState.object.common.custom;
    (bundle.parts as any).variables = {
      documents: {
        variableList: {
          version: 1,
          variables: [
            {
              id: "v",
              name: "LegacyTemp",
              stateId: "ihome.0.Devices.A.temp",
            },
          ],
        },
      },
    };
    const target = fakeWithSetup();
    const result = await applyBackup(target, bundle, ["variables", "states"]);
    expect(result.ok).toBe(true);
    const object = target.objects.get("ihome.0.Devices.A.temp")!;
    expect(object.common.custom.ihome.variableName).toBe("LegacyTemp");
  });

  it("replaces options and state scopes only and deletes stale items in scope", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    setObject(host, "ihome.0.Devices.Stale", "state", {});
    setState(host, "ihome.0.Devices.Stale", 1);
    setObject(host, "ihome.meta.Options.Stale", "state", {});
    setState(host, "ihome.meta.Options.Stale", 1);
    host.files.set("icons/old.svg", "<svg/>");

    const result = await applyBackup(host, bundle, ["states", "options", "ui"]);
    expect(result.ok).toBe(true);
    expect(host.objects.has("ihome.0.Devices.Stale")).toBe(false);
    expect(host.states.has("ihome.0.Devices.Stale")).toBe(false);
    expect(host.objects.has("ihome.meta.Options.Stale")).toBe(false);
    expect(host.objects.has("ihome.0.config.pageList")).toBe(true);
    expect(host.objects.has("ihome.0.phone.home")).toBe(true);
    expect(host.files.has("icons/old.svg")).toBe(false);
    expect(host.states.get("ihome.0.Devices.A.temp")?.val).toBe(3.5);
    expect(host.states.get("ihome.meta.Options.G.Soll")?.val).toBe(20);
  });

  it("remaps ihome.0 to ihome.1 for docs, ids, objects and template paths", async () => {
    const source = fakeWithSetup("ihome.0");
    const bundle = await exportBackup(source);
    const target = fakeEmpty("ihome.1");
    const result = await applyBackup(target, bundle, [
      "ui",
      "states",
      "templates",
      "options",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pageList = String(target.states.get("ihome.1.config.pageList")?.val);
    expect(pageList).toContain("ihome.1.Devices.A");
    expect(pageList).not.toContain("ihome.0.");
    expect([...target.objects.keys()]).toEqual(
      expect.arrayContaining(["ihome.0.Devices.A".replace("ihome.0", "ihome.1") + ".temp"]),
    );
    expect([...target.files.keys()]).toContain("templates/ihome.1/device/a.json");
    expect(String(target.files.get("templates/ihome.1/device/a.json"))).toContain(
      "ihome.1.Devices.A",
    );
    expect(String(target.files.get("templates/ihome.1/device/a.json"))).not.toContain(
      "ihome.0.",
    );
    expect([...target.files.keys()]).toContain("icons/a.svg");
    expect([...target.objects.keys()]).toContain("ihome.meta.Options.G.Soll");
    expect(target.states.get("ihome.meta.Options.G.Soll")?.val).toBe(20);
  });

  it("rejects invalid selected part with no writes and unselected bad part is ignored", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    bundle.parts.logic.documents.logicList = "bad";
    const before = snapshot(host);
    const failed = await applyBackup(host, bundle, ["logic"]);
    expect(failed.ok).toBe(false);
    expect(snapshot(host)).toEqual(before);

    const uiOnly = await applyBackup(host, bundle, ["ui"]);
    expect(uiOnly.ok).toBe(true);

    const brokenUi = {
      ...bundle,
      parts: { ...bundle.parts, ui: {} },
    };
    const before2 = snapshot(host);
    const failed2 = await applyBackup(host, brokenUi, ["ui"]);
    expect(failed2.ok).toBe(false);
    expect(snapshot(host)).toEqual(before2);
  });

  it("stops mid-way and reports already applied parts", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    const extra = structuredClone(bundle.parts.states.objects[0]);
    extra.id = "ihome.0.Devices.Fail";
    bundle.parts.states.objects.push(extra);
    host.failOn = { op: "setObject", id: "ihome.0.Devices.Fail" };
    const result = await applyBackup(host, bundle, ["logic", "states"]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.applied).toEqual(["logic"]);
    expect(result.error).toContain("injected setObject failure");
  });

  it("preserves plugins inside server native and reports restartRequired", async () => {
    const target = fakeEmpty("ihome.0");
    const source = fakeWithSetup("ihome.0");
    const bundle = await exportBackup(source);
    const currentPlugins = structuredClone(target.native.plugins);
    const result = await applyBackup(target, bundle, ["plugins", "server"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restartRequired).toBe(true);
    expect(target.native.vapidPrivateKey).toBe("priv");
    expect(target.native.plugins).toContainEqual(
      expect.objectContaining({ id: "external-access", builtin: true }),
    );
    expect(target.native.plugins).toContainEqual(
      expect.objectContaining({ id: "clock", builtin: false }),
    );
    expect(currentPlugins).toHaveLength(1);
    // Plugin files are restored and stale files in scope are removed.
    expect([...target.files.keys()]).toContain("plugins/clock/plugin.json");
    expect(target.states.get("ihome.0.phone.home")?.val).toBe("{}");
    expect(target.states.get("ihome.0.info.pushSubscriptions")?.val).toBe("[]");
  });

  it("dedupes migrated legacy file plugins in native.plugins", async () => {
    const source = fakeWithSetup("ihome.0");
    source.native.plugins = [
      {
        id: "external-access",
        name: "External Access",
        enabled: true,
        timeoutMs: 5000,
        debug: false,
        settings: { dir: "/old" },
      },
      {
        id: "clock",
        name: "Clock",
        enabled: true,
        timeoutMs: 5000,
        debug: false,
      },
    ];
    const bundle = await exportBackup(source);
    expect(
      bundle.parts.plugins.nativePlugins.map((p) => p.id).sort(),
    ).toEqual(["clock", "external-access"]);

    const target = fakeEmpty("ihome.0");
    target.native.plugins = [
      {
        id: "external-access",
        name: "External",
        builtin: true,
        enabled: true,
        timeoutMs: 5000,
        debug: false,
      },
      {
        id: "other",
        name: "Other",
        enabled: false,
        timeoutMs: 5000,
        debug: false,
      },
    ];
    const result = await applyBackup(target, bundle, ["plugins"]);
    expect(result.ok).toBe(true);
    const plugins = target.native.plugins as Record<string, unknown>[];
    const ids = plugins.map((p) => p.id);
    expect(ids.filter((id) => id === "external-access")).toHaveLength(1);
    expect(ids).toContain("clock");
    expect(ids).not.toContain("other");
    expect(plugins.find((p) => p.id === "external-access")).toMatchObject({
      name: "External Access",
      settings: { dir: "/old" },
    });
  });

  it("clears target documents whose backup document is null", async () => {
    const source = fakeWithSetup("ihome.0");
    source.states.set("ihome.0.config.functionList", { val: "", ack: true });
    const bundle = await exportBackup(source);
    expect(bundle.parts.functions.documents.functionList).toBeNull();
    const target = fakeWithSetup("ihome.1");
    target.states.set("ihome.1.config.functionList", {
      val: JSON.stringify({ version: 99, functions: [{ id: "old" }] }),
      ack: true,
    });
    const result = await applyBackup(target, bundle, ["functions"]);
    expect(result.ok).toBe(true);
    expect(target.states.get("ihome.1.config.functionList")?.val).toBe("");
  });

  it("rejects empty, unknown and duplicate selections", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    expect((await applyBackup(host, bundle, [])).ok).toBe(false);
    expect((await applyBackup(host, bundle, ["bogus"])).ok).toBe(false);
    expect((await applyBackup(host, bundle, ["ui", "ui"])).ok).toBe(false);
    expect((await applyBackup(host, {}, ["ui"])).ok).toBe(false);
  });
});

describe("backup preview and command parsing", () => {
  it("reports counts, file changes, remap samples and missing references", async () => {
    const host = fakeWithSetup("ihome.0");
    const bundle = await exportBackup(host);
    const reply = await previewBackup(host, bundle, ["ui", "states"]);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.preview.version).toBe(1);
    expect(reply.preview.sourceNamespace).toBe("ihome.0");
    expect(reply.preview.targetNamespace).toBe("ihome.0");
    expect(reply.preview.parts).toHaveLength(9);
    expect(reply.preview.parts.find((p) => p.part === "ui")?.fileChanges).toEqual({
      add: 0,
      replace: 1,
      delete: 0,
    });
    expect(reply.preview.remap.changed).toBe(false);
    const warnings = reply.preview.warnings.join("\n");
    expect(warnings).toContain("Missing adapter: zigbee.0");
    expect(warnings).toContain("Missing state: alias.0.Missing.x");
    expect(reply.preview.sensitive).toBe(true);
  });

  it("ignores IP addresses and version-like tokens in missing-reference warnings", async () => {
    const host = fakeWithSetup("ihome.0");
    const page = (await host.getState("ihome.0.config.pageList")) as { val: string };
    const doc = JSON.parse(page.val);
    doc.pages[0].tiles[0].url = "http://192.168.178.1/ihome/v0.6.28/5c.8";
    doc.pages[0].tiles[0].version = "0.6.28";
    host.states.set("ihome.0.config.pageList", {
      val: JSON.stringify(doc),
      ack: true,
    });
    const bundle = await exportBackup(host);
    const reply = await previewBackup(host, bundle, ["ui"]);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    const warnings = reply.preview.warnings.join("\n");
    expect(warnings).not.toMatch(/Missing adapter: (?:0\.0|0\.6|5c\.8|127\.0|192\.168)/);
    expect(warnings).not.toContain("Missing state: 0.6.28");
    expect(warnings).toContain("Missing adapter: zigbee.0");
    expect(warnings).toContain("Missing state: alias.0.Missing.x");
  });

  it("reports cross-namespace remap and unselected-part warnings", async () => {
    const source = fakeWithSetup("ihome.0");
    const bundle = await exportBackup(source);
    const target = fakeEmpty("ihome.1");
    const reply = await previewBackup(target, bundle, ["ui"]);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.preview.remap.changed).toBe(true);
    expect(reply.preview.remap.references).toBeGreaterThan(0);
    expect(reply.preview.remap.examples[0]).toMatchObject({
      kind: "reference",
      before: expect.stringContaining("ihome.0."),
      after: expect.stringContaining("ihome.1."),
    });
    expect(reply.preview.warnings.join("\n")).toContain(
      'part "states" is not selected',
    );
    const templates = reply.preview.parts.find((p) => p.part === "templates");
    expect(templates?.fileChanges).toEqual({ add: 1, replace: 0, delete: 0 });
  });

  it("ignores a structurally corrupt unselected part in preview and apply", async () => {
    const host = fakeWithSetup();
    const bundle = await exportBackup(host);
    const corrupt = {
      ...bundle,
      parts: {
        ...bundle.parts,
        templates: {},
        server: { native: "bad", objects: "bad" },
      },
    };
    const preview = await previewBackup(host, corrupt, ["ui"]);
    expect(preview.ok).toBe(true);
    const allPreview = await previewBackup(host, corrupt);
    expect(allPreview.ok).toBe(false);
    const result = await applyBackup(host, corrupt, ["ui"]);
    expect(result.ok).toBe(true);
  });

  it("rejects invalid preview bundles and selections", async () => {
    const host = fakeWithSetup();
    const bad = await previewBackup(host, { format: "x", version: 1 });
    expect(bad.ok).toBe(false);
    const bundle = await exportBackup(host);
    const badPart = await previewBackup(host, bundle, ["bogus" as never]);
    expect(badPart.ok).toBe(false);
    const invalidPart = await previewBackup(
      host,
      { ...bundle, parts: { ...bundle.parts, logic: { documents: { logicList: "bad" } } } },
    );
    expect(invalidPart.ok).toBe(false);
  });

  it("parses backup commands", () => {
    expect(parseBackupMessage({ action: "export" })).toEqual({
      message: { action: "export" },
    });
    expect(parseBackupMessage({ action: "preview", backup: {}, parts: ["ui"] }))
      .toEqual({ message: { action: "preview", backup: {}, parts: ["ui"] } });
    expect(
      parseBackupMessage({ action: "apply", backup: {}, parts: ["ui"] }),
    ).toEqual({ message: { action: "apply", backup: {}, parts: ["ui"] } });
    expect(
      parseBackupMessage({ action: "apply", backup: {}, parts: ["bogus"] }).problem,
    ).toMatch(/part/i);
    expect(parseBackupMessage({ action: "apply", backup: {} }).problem).toMatch(
      /parts/,
    );
    expect(parseBackupMessage({ action: "nope" }).problem).toMatch(/action/i);
    expect(parseBackupMessage(null).problem).toMatch(/command/i);
  });
});
