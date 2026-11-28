import { expect, it } from "vitest";
import { iconLibraryUrl, parseIPluginQuery, resolveAppBase } from "./boot";

it("resolves the app base from the folder convention", () => {
  expect(resolveAppBase("https://h/ihome/iplugins/diagnostics.html?x=1")).toBe(
    "https://h/ihome/",
  );
  expect(
    resolveAppBase("https://h/ihome/iplugins/diagnostics.html", "/app/"),
  ).toBe("https://h/app/");
});

it("resolves the icon library through the app base", () => {
  expect(iconLibraryUrl("https://h/ihome/")).toBe(
    "https://h/ihome/icon-library.js",
  );
  expect(iconLibraryUrl("https://h/app")).toBe("https://h/app/icon-library.js");
});

it("parses namespace, theme, embedded and base", () => {
  expect(
    parseIPluginQuery(
      "https://h/ihome/iplugins/x.html?namespace=ihome.1&theme=dark&embedded=1&base=%2Fhome%2F",
    ),
  ).toEqual({
    namespace: "ihome.1",
    theme: "dark",
    embedded: true,
    base: "/home/",
  });
  expect(
    parseIPluginQuery("https://h/ihome/iplugins/x.html?theme=auto"),
  ).toEqual({ namespace: "ihome.0", theme: "auto", embedded: false });
});
