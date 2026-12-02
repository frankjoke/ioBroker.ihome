// Copying a web icon into the shared space is a server job: the browser
// cannot read a cross-origin image, so `Save a copy` needs the adapter.
// `ihome.meta/icons/<file>` is where the SPA keeps its imported icons.

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 15_000;

const EXTENSION_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "ico",
]);

export interface DownloadedIcon {
  bytes: Uint8Array;
  extension: string;
}

/** A readable file stem for `<hash>-<slug>.<ext>`. */
export function iconSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "icon";
}

/** Download one http(s) image; null when it is not a usable image. */
export async function downloadIcon(
  url: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<DownloadedIcon | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const response = await fetchImpl(parsed.href, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const type = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const byPath = parsed.pathname.split(".").pop()?.toLowerCase() ?? "";
  const extension =
    EXTENSION_BY_TYPE[type] ??
    // Some hosts serve images as a generic binary.
    (type === "" || type === "application/octet-stream"
      ? IMAGE_EXTENSIONS.has(byPath)
        ? byPath
        : ""
      : "");
  if (!extension) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return null;
  return { bytes, extension };
}
