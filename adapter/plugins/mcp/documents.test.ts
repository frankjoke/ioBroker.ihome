import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  commitJsonDocument,
  readJsonDocument,
  snapshotDocument,
  validateFunctionDocument,
  validateLogicDocumentInput,
  validatePageDocument,
  validateVariableDocument,
  type McpDocumentDeps,
  type ValidationResult,
} from "./documents";

function fixture(initial: Record<string, unknown> = {}) {
  const states = new Map<string, unknown>(
    Object.entries(initial).map(([key, value]) => [
      `ihome.0.config.${key}`,
      typeof value === "string" ? value : JSON.stringify(value),
    ]),
  );
  const writes: Array<{ id: string; value: string }> = [];
  let clock = 1_700_000_000_000;
  const deps: McpDocumentDeps = {
    namespace: "ihome.0",
    backupDir: "",
    readState: async (id) => states.get(id),
    writeState: async (id, value) => {
      writes.push({ id, value });
      states.set(id, value);
    },
    now: () => (clock += 1000),
  };
  return { deps, states, writes };
}

const temps: string[] = [];
afterEach(async () => {
  while (temps.length) await rm(temps.pop()!, { recursive: true, force: true });
});
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ihome-mcp-"));
  temps.push(dir);
  return dir;
}

const objectValidator = (value: unknown): ValidationResult<Record<string, unknown>> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? { ok: true, value: value as Record<string, unknown> }
    : { ok: false, error: "not an object" };

describe("readJsonDocument", () => {
  it("reads a JSON document", async () => {
    const { deps } = fixture({ pageList: { version: 2, updatedAt: 1, pages: [] } });
    const doc = await readJsonDocument(deps, "pageList", objectValidator);
    expect(doc.value.pages).toEqual([]);
  });

  it("refuses missing, invalid JSON and invalid shape", async () => {
    const { deps } = fixture({ broken: "{nope", shape: { x: 1 } });
    await expect(readJsonDocument(deps, "missing", objectValidator)).rejects.toThrow(
      /missing/i,
    );
    await expect(readJsonDocument(deps, "broken", objectValidator)).rejects.toThrow(
      /valid JSON/i,
    );
    await expect(
      readJsonDocument(deps, "shape", () => ({ ok: false, error: "bad shape" })),
    ).rejects.toThrow(/invalid.*bad shape/i);
  });
});

describe("commitJsonDocument", () => {
  it("validates, snapshots then writes", async () => {
    const dir = await tempDir();
    const { deps, writes } = fixture({ testDoc: { version: 1, updatedAt: 1, items: [] } });
    deps.backupDir = dir;
    const { backup, value } = await commitJsonDocument(deps, {
      name: "testDoc",
      validate: objectValidator,
      mutate: (current) => ({ ...current, items: ["a"] }),
    });
    expect(backup).toBeTruthy();
    expect(value.items).toEqual(["a"]);
    expect(writes).toHaveLength(1);
    const files = await readdir(deps.backupDir);
    expect(files).toHaveLength(1);
    expect(JSON.parse(writes[0].value)).toMatchObject({ items: ["a"] });
  });

  it("refuses invalid candidates without snapshot or write", async () => {
    const dir = await tempDir();
    const { deps, writes } = fixture({ testDoc: { version: 1, updatedAt: 1, items: [] } });
    deps.backupDir = dir;
    await expect(
      commitJsonDocument(deps, {
        name: "testDoc",
        validate: () => ({ ok: false, error: "nope" }),
        mutate: (current) => current,
      }),
    ).rejects.toThrow(/invalid.*nope/i);
    expect(writes).toHaveLength(0);
    expect(await readdir(dir)).toHaveLength(0);
  });

  it("blocks the write when snapshotting fails", async () => {
    const dir = await tempDir();
    const blocker = join(dir, "not-a-folder");
    await writeFile(blocker, "x");
    const { deps, writes } = fixture({ testDoc: { version: 1, updatedAt: 1 } });
    deps.backupDir = blocker;
    await expect(
      commitJsonDocument(deps, {
        name: "testDoc",
        validate: objectValidator,
        mutate: (current) => ({ ...current, changed: true }),
      }),
    ).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });

  it("keeps the newest 20 snapshots per document", async () => {
    const dir = await tempDir();
    const { deps } = fixture();
    deps.backupDir = dir;
    for (let index = 0; index < 21; index++) {
      await snapshotDocument(deps, "logicList", `{"n":${index}}`);
    }
    await snapshotDocument(deps, "pageList", `{"other":true}`);
    const files = await readdir(dir);
    const logicFiles = files.filter((file) => file.startsWith("logicList-"));
    expect(logicFiles).toHaveLength(20);
    expect(files.some((file) => file.startsWith("pageList-"))).toBe(true);
    expect(logicFiles.some((file) => file.includes("-001.json") && file.includes("2023-11-14-22-13-20"))).toBe(false);
  });
});

describe("document validators", () => {
  it("validates logic documents with the adapter validator", () => {
    const valid = {
      version: 3,
      logics: [
        {
          id: "Test",
          kind: "function",
          inputs: { a: { from: { type: "timer", every: "1m" }, kind: "event" } },
          expr: { code: "1 + 1" },
        },
      ],
    };
    expect(validateLogicDocumentInput(valid).ok).toBe(true);
    expect(validateLogicDocumentInput({ version: 3, logics: [{ id: "bad id", kind: "function", expr: { code: "1" } }] }).ok).toBe(false);
    expect(validateLogicDocumentInput("nope").ok).toBe(false);
  });

  it("validates variable documents", () => {
    expect(
      validateVariableDocument({
        version: 1,
        updatedAt: 1,
        variables: [
          { id: "v1", name: "Temp", type: "number", stateId: "0_userdata.0.Temp" },
        ],
      }).ok,
    ).toBe(true);
    expect(
      validateVariableDocument({
        variables: [{ id: "v1", name: "Temp", type: "number", stateId: "short" }],
      }).ok,
    ).toBe(false);
    expect(
      validateVariableDocument({
        variables: [
          { id: "v1", name: "Temp", type: "number", stateId: "0_userdata.0.Temp" },
          { id: "v2", name: "temp", type: "number", stateId: "0_userdata.0.Temp2" },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validateVariableDocument({
        variables: [{ id: "v1", name: "bad name", type: "number", stateId: "0_userdata.0.Temp" }],
      }).ok,
    ).toBe(false);
  });

  it("validates function documents and code syntax", () => {
    expect(
      validateFunctionDocument({
        functions: [
          { id: "f1", name: "F", mode: "expression", code: "1 + 1", callable: true, params: ["a"], optional: ["a"], defaults: { a: "1" } },
        ],
      }).ok,
    ).toBe(true);
    expect(
      validateFunctionDocument({
        functions: [{ id: "f1", name: "F", mode: "expression", code: "1 +" }],
      }).ok,
    ).toBe(false);
    expect(
      validateFunctionDocument({
        functions: [
          { id: "f1", name: "F", mode: "statements", code: "return 1;" },
          { id: "f1", name: "G", mode: "statements", code: "return 2;" },
        ],
      }).ok,
    ).toBe(false);
  });

  it("validates page documents", () => {
    const page = {
      version: 2,
      updatedAt: 1,
      pages: [
        {
          id: "home",
          title: "Home",
          groups: [
            {
              id: "main",
              title: "Main",
              tiles: [{ id: "t1", tile: { slots: [{ kind: "value" }] } }],
            },
          ],
        },
      ],
    };
    expect(validatePageDocument(page).ok).toBe(true);
    expect(
      validatePageDocument({
        pages: [
          {
            id: "home",
            groups: [
              {
                id: "main",
                tiles: [
                  { id: "t1", tile: { slots: [{ kind: "value" }] } },
                  { id: "t1", tile: { slots: [{ kind: "value" }] } },
                ],
              },
            ],
          },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validatePageDocument({
        pages: [{ id: "home", groups: [{ id: "main", tiles: [{ id: "t1" }] }] }],
      }).ok,
    ).toBe(false);
  });
});
