import type { Plugin } from "vite";

export interface BundleAsset {
  fileName: string;
  code?: string;
  css?: string;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Inline the entry JS/CSS into one HTML and remove modulepreload links. */
export function inlineHtml(html: string, assets: BundleAsset[]): string {
  let result = html;
  for (const asset of assets) {
    const name = escapeRegex(asset.fileName);
    if (asset.code !== undefined) {
      const script = new RegExp(
        `<script[^>]*src="[^"]*${name}"[^>]*></script>`,
        "g",
      );
      const code = asset.code.replace(/<\/script/gi, "<\\/script");
      // A function replacement: `$` sequences in the code (e.g. `$`` or `$&`)
      // are literal text, not String.replace patterns.
      const next = result.replace(
        script,
        () => `<script type="module">${code}</script>`,
      );
      if (next !== result) result = next;
    }
    if (asset.css !== undefined) {
      const link = new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`, "g");
      const css = asset.css.replace(/<\/style/gi, "<\\/style");
      const next = result.replace(link, () => `<style>${css}</style>`);
      if (next !== result) result = next;
    }
  }
  result = result.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, "");
  // Vite's dynamic-import preload helper needs a chunk graph that a single
  // file does not have; the placeholder would fail at runtime.
  if (result.includes("__VITE_PRELOAD__")) {
    throw new Error(
      "iPlugin HTML contains Vite's __VITE_PRELOAD__ placeholder; use static imports",
    );
  }
  return result;
}

/** Vite plugin: one HTML, no external app bundle or stylesheet. */
export function singleFile(): Plugin {
  return {
    name: "iplugin-single-file",
    enforce: "post",
    generateBundle(_options, bundle) {
      const html = Object.values(bundle).find(
        (file) => file.type === "asset" && file.fileName.endsWith(".html"),
      );
      if (!html || html.type !== "asset") return;

      const assets: BundleAsset[] = [];
      for (const [fileName, file] of Object.entries(bundle)) {
        if (file.type === "chunk" && fileName.endsWith(".js")) {
          assets.push({ fileName, code: file.code });
        } else if (file.type === "asset" && fileName.endsWith(".css")) {
          assets.push({ fileName, css: String(file.source) });
        }
      }

      const result = inlineHtml(String(html.source), assets);
      for (const asset of assets) {
        if (!result.includes(asset.fileName)) delete bundle[asset.fileName];
      }
      html.source = result;
    },
  };
}
