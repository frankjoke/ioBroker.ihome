import { describe, expect, it } from "vitest";
import { optionsRootId } from "./options";
import {
  buildOptionRenamePlan,
  deleteOptionSubtree,
  executeOptionRename,
} from "./option-rename";
import { optionSubtree } from "./options";

const ROOT = "ihome.meta.Options";

function fixture() {
  const objects = new Map<string, any>([
    ["ihome.meta", { type: "device", common: { name: "meta" } }],
    [
      ROOT,
      {
        _id: ROOT,
        type: "device",
        common: { name: "iHome.Options" },
        native: { ihomeOptions: true },
      },
    ],
    [
      `${ROOT}.Heizung`,
      {
        _id: `${ROOT}.Heizung`,
        type: "channel",
        common: { name: "Heizung" },
        native: {},
      },
    ],
    [
      `${ROOT}.Heizung.Nacht`,
      {
        _id: `${ROOT}.Heizung.Nacht`,
        type: "state",
        common: { name: "Nacht", type: "boolean" },
        native: {},
      },
    ],
    [
      `${ROOT}.Heizung.Soll`,
      {
        _id: `${ROOT}.Heizung.Soll`,
        type: "state",
        common: { name: "Soll", type: "number" },
        native: {},
      },
    ],
  ]);
  const states = new Map<string, any>([
    [
      `${ROOT}.Heizung.Nacht`,
      { val: false, ack: true, ts: 11, from: "test" },
    ],
    [`${ROOT}.Heizung.Soll`, { val: 21, ack: true, ts: 12, from: "test" }],
  ]);
  const events: string[] = [];
  const io: any = {
    objects,
    states,
    events,
    failSetState: "",
    async getObject(id: string) {
      events.push(`getObject:${id}`);
      return objects.get(id) ?? null;
    },
    async setObject(id: string, object: any) {
      events.push(`setObject:${id}`);
      objects.set(id, object);
    },
    async getState(id: string) {
      events.push(`getState:${id}`);
      return states.get(id) ?? null;
    },
    async setState(id: string, state: any) {
      events.push(`setState:${id}`);
      if (id === io.failSetState) throw new Error("write failed");
      states.set(id, state);
    },
    async delObject(id: string) {
      events.push(`delObject:${id}`);
      objects.delete(id);
    },
    async delState(id: string) {
      events.push(`delState:${id}`);
      states.delete(id);
    },
  };
  return io;
}

function mustPlan(
  result: ReturnType<typeof buildOptionRenamePlan>,
) {
  if (!("plan" in result)) throw new Error(result.error);
  return result.plan;
}

const groupPlan = (objects: Map<string, any>) =>
  mustPlan(
    buildOptionRenamePlan(
      objects,
      { kind: "group", id: `${ROOT}.Heizung` },
      "Klima",
    ),
  );

describe("buildOptionRenamePlan", () => {
  it("moves a group and every option id", () => {
    const io = fixture();
    const result = groupPlan(io.objects);
    expect(result).toMatchObject({
      newRootId: ROOT,
      entries: [
        { oldId: `${ROOT}.Heizung`, newId: `${ROOT}.Klima` },
        { oldId: `${ROOT}.Heizung.Nacht`, newId: `${ROOT}.Klima.Nacht` },
        { oldId: `${ROOT}.Heizung.Soll`, newId: `${ROOT}.Klima.Soll` },
      ],
    });
  });

  it("moves a single option", () => {
    const io = fixture();
    const result = buildOptionRenamePlan(
      io.objects,
      { kind: "option", id: `${ROOT}.Heizung.Soll` },
      "Sollwert",
    );
    expect(result).toMatchObject({
      plan: {
        newRootId: ROOT,
        entries: [
          {
            oldId: `${ROOT}.Heizung.Soll`,
            newId: `${ROOT}.Heizung.Sollwert`,
          },
        ],
      },
    });
  });

  it("moves the root and keeps its marker", () => {
    const io = fixture();
    const result = mustPlan(
      buildOptionRenamePlan(
        io.objects,
        { kind: "root", id: ROOT },
        "ihome.meta.Shared",
      ),
    );
    expect(result.entries[0]).toMatchObject({
      newId: "ihome.meta.Shared",
      object: { type: "device", native: { ihomeOptions: true } },
    });
    expect(result.newRootId).toBe("ihome.meta.Shared");
  });

  it("rejects an occupied destination", () => {
    const io = fixture();
    io.objects.set(`${ROOT}.Klima`, { type: "channel" });
    expect(
      buildOptionRenamePlan(
        io.objects,
        { kind: "group", id: `${ROOT}.Heizung` },
        "Klima",
      ),
    ).toEqual({
      error: expect.stringContaining("already exists"),
    });
  });

  it("rejects a root rename whose parent is missing", () => {
    const io = fixture();
    expect(
      buildOptionRenamePlan(
        io.objects,
        { kind: "root", id: ROOT },
        "ihome.meta.Missing.Shared",
      ),
    ).toEqual({ error: expect.stringContaining("parent") });
  });

  it("does not move the root into itself", () => {
    const io = fixture();
    expect(
      buildOptionRenamePlan(
        io.objects,
        { kind: "root", id: ROOT },
        `${ROOT}.Sub`,
      ),
    ).toEqual({ error: expect.stringContaining("inside the current tree") });
  });
});

describe("executeOptionRename", () => {
  it("copies objects and values, then deletes the old tree bottom-up", async () => {
    const io = fixture();
    const result = await executeOptionRename(groupPlan(io.objects), io);
    expect(result).toEqual({ ok: true });
    expect(io.events).toEqual([
      `getObject:${ROOT}.Heizung`,
      `getObject:${ROOT}.Heizung.Nacht`,
      `getObject:${ROOT}.Heizung.Soll`,
      `getObject:${ROOT}.Klima`,
      `getObject:${ROOT}.Klima.Nacht`,
      `getObject:${ROOT}.Klima.Soll`,
      `setObject:${ROOT}.Klima`,
      `setObject:${ROOT}.Klima.Nacht`,
      `setObject:${ROOT}.Klima.Soll`,
      `getState:${ROOT}.Heizung.Nacht`,
      `getState:${ROOT}.Heizung.Soll`,
      `setState:${ROOT}.Klima.Nacht`,
      `setState:${ROOT}.Klima.Soll`,
      `getObject:${ROOT}.Klima`,
      `getObject:${ROOT}.Klima.Nacht`,
      `getObject:${ROOT}.Klima.Soll`,
      `delObject:${ROOT}.Heizung.Soll`,
      `delState:${ROOT}.Heizung.Soll`,
      `delObject:${ROOT}.Heizung.Nacht`,
      `delState:${ROOT}.Heizung.Nacht`,
      `delObject:${ROOT}.Heizung`,
    ]);
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(false);
    expect(io.states.get(`${ROOT}.Klima.Soll`)).toEqual({
      val: 21,
      ack: true,
      ts: 12,
      from: "test",
    });
  });

  it("aborts without writes when a destination appeared after the preview", async () => {
    const io = fixture();
    const plan = groupPlan(io.objects);
    io.objects.set(`${ROOT}.Klima`, { type: "channel" });
    const result = await executeOptionRename(plan, io);
    expect(result).toMatchObject({ ok: false });
    expect(io.events.filter((e: string) => e.startsWith("set"))).toEqual([]);
    expect(io.events.filter((e: string) => e.startsWith("del"))).toEqual([]);
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(true);
  });

  it("fails and keeps the old tree when a value read throws", async () => {
    const io = fixture();
    io.getState = async () => {
      throw new Error("socket lost");
    };
    const result = await executeOptionRename(groupPlan(io.objects), io);
    expect(result).toMatchObject({ ok: false });
    if ("error" in result) expect(result.error).toContain("socket lost");
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(true);
    expect(io.objects.has(`${ROOT}.Heizung.Soll`)).toBe(true);
    expect(io.objects.has(`${ROOT}.Klima`)).toBe(false);
  });

  it("fails before writing when a destination check throws", async () => {
    const io = fixture();
    const original = io.getObject;
    io.getObject = async (id: string) => {
      if (id === `${ROOT}.Klima`) throw new Error("socket lost");
      return original(id);
    };
    const result = await executeOptionRename(groupPlan(io.objects), io);
    expect(result).toMatchObject({ ok: false });
    expect(io.events.filter((e: string) => e.startsWith("set"))).toEqual([]);
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(true);
    expect(io.objects.has(`${ROOT}.Klima`)).toBe(false);
  });

  it("rolls back new copies when a value copy fails", async () => {
    const io = fixture();
    io.failSetState = `${ROOT}.Klima.Soll`;
    const result = await executeOptionRename(groupPlan(io.objects), io);
    expect(result).toMatchObject({ ok: false });
    expect(
      io.events.filter((e: string) => e.startsWith("delObject")),
    ).toContain(`delObject:${ROOT}.Klima`);
    expect(
      io.events.filter((e: string) => e.startsWith("delObject")),
    ).toContain(`delObject:${ROOT}.Klima.Soll`);
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(true);
    expect(io.objects.has(`${ROOT}.Heizung.Soll`)).toBe(true);
    expect(io.objects.has(`${ROOT}.Klima`)).toBe(false);
  });

  it("finds the renamed root by its copied marker", async () => {
    const io = fixture();
    const plan = mustPlan(
      buildOptionRenamePlan(
        io.objects,
        { kind: "root", id: ROOT },
        "ihome.meta.Shared",
      ),
    );
    expect(await executeOptionRename(plan, io)).toEqual({ ok: true });
    expect(optionsRootId(io.objects)).toBe("ihome.meta.Shared");
  });
});

describe("deleteOptionSubtree", () => {
  it("deletes child states before their group", async () => {
    const io = fixture();
    const entries = optionSubtree(io.objects, `${ROOT}.Heizung`);
    expect(await deleteOptionSubtree(entries, io)).toEqual({ ok: true });
    expect(io.events).toEqual([
      `delObject:${ROOT}.Heizung.Soll`,
      `delState:${ROOT}.Heizung.Soll`,
      `delObject:${ROOT}.Heizung.Nacht`,
      `delState:${ROOT}.Heizung.Nacht`,
      `delObject:${ROOT}.Heizung`,
    ]);
    expect(io.objects.has(`${ROOT}.Heizung`)).toBe(false);
  });
});
