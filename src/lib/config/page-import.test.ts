import { describe, it, expect } from "vitest";
import type { Page, PageRegistry } from "#lib/types/display.ts";
import {
  addImportedPages,
  pagesFromBackup,
  planPageImport,
} from "./page-import";

function page(
  id: string,
  title: string,
  stateId = "ihome.0.Devices.A.temp",
): Page {
  return {
    id,
    title,
    icon: "home",
    groups: [
      {
        id: `${id}-section`,
        title: "Main",
        tiles: [
          {
            id: `${id}-tile`,
            title: "Temp",
            tile: {
              slots: [
                {
                  kind: "value",
                  label: "Temp",
                  source: { kind: "state", stateId },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function backupWithPages(
  pages: Page[],
  sourceNamespace = "ihome.0",
): Record<string, unknown> {
  return {
    format: "ihome-backup",
    version: 1,
    source: { namespace: sourceNamespace },
    sensitive: true,
    parts: {
      ui: {
        documents: {
          pageList: { version: 0, updatedAt: 1, pages },
        },
        files: [],
      },
    },
  };
}

function registry(pages: Page[]): PageRegistry {
  return { version: 0, updatedAt: 10, sizeUnit: 2, pages };
}

describe("pagesFromBackup", () => {
  it("extracts pages and remaps state ids to the target namespace", () => {
    const backup = backupWithPages([page("home", "Home")], "ihome.0");
    const result = pagesFromBackup(backup, "ihome.1");
    expect("pages" in result).toBe(true);
    if (!("pages" in result)) return;
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].title).toBe("Home");
    expect(
      (result.pages[0].groups[0].tiles?.[0].tile?.slots?.[0].source as any)
        .stateId,
    ).toBe("ihome.1.Devices.A.temp");
  });

  it("leaves same-namespace refs unchanged", () => {
    const backup = backupWithPages([page("home", "Home")], "ihome.0");
    const result = pagesFromBackup(backup, "ihome.0");
    expect("pages" in result).toBe(true);
    if (!("pages" in result)) return;
    expect(
      (result.pages[0].groups[0].tiles?.[0].tile?.slots?.[0].source as any)
        .stateId,
    ).toBe("ihome.0.Devices.A.temp");
  });

  it("rejects backups without a usable page list", () => {
    const missing = backupWithPages([]);
    (missing.parts as any).ui.documents.pageList = null;
    expect(pagesFromBackup(missing, "ihome.0")).toMatchObject({
      error: expect.stringMatching(/no pages/i),
    });
    const invalid = backupWithPages([]);
    (invalid.parts as any).ui.documents.pageList = { pages: "nope" };
    expect(pagesFromBackup(invalid, "ihome.0")).toMatchObject({
      error: expect.stringMatching(/invalid/i),
    });
    expect(pagesFromBackup({ format: "x" }, "ihome.0")).toMatchObject({
      error: expect.stringMatching(/backup/i),
    });
    expect(
      pagesFromBackup(backupWithPages([page("home", "Home")], "bad"), "ihome.0"),
    ).toMatchObject({
      error: expect.stringMatching(/source/i),
    });
  });
});

describe("planPageImport", () => {
  it("adds renamed copies with fresh page, section and tile ids", () => {
    const current = registry([page("home", "Home")]);
    const incoming = [page("home", "Home")];
    const plan = planPageImport(current, incoming);
    expect(plan.added).toEqual([
      {
        sourceTitle: "Home",
        title: "Home (i1)",
        id: "home-i1",
        sections: 1,
        tiles: 1,
      },
    ]);
    const added = plan.pages[1];
    expect(added.title).toBe("Home (i1)");
    expect(added.id).toBe("home-i1");
    expect(added.groups[0].id).not.toBe(incoming[0].groups[0].id);
    expect(added.groups[0].tiles?.[0].id).not.toBe(
      incoming[0].groups[0].tiles?.[0].id,
    );
    // Existing and incoming documents are untouched.
    expect(plan.pages[0]).toBe(current.pages[0]);
    expect(incoming[0].id).toBe("home");
    expect(incoming[0].groups[0].id).toBe("home-section");
    expect(plan.pages).toHaveLength(2);
  });

  it("numbers imported pages consecutively and continues after earlier imports", () => {
    const current = registry([
      page("home", "Home"),
      page("home-i1", "Home (i1)"),
    ]);
    const plan = planPageImport(current, [
      page("home", "Home"),
      page("garden", "Garden"),
    ]);
    expect(plan.added.map((entry) => entry.title)).toEqual([
      "Home (i2)",
      "Garden (i3)",
    ]);
    expect(plan.added.map((entry) => entry.id)).toEqual([
      "home-i2",
      "garden-i3",
    ]);
  });

  it("falls back for empty titles and skips occupied ids", () => {
    const current = registry([
      page("page-i1", "Different title"),
      page("home", "Home"),
    ]);
    const plan = planPageImport(current, [
      { id: "x", title: " ", groups: [] },
      page("home", "Home"),
    ]);
    expect(plan.added[0]).toMatchObject({
      sourceTitle: "Page",
      title: "Page (i2)",
      id: "page-i2",
    });
    expect(plan.added[1].title).toBe("Home (i3)");
  });

  it("addImportedPages returns a new registry without touching existing pages", () => {
    const current = registry([page("home", "Home")]);
    const before = JSON.stringify(current);
    const result = addImportedPages(current, [page("garden", "Garden")]);
    expect(result.added).toHaveLength(1);
    expect(result.registry.updatedAt).toBeGreaterThan(current.updatedAt);
    expect(result.registry.pages).toHaveLength(2);
    expect(result.registry.pages[0]).toBe(current.pages[0]);
    expect(result.registry.pages[1].title).toBe("Garden (i1)");
    expect(JSON.stringify(current)).toBe(before);
    expect(result.registry.version).toBe(current.version);
    expect(result.registry.sizeUnit).toBe(2);
  });
});
