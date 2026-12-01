import { expect, it } from "vitest";
import {
  legacyToolTarget,
  toolHostPath,
  toolAppBase,
  toolQuery,
  toolStandaloneUrl,
  toolStartQuery,
} from "./tool-links";

it("forwards only tool query keys", () => {
  expect(toolQuery("?tab=code&embedded=1&plugin=p1&empty=")).toEqual({
    tab: "code",
    plugin: "p1",
  });
  expect(toolQuery("tab=security&theme=dark")).toEqual({ tab: "security" });
});

it("builds the host and standalone URLs", () => {
  expect(toolHostPath("settings", { tab: "code" })).toBe(
    "/tool/settings?tab=code",
  );
  expect(
    toolStandaloneUrl(
      "https://h/ihome/",
      { id: "settings", title: "Settings" },
      42,
      { tab: "code" },
    ),
  ).toBe("https://h/ihome/iplugins/settings.html?v=42&tab=code");
});

it("derives the app base from the served page, not a relative BASE_URL", () => {
  expect(toolAppBase("http://h:18084/ihome/#/tool/settings?tab=security")).toBe(
    "http://h:18084/ihome/",
  );
  expect(toolAppBase("http://h:18084/ihome/index.html")).toBe(
    "http://h:18084/ihome/",
  );
});

it("remembers the tool tab when the URL has none", () => {
  expect(toolStartQuery({}, "security")).toEqual({ tab: "security" });
  expect(toolStartQuery({ tab: "code" }, "security")).toEqual({ tab: "code" });
  expect(toolStartQuery({}, undefined)).toEqual({});
});

it("maps legacy config routes into the tool", () => {
  expect(legacyToolTarget("#/setup?tab=connection")).toBe(
    "/tool/settings?tab=connection",
  );
  expect(legacyToolTarget("#/plugins")).toBe("/tool/settings?tab=plugins");
  expect(legacyToolTarget("#/templates?plugin=p1")).toBe(
    "/tool/settings?tab=templates&plugin=p1",
  );
  expect(legacyToolTarget("#/templates")).toBe("/tool/settings?tab=templates");
  expect(legacyToolTarget("#/formulas")).toBe(
    "/tool/settings?tab=code&kind=formula",
  );
  expect(legacyToolTarget("#/server")).toBe("/tool/settings?tab=connection");
  expect(legacyToolTarget("#/ui")).toBe("/tool/settings?tab=interface");
  expect(legacyToolTarget("#/states")).toBe("/tool/workbench?tab=states");
  expect(legacyToolTarget("#/states?tab=variables")).toBe(
    "/tool/workbench?tab=variables",
  );
  expect(legacyToolTarget("#/states?state=a.b")).toBe(
    "/tool/workbench?tab=states&state=a.b",
  );
  expect(legacyToolTarget("#/variables")).toBe(
    "/tool/workbench?tab=variables",
  );
  expect(legacyToolTarget("#/logic")).toBe("/tool/workbench?tab=logic");
  expect(legacyToolTarget("#/logic?kind=actions")).toBe(
    "/tool/workbench?tab=actions",
  );
  expect(legacyToolTarget("#/logic?id=L1")).toBe(
    "/tool/workbench?tab=logic&logic=L1",
  );
});
