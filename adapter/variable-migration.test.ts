import { describe, expect, it } from "vitest";
import {
  executeVariableMigration,
  planVariableMigration,
  rewriteLogicRefs,
  rewritePageRefs,
  type LegacyVariable,
  type VariableMigrationHost,
} from "./variable-migration";

const state = (name?: string) => ({
  type: "state",
  common: {
    name: name ?? "State",
    custom: {
      ihome: {
        version: 1,
        updatedAt: 2,
        overrides: [{ id: "o" }],
        ...(name ? { variableName: name } : {}),
      },
    },
  },
  native: {},
});

const variables: LegacyVariable[] = [
  {
    id: "v1",
    name: "Mode",
    stateId: "ihome.0.Variables.Mode",
    type: "string",
  },
  {
    id: "v2",
    name: "Lamp",
    stateId: "zigbee.0.lamp.state",
    type: "boolean",
  },
];

describe("variable ref rewriting", () => {
  it("rewrites structured logic, page, $var and code refs while keeping labels", () => {
    const doc: any = {
      version: 3,
      logics: [
        {
          id: "L",
          kind: "machine",
          inputs: {
            mode: { from: { type: "state", ref: "Mode" }, kind: "event" },
          },
          output: { scope: "state", ref: "Mode", type: "string" },
          start: "A",
          states: {
            A: {
              on: [
                {
                  on: "$var.Lamp",
                  goto: "B",
                  do: { code: 'set("Mode", true); log("Mode");' },
                },
              ],
              enter: { code: 'get("Lamp")' },
            },
            B: {},
          },
        },
      ],
    };
    const map = new Map([
      ["Mode", "ihome.0.Variables.Mode"],
      ["Lamp", "zigbee.0.lamp.state"],
    ]);
    const logic = rewriteLogicRefs(doc, map);
    expect(logic.doc.logics[0].inputs.mode.from.ref).toBe(
      "ihome.0.Variables.Mode",
    );
    expect(logic.doc.logics[0].output.ref).toBe("ihome.0.Variables.Mode");
    expect(logic.doc.logics[0].states.A.on[0].on).toBe("$var.zigbee.0.lamp.state");
    expect(logic.doc.logics[0].states.A.on[0].do.code).toContain(
      'set("ihome.0.Variables.Mode", true)',
    );
    expect(logic.doc.logics[0].states.A.on[0].do.code).toContain('log("Mode")');
    expect(logic.doc.logics[0].states.A.enter.code).toContain(
      'get("zigbee.0.lamp.state")',
    );
    expect(logic.rewritten.length).toBeGreaterThan(0);

    const pages: any = {
      pages: [
        {
          id: "p",
          groups: [
            {
              id: "g",
              tiles: [
                {
                  id: "t",
                  title: "Mode",
                  tile: {
                    active: { source: { kind: "state", stateId: "Mode" }, op: "truthy" },
                    slots: [
                      {
                        label: "Mode",
                        source: { kind: "state", stateId: "Mode" },
                        rules: [{ when: 'get("Mode") === "x"' }],
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const page = rewritePageRefs(pages, map);
    const tile = (page.doc as any).pages[0].groups[0].tiles[0];
    expect(tile.title).toBe("Mode");
    expect(tile.tile.active.source.stateId).toBe("ihome.0.Variables.Mode");
    expect(tile.tile.slots[0].label).toBe("Mode");
    expect(tile.tile.slots[0].source.stateId).toBe("ihome.0.Variables.Mode");
    expect(tile.tile.slots[0].rules[0].when).toContain(
      'get("ihome.0.Variables.Mode")',
    );
  });
});

describe("planVariableMigration", () => {
  const documents = () => ({
    logicList: {
      version: 3,
      logics: [
        {
          id: "L",
          kind: "function",
          inputs: {
            mode: { from: { type: "state", ref: "Mode" }, kind: "event" },
          },
          output: { scope: "memory" },
          expr: { code: 'get("Mode")' },
        },
      ],
    },
    pageList: {
      pages: [
        {
          id: "p",
          groups: [
            {
              id: "g",
              tiles: [
                {
                  id: "t",
                  tile: {
                    slots: [
                      {
                        label: "Mode",
                        source: { kind: "state", stateId: "Mode" },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  });
  const objects = () => ({
    "ihome.0.Variables.Mode": state(),
    "zigbee.0.lamp.state": state(),
  });

  it("plans object writes and rewritten docs without touching labels", () => {
    const plan = planVariableMigration({
      variables,
      objects: objects(),
      documents: documents(),
      all: true,
    });
    expect(plan.report.entries.map((entry) => entry.status)).toEqual([
      "planned",
      "planned",
    ]);
    expect(plan.objectNames).toEqual([
      { stateId: "ihome.0.Variables.Mode", variableName: "Mode" },
      { stateId: "zigbee.0.lamp.state", variableName: "Lamp" },
    ]);
    expect(plan.report.documentsChanged.sort()).toEqual([
      "logicList",
      "pageList",
    ]);
    expect(plan.documents.logicList).not.toBe(documents().logicList);
    const page = (plan.documents.pageList as any).pages[0].groups[0].tiles[0];
    expect(page.tile.slots[0].label).toBe("Mode");
    expect(page.tile.slots[0].source.stateId).toBe("ihome.0.Variables.Mode");
  });

  it("aborts an entry with a conflict or missing target and reports it", () => {
    const plan = planVariableMigration({
      variables: [
        ...variables,
        { id: "v3", name: "Gone", stateId: "missing.0.state" },
      ],
      objects: {
        "ihome.0.Variables.Mode": state("Other"),
        "zigbee.0.lamp.state": state(),
        "missing.0.state": undefined as any,
      },
      documents: documents(),
      all: true,
    });
    expect(plan.report.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Mode", status: "conflict" }),
        expect.objectContaining({ name: "Gone", status: "missing" }),
        expect.objectContaining({ name: "Lamp", status: "planned" }),
      ]),
    );
    expect(plan.objectNames).toEqual([
      { stateId: "zigbee.0.lamp.state", variableName: "Lamp" },
    ]);
    expect(plan.report.entries.find((entry) => entry.name === "Mode")?.rewritten).toEqual([]);
  });

  it("aborts when a document contains dynamic or unresolved bare refs", () => {
    const docs: any = documents();
    docs.logicList.logics[0].expr.code = "get(refName)";
    const plan = planVariableMigration({
      variables,
      objects: objects(),
      documents: docs,
      all: true,
    });
    expect(plan.report.entries.every((entry) => entry.status === "conflict")).toBe(
      true,
    );
    expect(plan.report.entries[0].reason).toMatch(/unsupported/i);
    expect(plan.objectNames).toEqual([]);
    expect(plan.report.documentsChanged).toEqual([]);
    expect((plan.documents.logicList as any).logics[0].expr.code).toBe(
      "get(refName)",
    );

    const unresolvedDocs: any = documents();
    unresolvedDocs.logicList.logics[0].inputs.mode.from.ref = "NotAVariable";
    const unresolved = planVariableMigration({
      variables,
      objects: objects(),
      documents: unresolvedDocs,
      all: true,
    });
    expect(unresolved.report.entries.every((entry) => entry.status === "conflict")).toBe(
      true,
    );
    expect(unresolved.objectNames).toEqual([]);
    expect(unresolved.report.documentsChanged).toEqual([]);
  });

  it("treats an explicit empty names selection as no entries", () => {
    const plan = planVariableMigration({
      variables,
      objects: objects(),
      documents: documents(),
      names: [],
    });
    expect(plan.report.entries).toEqual([]);
    expect(plan.objectNames).toEqual([]);
    expect(plan.report.documentsChanged).toEqual([]);
  });

  it("migrates only selected names and leaves other legacy entries untouched", () => {
    const plan = planVariableMigration({
      variables,
      objects: objects(),
      documents: documents(),
      names: ["Mode"],
    });
    expect(plan.objectNames).toEqual([
      { stateId: "ihome.0.Variables.Mode", variableName: "Mode" },
    ]);
    expect(plan.report.entries).toHaveLength(1);
    const logic = (plan.documents.logicList as any).logics[0];
    expect(logic.inputs.mode.from.ref).toBe("ihome.0.Variables.Mode");
    expect(logic.expr.code).toContain('get("ihome.0.Variables.Mode")');
  });
});

describe("executeVariableMigration", () => {
  it("preview is read-only and apply merges custom metadata then writes docs", async () => {
    const objects: Record<string, any> = {
      "ihome.0.Variables.Mode": state(),
      "zigbee.0.lamp.state": state(),
    };
    const docs: Record<string, any> = {
      variableList: { version: 1, variables },
      logicList: {
        version: 3,
        logics: [
          {
            id: "L",
            kind: "function",
            inputs: {
              mode: { from: { type: "state", ref: "Mode" }, kind: "event" },
            },
            output: { scope: "memory" },
            expr: { code: 'get("Mode")' },
          },
        ],
      },
      pageList: { pages: [] },
    };
    const writes: string[] = [];
    const snapshots: string[] = [];
    const host: VariableMigrationHost = {
      listObjects: async () => structuredClone(objects),
      readDocument: async (id) => structuredClone(docs[id]),
      writeDocument: async (id, doc) => {
        writes.push(id);
        docs[id] = structuredClone(doc);
      },
      snapshot: async (id, text) => {
        snapshots.push(`${id}:${text.length > 0}`);
        return `/tmp/${id}.json`;
      },
      getObject: async (id) => structuredClone(objects[id]) ?? null,
      setObject: async (id, object) => {
        objects[id] = structuredClone(object);
      },
    };
    const none = await executeVariableMigration(host, {});
    expect(none.ok).toBe(false);
    expect(writes).toEqual([]);

    const preview = await executeVariableMigration(host, {
      all: true,
      dryRun: true,
    });
    expect(preview.ok).toBe(true);
    expect(writes).toEqual([]);
    expect(
      objects["ihome.0.Variables.Mode"].common.custom.ihome.variableName,
    ).toBeUndefined();

    const applied = await executeVariableMigration(host, { all: true });
    expect(applied.ok).toBe(true);
    expect(applied.report?.entries.every((entry) => entry.status === "applied")).toBe(true);
    expect(snapshots.some((entry) => entry.startsWith("logicList:"))).toBe(true);
    expect(writes).toEqual(["logicList"]);
    expect(objects["ihome.0.Variables.Mode"].common.custom.ihome).toMatchObject({
      variableName: "Mode",
      overrides: [{ id: "o" }],
    });
    expect(objects["zigbee.0.lamp.state"].common.custom.ihome).toMatchObject({
      variableName: "Lamp",
      overrides: [{ id: "o" }],
    });
    expect((docs.logicList.logics[0].inputs.mode.from.ref)).toBe(
      "ihome.0.Variables.Mode",
    );
  });
});
