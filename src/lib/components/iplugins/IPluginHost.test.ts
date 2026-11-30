import { expect, it } from "vitest";
import { frameUrl, hostMessageAllowed, hubEntries, toolFrameUrl } from "./host";

it("returns no entries for a missing index and keeps optional entries sorted", () => {
  expect(hubEntries(null)).toEqual([]);
  const entries = hubEntries({
    version: 1,
    builtAt: 1,
    plugins: [
      { id: "b", title: "B", order: 20, optional: true },
      { id: "a", title: "A", order: 10 },
    ],
  });
  expect(entries.map((entry) => entry.id)).toEqual(["a", "b"]);
  expect(entries.find((entry) => entry.id === "b")?.optional).toBe(true);
});

it("builds a framed URL with version, namespace, theme and embedded", () => {
  expect(
    frameUrl(
      "https://h/ihome/",
      { id: "diagnostics", title: "Diagnostics" },
      42,
      "ihome.0",
      "dark",
    ),
  ).toBe(
    "https://h/ihome/iplugins/diagnostics.html?v=42&namespace=ihome.0&theme=dark&embedded=1",
  );
});

it("adds forwarded tool params to the frame URL", () => {
  expect(
    toolFrameUrl(
      "https://h/ihome/",
      { id: "settings", title: "Settings" },
      42,
      "ihome.0",
      "dark",
      { tab: "code" },
    ),
  ).toBe(
    "https://h/ihome/iplugins/settings.html?v=42&namespace=ihome.0&theme=dark&embedded=1&tab=code",
  );
});

it("only accepts messages from the expected frame/source", () => {
  const frame = {};
  expect(
    hostMessageAllowed(
      { type: "ready", id: "x" },
      "https://h",
      "https://h",
      frame,
      frame,
    ),
  ).toBe(true);
  expect(
    hostMessageAllowed(
      { type: "ready", id: "x" },
      "https://evil",
      "https://h",
      frame,
      frame,
    ),
  ).toBe(false);
  expect(
    hostMessageAllowed(
      { type: "navigate", path: "/states" },
      "https://h",
      "https://h",
      frame,
      {},
    ),
  ).toBe(false);
  expect(
    hostMessageAllowed(
      { type: "navigate", path: "/states" },
      "https://h",
      "https://h",
      frame,
      frame,
    ),
  ).toBe(true);
  expect(
    hostMessageAllowed(
      { type: "navigate", path: "//evil" },
      "https://h",
      "https://h",
      frame,
      frame,
    ),
  ).toBe(false);
  expect(
    hostMessageAllowed(
      { type: "error", message: "boom" },
      "https://h",
      "https://h",
      frame,
      frame,
    ),
  ).toBe(true);
});
