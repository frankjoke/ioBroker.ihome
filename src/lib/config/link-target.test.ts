import { it, expect } from "vitest";
import {
  linkHref,
  linkLabel,
  linkRawUrl,
  linkStateId,
  linkTarget,
} from "#lib/config/link-target.ts";

const env = {
  dev: false,
  origin: "http://broker:8082",
  pageOrigin: "https://my.host:8444",
};
const placeholder = (key: string) => (key === "Token" ? "abc" : undefined);
const resolveId = (ref: string) =>
  ref === "LampUrl" ? "0_userdata.0.Lamp.url" : ref;

it("takes the link URL from a string state, else the fixed fallback", () => {
  const slot = { kind: "link" as const, options: { url: "https://fallback/" } };
  expect(linkRawUrl(slot, "https://live/")).toBe("https://live/");
  expect(linkRawUrl(slot, "   ")).toBe("https://fallback/");
  expect(linkRawUrl(slot, undefined)).toBe("https://fallback/");
  expect(linkRawUrl({ kind: "link" }, "https://live/")).toBe("https://live/");
});

it("resolves placeholders and refuses unsafe link schemes", () => {
  expect(linkHref("https://example.com/{{Token}}", placeholder, env)).toBe(
    "https://example.com/abc",
  );
  expect(linkHref("javascript:alert(1)", placeholder, env)).toBe("");
  expect(linkHref("file:///etc/passwd", placeholder, env)).toBe("");
  expect(linkHref("", placeholder, env)).toBe("");
});

it("carries new-tab and label with the target", () => {
  const slot = {
    kind: "link" as const,
    label: "Web link",
    options: { url: "https://x/", newTab: true },
  };
  expect(linkTarget(slot, undefined, placeholder, env)).toEqual({
    rawUrl: "https://x/",
    href: "https://x/",
    newTab: true,
    label: "Web link",
  });
  expect(linkLabel({ kind: "link" })).toBe("Link");
});

it("resolves a state source id through the variable lookup", () => {
  const slot = {
    kind: "link" as const,
    source: { kind: "state" as const, stateId: "LampUrl" },
  };
  expect(linkStateId(slot, resolveId)).toBe("0_userdata.0.Lamp.url");
  expect(linkStateId({ kind: "link", source: "LampUrl" }, resolveId)).toBe("");
});
