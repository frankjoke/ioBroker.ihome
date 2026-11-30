import { afterEach, expect, it } from "vitest";
import { appBase, setAppBase } from "./app-base";

afterEach(() => setAppBase(""));

it("uses the override and normalizes the trailing slash", () => {
  setAppBase("/ihome");
  expect(appBase()).toBe("/ihome/");
  setAppBase("/ihome/");
  expect(appBase()).toBe("/ihome/");
});

it("falls back to the build base", () => {
  setAppBase("");
  const base = import.meta.env.BASE_URL || "/";
  expect(appBase()).toBe(base.endsWith("/") ? base : `${base}/`);
});
