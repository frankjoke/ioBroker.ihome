import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = vi.hoisted(() => ({
  ioBroker: {
    connected: true,
    namespace: "ihome.0",
    sendTo: vi.fn(),
  },
}));

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: mock.ioBroker,
}));

import {
  applyBackup,
  backupFileName,
  exportBackup,
  parseBackupFile,
  previewBackup,
  restoreWithSafetyBackup,
  BACKUP_TIMEOUT_MS,
} from "./backup";

const bundle = {
  format: "ihome-backup",
  version: 1,
  createdAt: "2026-12-16T10:00:00.000Z",
  generatedBy: { adapter: "0.6.28" },
  source: { namespace: "ihome.0" },
  sensitive: true,
  parts: {},
};

beforeEach(() => {
  mock.ioBroker.connected = true;
  mock.ioBroker.namespace = "ihome.0";
  mock.ioBroker.sendTo.mockReset();
});

describe("backup filename and file parsing", () => {
  it("builds the backup filename with namespace and timestamp", () => {
    expect(
      backupFileName("ihome.0", new Date(2026, 11, 16, 9, 5, 7)),
    ).toBe("ihome-backup-ihome.0-20261216-090507.json");
  });

  it("parses files and rejects malformed, wrong format or wrong version", () => {
    expect(
      parseBackupFile('{"format":"ihome-backup","version":1}'),
    ).toEqual({
      backup: { format: "ihome-backup", version: 1 },
    });
    expect(parseBackupFile("{oops")).toMatchObject({
      error: expect.stringMatching(/JSON/i),
    });
    expect(parseBackupFile('{"format":"x","version":1}')).toMatchObject({
      error: expect.stringMatching(/format/i),
    });
    expect(
      parseBackupFile('{"format":"ihome-backup","version":2}'),
    ).toMatchObject({
      error: expect.stringContaining("Unsupported backup version: 2"),
    });
    expect(parseBackupFile("null")).toMatchObject({
      error: expect.stringMatching(/object/i),
    });
  });
});

describe("safety backup flow", () => {
  it("downloads the safety backup before applying", async () => {
    const calls: string[] = [];
    const reply = await restoreWithSafetyBackup(bundle, ["ui"], {
      export: async () => ({ backup: bundle, fileName: "safety.json" }),
      download: (name, text) =>
        calls.push(`download:${name}:${text.length > 0}`),
      apply: async (_b, parts) => {
        calls.push(`apply:${parts.join(",")}`);
        return {
          ok: true,
          applied: parts,
          warnings: [],
          restartRequired: false,
        };
      },
    });
    expect(reply.ok).toBe(true);
    expect(calls).toEqual(["download:safety.json:true", "apply:ui"]);
  });

  it("blocks apply when export or download fails", async () => {
    const apply = vi.fn(async () => ({
      ok: true as const,
      applied: [],
      warnings: [],
      restartRequired: false,
    }));
    await expect(
      restoreWithSafetyBackup(bundle, ["ui"], {
        export: async () => {
          throw new Error("export failed");
        },
        download: () => undefined,
        apply,
      }),
    ).rejects.toThrow("export failed");
    expect(apply).not.toHaveBeenCalled();

    await expect(
      restoreWithSafetyBackup(bundle, ["ui"], {
        export: async () => ({ backup: bundle, fileName: "s.json" }),
        download: () => {
          throw new Error("download blocked");
        },
        apply,
      }),
    ).rejects.toThrow("download blocked");
    expect(apply).not.toHaveBeenCalled();
  });

  it("rejects an empty selection before exporting", async () => {
    const exportBackupSpy = vi.fn(async () => ({
      backup: bundle,
      fileName: "s.json",
    }));
    await expect(
      restoreWithSafetyBackup(bundle, [], {
        export: exportBackupSpy,
        download: () => undefined,
        apply: vi.fn(),
      }),
    ).rejects.toThrow(/at least one part/i);
    expect(exportBackupSpy).not.toHaveBeenCalled();
  });
});

describe("backup transport", () => {
  it("sends export with the backup command and timeout", async () => {
    mock.ioBroker.sendTo.mockResolvedValue({
      ok: true,
      backup: bundle,
      fileName: "ihome-backup-ihome.0-x.json",
    });
    const result = await exportBackup();
    expect(result.fileName).toBe("ihome-backup-ihome.0-x.json");
    expect(mock.ioBroker.sendTo).toHaveBeenCalledWith(
      "ihome.0",
      "backup",
      { action: "export" },
      BACKUP_TIMEOUT_MS,
    );
  });

  it("unwraps preview replies and forwards the selected parts", async () => {
    const preview = { version: 1, parts: [], warnings: [] };
    mock.ioBroker.sendTo.mockResolvedValue({ ok: true, preview });
    expect(await previewBackup(bundle, ["ui"])).toBe(preview);
    expect(mock.ioBroker.sendTo).toHaveBeenCalledWith(
      "ihome.0",
      "backup",
      { action: "preview", backup: bundle, parts: ["ui"] },
      BACKUP_TIMEOUT_MS,
    );
  });

  it("returns a failed apply reply with its applied list", async () => {
    mock.ioBroker.sendTo.mockResolvedValue({
      ok: false,
      error: "states: broken",
      applied: ["logic"],
    });
    expect(await applyBackup(bundle, ["logic", "states"])).toEqual({
      ok: false,
      error: "states: broken",
      applied: ["logic"],
    });
    mock.ioBroker.sendTo.mockResolvedValue({
      ok: false,
      error: "no selection",
    });
    expect(await applyBackup(bundle, [])).toEqual({
      ok: false,
      error: "no selection",
      applied: [],
    });
  });

  it("reports adapter errors and disconnection", async () => {
    mock.ioBroker.sendTo.mockResolvedValue({ ok: false, error: "bad format" });
    await expect(previewBackup(bundle)).rejects.toThrow("bad format");
    await expect(exportBackup()).rejects.toThrow("bad format");

    mock.ioBroker.connected = false;
    await expect(exportBackup()).rejects.toThrow(/not connected/i);
  });
});
