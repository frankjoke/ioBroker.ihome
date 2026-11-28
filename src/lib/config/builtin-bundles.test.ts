import { describe, expect, it } from "vitest";
import { bundleApplyParts } from "#lib/config/template-apply.ts";
import { templateBundleProblem } from "#lib/config/template-bundles.ts";
import { BUILTIN_BUNDLES } from "./builtin-bundles";
import { evaluateBundleApi } from "./template-bundles";
import { validateDeviceTemplate } from "#logic/device-templates.ts";

describe("built-in bundles", () => {
  it("are valid and self-contained", () => {
    for (const bundle of BUILTIN_BUNDLES) {
      expect(templateBundleProblem(bundle, [], [], bundle.id)).toBeNull();
    }
  });

  it("network device maps the adapter JSON into items", () => {
    const bundle = BUILTIN_BUNDLES.find(
      (entry) => entry.id === "network-device",
    )!;
    expect(bundle).toBeDefined();
    expect(bundleApplyParts(bundle)).toEqual(["api"]);
    expect(bundle.items?.map((item) => [item.name, item.source])).toEqual([
      ["online", "online"],
      ["lastConnected", "lastConnected"],
      ["lastDisconnected", "lastDisconnected"],
      ["lastSeen", "lastSeen"],
    ]);
    expect(bundle.params?.[0]).toMatchObject({
      name: "source",
      type: "state",
    });
    expect(bundle.params?.[0]?.description?.trim()).toBeTruthy();
    const shape = evaluateBundleApi(bundle);
    expect(validateDeviceTemplate(shape).errors).toEqual([]);
  });

  it("network device + wake adds a wake button to the detail page", () => {
    const bundle = BUILTIN_BUNDLES.find(
      (entry) => entry.id === "network-device-wake",
    )!;
    expect(bundle).toBeDefined();
    expect(templateBundleProblem(bundle, [], [], bundle.id)).toBeNull();
    expect(bundle.params?.map((param) => param.name)).toEqual([
      "source",
      "wakeDevice",
    ]);
    const html = bundle.device?.slots.find((slot) => slot.kind === "html");
    expect(html?.where).toBe("modal");
    expect(String(html?.options?.html)).toContain("network.info");
    expect(String(html?.options?.html)).toContain("{{wakeDevice}}");
    const shape = evaluateBundleApi(bundle);
    expect(validateDeviceTemplate(shape).errors).toEqual([]);
  });
});
