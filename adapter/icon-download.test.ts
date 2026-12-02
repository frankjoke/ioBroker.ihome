import { it, expect, vi } from "vitest";
import { downloadIcon, iconSlug } from "./icon-download";

const png = () =>
  new Response(new Uint8Array([137, 80, 78, 71, 1, 2, 3]), {
    headers: { "content-type": "image/png" },
  });

it("downloads an image with its extension from the content type", async () => {
  const fetchImpl = vi.fn(async () => png());
  const icon = await downloadIcon(
    "https://example.com/favicon.png",
    fetchImpl as unknown as typeof fetch,
  );
  expect(icon?.extension).toBe("png");
  expect(icon?.bytes.length).toBe(7);
  expect(fetchImpl).toHaveBeenCalledOnce();
});

it("accepts a generic binary only with an image path", async () => {
  const fetchImpl = vi.fn(
    async () =>
      new Response(new Uint8Array([1]), {
        headers: { "content-type": "application/octet-stream" },
      }),
  );
  const fetchImplTyped = fetchImpl as unknown as typeof fetch;
  const icon = await downloadIcon(
    "https://example.com/a/b/icon.svg?v=2",
    fetchImplTyped,
  );
  expect(icon?.extension).toBe("svg");
  const script = await downloadIcon(
    "https://example.com/download.php",
    fetchImplTyped,
  );
  expect(script).toBeNull();
});

it("refuses pages, other protocols and failed responses", async () => {
  const html = vi.fn(
    async () =>
      new Response("<html>no</html>", {
        headers: { "content-type": "text/html" },
      }),
  );
  expect(
    await downloadIcon(
      "https://example.com/x.png",
      html as unknown as typeof fetch,
    ),
  ).toBeNull();
  expect(await downloadIcon("javascript:alert(1)")).toBeNull();
  expect(await downloadIcon("/relative/icon.png")).toBeNull();
  const failed = vi.fn(async () => new Response("gone", { status: 404 }));
  expect(
    await downloadIcon(
      "https://example.com/icon.png",
      failed as unknown as typeof fetch,
    ),
  ).toBeNull();
});

it("slugs a readable file stem", () => {
  expect(iconSlug("Envertech Favicon.PNG")).toBe("envertech-favicon");
  expect(iconSlug("")).toBe("icon");
});
