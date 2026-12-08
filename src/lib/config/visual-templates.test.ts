import { describe, expect, it } from "vitest";
import { visualTemplateProblem } from "./visual-templates";
import { PRESETS } from "./template-ops";
import type { FeatureDef } from "./features";

const valid = {
  id: "custom-light",
  name: "Custom light",
  type: "Light",
  features: [],
  slots: [{ kind: "value", source: "power" }],
  size: { w: 1, h: 1 },
};

describe("visualTemplateProblem", () => {
  it("accepts a minimal valid template", () => {
    expect(visualTemplateProblem(valid, [])).toBeNull();
  });

  it("accepts a state hint and rejects an overlong one", () => {
    expect(
      visualTemplateProblem(
        { ...valid, stateHint: "Pick the on/off state." },
        [],
      ),
    ).toBeNull();
    expect(visualTemplateProblem({ ...valid, stateHint: 3 }, [])).toMatch(
      /stateHint/i,
    );
    expect(
      visualTemplateProblem({ ...valid, stateHint: "x".repeat(301) }, []),
    ).toMatch(/stateHint/i);
  });

  it("requires an id, name, type and known type", () => {
    expect(visualTemplateProblem({ ...valid, id: "" }, [])).toMatch(/id/i);
    expect(visualTemplateProblem({ ...valid, name: " " }, [])).toMatch(/name/i);
    expect(visualTemplateProblem({ ...valid, type: "" }, [])).toMatch(/type/i);
    expect(visualTemplateProblem({ ...valid, type: "Nope" }, [])).toMatch(
      /unknown/i,
    );
  });

  it("accepts an anchorless HTML template", () => {
    expect(
      visualTemplateProblem(
        {
          ...valid,
          bindings: "none",
          slots: [{ kind: "html", options: { html: "<p>x</p>" } }],
        },
        [],
      ),
    ).toBeNull();
    expect(visualTemplateProblem({ ...valid, bindings: "other" }, [])).toMatch(
      /bindings/,
    );
  });

  it("rejects duplicate ids unless it is the current template", () => {
    expect(visualTemplateProblem(valid, ["custom-light"])).toMatch(/already/);
    expect(
      visualTemplateProblem(valid, ["custom-light"], "custom-light"),
    ).toBeNull();
  });

  it("rejects non-array slots/features and malformed slots", () => {
    expect(visualTemplateProblem({ ...valid, slots: 5 }, [])).toMatch(/slots/i);
    expect(visualTemplateProblem({ ...valid, features: 5 }, [])).toMatch(
      /features/i,
    );
    expect(
      visualTemplateProblem({ ...valid, slots: [{ source: "x" }] }, []),
    ).toMatch(/kind/i);
    expect(
      visualTemplateProblem(
        { ...valid, slots: [{ kind: "value", rules: 5 }] },
        [],
      ),
    ).toMatch(/rules/i);
  });

  it("rejects malformed roles but accepts role templates", () => {
    expect(
      visualTemplateProblem({ ...valid, roles: ["switch", 5] }, []),
    ).toMatch(/roles/i);
    expect(
      visualTemplateProblem(
        {
          ...valid,
          features: [],
          roles: ["temperature", "humidity", "switch"],
          slots: [{ kind: "value", source: "temperature" }],
        },
        [],
      ),
    ).toBeNull();
  });

  it("rejects a malformed size", () => {
    expect(
      visualTemplateProblem({ ...valid, size: { w: 0, h: 1 } }, []),
    ).toMatch(/size/i);
  });

  it("accepts the doubled size limits", () => {
    expect(
      visualTemplateProblem({ ...valid, size: { w: 40, h: 20 } }, []),
    ).toBeNull();
    expect(
      visualTemplateProblem({ ...valid, size: { w: 41, h: 21 } }, []),
    ).toMatch(/size/i);
  });
});

function feature(overrides: Partial<FeatureDef> = {}): FeatureDef {
  return {
    feature: "power",
    label: "Power",
    widget: "switch",
    roleHints: [],
    ...overrides,
  };
}

describe("template controls", () => {
  it("rejects duplicate feature keys", () => {
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          features: [feature(), feature({ label: "Power 2" })],
        },
        [],
      ),
    ).toContain("Duplicate");
  });

  it("rejects more than one primary", () => {
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          features: [
            feature({ feature: "a", label: "A", primary: true }),
            feature({ feature: "b", label: "B", primary: true }),
          ],
        },
        [],
      ),
    ).toContain("primary");
  });

  it("accepts active and look", () => {
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          active: { source: "power", op: "truthy" },
          look: { inactive: { glyph: "x" } },
        },
        [],
      ),
    ).toBeNull();
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          active: { source: "power", op: "falsy" },
        },
        [],
      ),
    ).toBeNull();
  });

  it("rejects malformed features and active conditions", () => {
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          features: [{ feature: "", label: "", roleHints: [] }],
        },
        [],
      ),
    ).not.toBeNull();
    expect(
      visualTemplateProblem(
        {
          ...PRESETS.Light,
          active: { source: "power", op: "nope" as never },
        },
        [],
      ),
    ).not.toBeNull();
  });
});
