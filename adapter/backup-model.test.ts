import { describe, it, expect } from "vitest";
import {
  BACKUP_FORMAT,
  BACKUP_PARTS,
  BACKUP_VERSION,
  encodeBackupFile,
  decodeBackupFile,
  isOptionsScopeId,
  isPhoneScopeId,
  isPushSubscriptionId,
  isStateScopeId,
  parseBackupEnvelope,
  remapBackupPart,
  remapTemplatePath,
  templateScopeRoots,
  validateBackupPart,
  type BackupBundle,
} from "./backup-model";

function validBundle(): BackupBundle {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: "2026-12-16T10:00:00.000Z",
    generatedBy: { adapter: "0.6.28" },
    source: { namespace: "ihome.0" },
    sensitive: true,
    parts: {
      ui: {
        documents: {
          pageList: { version: 1, updatedAt: 1, pages: [] },
          overrideList: { version: 1, updatedAt: 1, overrides: [] },
          iconPool: { version: 1, updatedAt: 1, icons: [] },
          sparkList: null,
          settings: {},
          pluginPages: {},
        },
        files: [{ path: "icons/a.svg", encoding: "utf8", data: "<svg/>" }],
      },
      logic: { documents: { logicList: { version: 1, logics: [] } } },
      functions: { documents: { functionList: { version: 1, functions: [] } } },
      variables: {
        names: [
          {
            stateId: "ihome.0.Devices.A.temp",
            variableName: "Temp",
            smartName: { de: "Temperatur", smartType: "LIGHT" },
          },
        ],
      },
      options: {
        objects: [
          {
            id: "ihome.meta.Options.G.Soll",
            object: { type: "state", common: {}, native: {} },
            state: { val: 20, ack: true },
          },
        ],
      },
      states: {
        documents: { historyList: { version: 1, entries: [] } },
        objects: [
          {
            id: "ihome.0.Devices.A.temp",
            object: { type: "state", common: {}, native: {} },
            state: { val: 3.5, ack: true },
          },
        ],
      },
      templates: {
        files: [
          {
            path: "templates/device/a.json",
            encoding: "utf8",
            data: '{"format":"ihome-template"}',
          },
        ],
      },
      plugins: {
        documents: {
          pluginSettings: { version: 1, settings: {}, staged: [], removals: [] },
        },
        nativePlugins: [],
        files: [
          {
            path: "plugins/clock/plugin.json",
            encoding: "utf8",
            data: "{}",
          },
        ],
      },
      server: {
        native: { vapidPublicKey: "pub", vapidPrivateKey: "priv" },
        objects: [
          {
            id: "ihome.0.info.pushSubscriptions",
            object: { type: "state", common: {}, native: {} },
            state: { val: "[]", ack: true },
          },
        ],
      },
    },
  };
}

function outcome(result: { bundle: BackupBundle } | { problem: string }) {
  if ("problem" in result) return result;
  throw new Error("expected problem");
}

describe("backup envelope and part validation", () => {
  it("rejects wrong format, unsupported version and unknown part keys", () => {
    expect(
      outcome(
        parseBackupEnvelope({ format: "x", version: 1 } as unknown),
      ).problem,
    ).toMatch(/format/);
    expect(
      outcome(parseBackupEnvelope({ ...validBundle(), version: 2 })).problem,
    ).toContain("Unsupported backup version: 2");
    expect(
      outcome(
        parseBackupEnvelope({
          ...validBundle(),
          parts: { ...validBundle().parts, extra: {} },
        }),
      ).problem,
    ).toMatch(/unknown part/i);
    expect(
      outcome(parseBackupEnvelope({ ...validBundle(), sensitive: false }))
        .problem,
    ).toMatch(/sensitive/);
  });

  it("accepts a valid bundle with exactly the nine parts", () => {
    const parsed = parseBackupEnvelope(validBundle());
    expect("bundle" in parsed).toBe(true);
    if ("bundle" in parsed) {
      expect(Object.keys(parsed.bundle.parts)).toEqual([...BACKUP_PARTS]);
    }
  });

  it("accepts legacy variableList documents and new name entries", () => {
    const legacy = validBundle();
    (legacy.parts as any).variables = {
      documents: { variableList: { version: 1, variables: [] } },
    };
    expect(validateBackupPart(legacy, "variables")).toBeNull();
    const invalid = validBundle();
    (invalid.parts as any).variables = { names: [{ stateId: "" }] };
    expect(validateBackupPart(invalid, "variables")).toMatch(/stateId/);
  });

  it("validates selected parts and rejects unsafe paths", () => {
    const bad = validBundle();
    bad.parts.ui.files = [
      { path: "icons/../x.svg", encoding: "utf8", data: "x" },
    ];
    expect(validateBackupPart(bad, "ui")).toMatch(/path/i);
    const absolute = validBundle();
    absolute.parts.templates.files = [
      { path: "/templates/device/a.json", encoding: "utf8", data: "{}" },
    ];
    expect(validateBackupPart(absolute, "templates")).toMatch(/path/i);
    expect(validateBackupPart(validBundle(), "ui")).toBeNull();
    const wrongDoc = validBundle() as unknown as {
      parts: { logic: { documents: Record<string, unknown> } };
    };
    wrongDoc.parts.logic.documents = { pageList: {} };
    expect(validateBackupPart(wrongDoc as unknown as BackupBundle, "logic"))
      .toMatch(/document/i);
    const badBase64 = validBundle();
    badBase64.parts.ui.files = [
      { path: "icons/a.png", encoding: "base64", data: "not base64!" },
    ];
    expect(validateBackupPart(badBase64, "ui")).toMatch(/base64/i);
  });

  it("validates scoped object ids and file scopes per part", () => {
    const badState = validBundle();
    badState.parts.states.objects[0].id = "ihome.0.config.pageList";
    expect(validateBackupPart(badState, "states")).toMatch(/reserved|scope/i);
    const badOption = validBundle();
    badOption.parts.options.objects[0].id = "ihome.0.Devices.X";
    expect(validateBackupPart(badOption, "options")).toMatch(/Options/);
    const badPluginFile = validBundle();
    badPluginFile.parts.plugins.files = [
      { path: "icons/a.svg", encoding: "utf8", data: "x" },
    ];
    expect(validateBackupPart(badPluginFile, "plugins")).toMatch(/path|scope/i);
    const badDocValue = validBundle() as unknown as {
      parts: { ui: { documents: Record<string, unknown> } };
    };
    badDocValue.parts.ui.documents.pageList = "bad";
    expect(validateBackupPart(badDocValue as unknown as BackupBundle, "ui"))
      .toMatch(/document/i);
  });
});

describe("backup scopes", () => {
  it("selects owned state ids and excludes reserved roots", () => {
    expect(isStateScopeId("ihome.0.Devices.A.temp", "ihome.0")).toBe(true);
    expect(isStateScopeId("ihome.0.Variables.v", "ihome.0")).toBe(true);
    for (const root of ["config", "info", "phone", "Logic", "system"]) {
      expect(isStateScopeId(`ihome.0.${root}.x`, "ihome.0")).toBe(false);
    }
    expect(isStateScopeId("ihome.0.Devices", "ihome.0")).toBe(true);
    expect(isStateScopeId("ihome.1.Devices.A", "ihome.0")).toBe(false);
    expect(isStateScopeId("ihome.0", "ihome.0")).toBe(false);
  });

  it("recognises options, phone and push scopes", () => {
    expect(isOptionsScopeId("ihome.meta.Options")).toBe(true);
    expect(isOptionsScopeId("ihome.meta.Options.G.Soll")).toBe(true);
    expect(isOptionsScopeId("ihome.meta.Options2.X")).toBe(false);
    expect(isPhoneScopeId("ihome.0.phone", "ihome.0")).toBe(true);
    expect(isPhoneScopeId("ihome.0.phone.home", "ihome.0")).toBe(true);
    expect(isPhoneScopeId("ihome.0.phonebook", "ihome.0")).toBe(false);
    expect(isPushSubscriptionId("ihome.0.info.pushSubscriptions", "ihome.0"))
      .toBe(true);
    expect(isPushSubscriptionId("ihome.0.info.pushPublicKey", "ihome.0"))
      .toBe(false);
  });

  it("maps template scope roots by namespace", () => {
    expect(templateScopeRoots("ihome.0")).toEqual([
      "templates/formula",
      "templates/snippet",
      "templates/device",
      "templates/logic",
      "templates/api",
      "templates/bundle",
    ]);
    expect(templateScopeRoots("ihome.1")).toEqual(["templates/ihome.1"]);
  });
});

describe("namespace remapping", () => {
  it("remaps documents, object ids, common/native strings and template paths but not options", () => {
    const ui = remapBackupPart(
      "ui",
      {
        documents: { pageList: { rule: "ihome.0.Devices.A == 1" } },
        files: [{ path: "icons/a.svg", encoding: "utf8", data: "<svg/>" }],
      },
      "ihome.0",
      "ihome.1",
    );
    expect((ui.value as any).documents.pageList.rule).toBe(
      "ihome.1.Devices.A == 1",
    );
    expect(ui.remap.references).toBe(1);
    expect(ui.remap.changed).toBe(true);
    expect(ui.remap.examples[0]).toMatchObject({
      kind: "reference",
      before: "ihome.0.Devices.A == 1",
      after: "ihome.1.Devices.A == 1",
    });

    const states = remapBackupPart(
      "states",
      validBundle().parts.states,
      "ihome.0",
      "ihome.1",
    );
    expect((states.value as any).objects[0].id).toBe("ihome.1.Devices.A.temp");
    expect(states.remap.objects).toBe(1);

    const options = remapBackupPart(
      "options",
      validBundle().parts.options,
      "ihome.0",
      "ihome.1",
    );
    expect((options.value as any).objects[0].id).toBe(
      "ihome.meta.Options.G.Soll",
    );
    expect(options.remap.changed).toBe(false);

    const objectRefs = remapBackupPart(
      "server",
      {
        native: { vapidPublicKey: "k" },
        objects: [
          {
            id: "ihome.0.phone.home",
            object: {
              type: "device",
              common: { custom: { x: "ihome.0.Devices.A" } },
              native: { ref: "ihome.0.Variables.v" },
            },
          },
        ],
      },
      "ihome.0",
      "ihome.1",
    );
    const entry = (objectRefs.value as any).objects[0];
    expect(entry.id).toBe("ihome.1.phone.home");
    expect(entry.object.common.custom.x).toBe("ihome.1.Devices.A");
    expect(entry.object.native.ref).toBe("ihome.1.Variables.v");
  });

  it("handles proxied documents without structuredClone failures", () => {
    const proxied = new Proxy(validBundle().parts.ui, {});
    const result = remapBackupPart(
      "ui",
      proxied,
      "ihome.0",
      "ihome.0",
    );
    expect((result.value as any).documents.pageList.version).toBe(1);
  });

  it("remaps template file paths and JSON contents; same namespace unchanged", () => {
    expect(remapTemplatePath("templates/device/a.json", "ihome.0", "ihome.1"))
      .toBe("templates/ihome.1/device/a.json");
    expect(
      remapTemplatePath("templates/ihome.1/device/a.json", "ihome.1", "ihome.0"),
    ).toBe("templates/device/a.json");
    expect(
      remapTemplatePath("templates/ihome.1/device/a.json", "ihome.1", "ihome.2"),
    ).toBe("templates/ihome.2/device/a.json");
    expect(remapTemplatePath("templates/device/a.json", "ihome.0", "ihome.0"))
      .toBe("templates/device/a.json");

    const templates = remapBackupPart(
      "templates",
      {
        files: [
          {
            path: "templates/device/a.json",
            encoding: "utf8",
            data: '{"ref":"ihome.0.Devices.A"}',
          },
        ],
      },
      "ihome.0",
      "ihome.1",
    );
    const file = (templates.value as any).files[0];
    expect(file.path).toBe("templates/ihome.1/device/a.json");
    expect(file.data).toContain("ihome.1.Devices.A");
    expect(templates.remap.files).toBe(1);
    expect(templates.remap.references).toBe(1);

    const same = remapBackupPart(
      "ui",
      { documents: { pageList: { rule: "ihome.0.Devices.A" } }, files: [] },
      "ihome.0",
      "ihome.0",
    );
    expect(same.remap.changed).toBe(false);
    expect((same.value as any).documents.pageList.rule).toBe(
      "ihome.0.Devices.A",
    );
  });
});

describe("file encoding", () => {
  it("round-trips utf8 and base64 files", () => {
    const text = encodeBackupFile("templates/device/a.json", '{"x":1}');
    expect(text.encoding).toBe("utf8");
    expect(decodeBackupFile(text)).toBe('{"x":1}');
    expect(encodeBackupFile("icons/a.svg", "<svg/>").encoding).toBe("utf8");

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const bin = encodeBackupFile("icons/a.png", png);
    expect(bin.encoding).toBe("base64");
    expect(Array.from(decodeBackupFile(bin) as Uint8Array)).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
    expect(() => encodeBackupFile("icons/a.png", "text")).toThrow(/bytes/i);
  });
});
