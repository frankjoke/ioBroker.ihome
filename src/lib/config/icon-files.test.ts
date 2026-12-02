import { it, expect, vi } from "vitest";

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: {
    emitAsync: vi.fn(async () => undefined),
    sendTo: vi.fn(async () => undefined),
    namespace: "ihome.0",
  },
}));
import {
  copyIconFromUrl,
  extensionOf,
  iconFileName,
  isMetaIconValue,
  metaPathFor,
  slug,
} from "#lib/config/icon-files.ts";
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";

it("recognises values that point into the shared space", () => {
  expect(isMetaIconValue("/ihome.meta/icons/a.svg")).toBe(true);
  expect(isMetaIconValue("adapter/icons-freepic/x.svg")).toBe(false);
  expect(isMetaIconValue("data:image/png;base64,AA")).toBe(false);
  expect(metaPathFor("/ihome.meta/icons/a.svg")).toBe("icons/a.svg");
  expect(metaPathFor("lightbulb")).toBeUndefined();
});

it("names files by content, with a readable suffix", async () => {
  const name = await iconFileName("Ceiling Light.svg", "<svg>same</svg>");
  expect(name).toMatch(/^[0-9a-f]{8}-ceiling-light\.svg$/);
  const again = await iconFileName("other.svg", "<svg>same</svg>");
  expect(again.split("-")[0]).toBe(name.split("-")[0]);
  const different = await iconFileName("other.svg", "<svg>other</svg>");
  expect(different.split("-")[0]).not.toBe(name.split("-")[0]);
});

it("keeps the extension and slug short", () => {
  expect(extensionOf("A.PNG")).toBe("png");
  expect(extensionOf("noext")).toBe("noext");
  expect(slug("My CuStOm Icon!.svg")).toBe("my-custom-icon");
  expect(slug("")).toBe("");
});

it("takes the shared-space path of a server-side web copy", async () => {
  const reply = { value: "/ihome.meta/icons/ab12cd34-favicon.png" };
  vi.mocked(ioBroker.sendTo).mockResolvedValueOnce(reply);
  await expect(
    copyIconFromUrl("https://example.com/favicon.png", "favicon"),
  ).resolves.toBe(reply.value);
  expect(ioBroker.sendTo).toHaveBeenCalledWith("ihome.0", "iconCopy", {
    url: "https://example.com/favicon.png",
    name: "favicon",
  });
});

it("keeps no copy when the server refused or answered oddly", async () => {
  vi.mocked(ioBroker.sendTo).mockResolvedValueOnce({
    error: "the image could not be downloaded",
  });
  await expect(
    copyIconFromUrl("https://example.com/favicon.png", "favicon"),
  ).resolves.toBeNull();
  vi.mocked(ioBroker.sendTo).mockResolvedValueOnce({
    value: "adapter/x/y.png",
  });
  await expect(
    copyIconFromUrl("https://example.com/favicon.png", "favicon"),
  ).resolves.toBeNull();
  vi.mocked(ioBroker.sendTo).mockRejectedValueOnce(new Error("no adapter"));
  await expect(
    copyIconFromUrl("https://example.com/favicon.png", "favicon"),
  ).resolves.toBeNull();
});
