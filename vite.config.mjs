import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import adapter from "@sveltejs/adapter-static";
import fs from "node:fs";
import path from "node:path";

/** The iPlugins are built into www/iplugins after the SPA build, which Vite
 *  dev does not serve. Serve that folder for the dev session; production is
 *  still the web adapter's own files. */
function ipluginsDev() {
  return {
    name: "ihome-iplugins-dev",
    apply: "serve",
    configureServer(server) {
      const root = path.resolve(process.cwd(), "www");
      const types = {
        ".css": "text/css",
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript",
        ".json": "application/json",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
      };
      server.middlewares.use((req, res, next) => {
        const raw = (req.url ?? "").split("?")[0];
        if (!raw.startsWith("/iplugins/")) return next();
        const file = path.resolve(root, `.${decodeURIComponent(raw)}`);
        if (!file.startsWith(root + path.sep)) return next();
        fs.readFile(file, (error, data) => {
          if (error) return next();
          res.setHeader(
            "Content-Type",
            types[path.extname(file).toLowerCase()] ??
              "application/octet-stream",
          );
          res.setHeader("Cache-Control", "no-store");
          res.end(data);
        });
      });
    },
  };
}

// The SvelteKit config lives here rather than in svelte.config.js: this package
// is CommonJS (main.js), so Node cannot import an ESM svelte.config.js.
export default defineConfig(({ mode }) => {
  // Dev only: the broker's browsable icon roots are cross-origin, so the
  // listings are proxied through the dev server (the app fetches them
  // relatively). Production is served by the web adapter itself.
  const env = loadEnv(mode, process.cwd(), "");
  const broker = String(env.VITE_IOBROKER_ORIGIN ?? "").replace(/\/+$/, "");
  const proxy = broker
    ? Object.fromEntries(
        ["/icons-freepic", "/icons-addictive-flavour-png", "/iqontrol"].map(
          (root) => [root, { target: broker, changeOrigin: true }],
        ),
      )
    : {};

  return {
    plugins: [
      sveltekit({
        preprocess: vitePreprocess(),
        adapter: adapter({
          pages: "www",
          assets: "www",
          fallback: "index.html",
          precompress: false,
          strict: true,
        }),
        paths: {
          base: process.env.NODE_ENV === "production" ? "/ihome" : "",
        },
        router: {
          type: "hash",
        },
        serviceWorker: {
          // registered in +layout.svelte, with updateViaCache: "none"
          register: false,
        },
        version: {
          pollInterval: 0,
        },
        output: {
          bundleStrategy: "inline",
        },
      }),
      ipluginsDev(),
    ],
    server: {
      proxy,
      headers: {
        "Access-Control-Allow-Origin": "*",
      },
      // The project lives under OneDrive, whose file events get swallowed: Vite
      // missed edits and kept serving the previous module until the dev server
      // was restarted. Polling is the documented remedy for sync/network folders
      // (it costs a little CPU in exchange for never being stale).
      watch: {
        usePolling: true,
        interval: 300,
        awaitWriteFinish: { stabilityThreshold: 400, pollInterval: 100 },
      },
    },
    test: {
      environment: "node",
      include: [
        "src/**/*.{test,spec}.{js,ts}",
        "adapter/**/*.test.ts",
        "iplugins/**/*.test.ts",
      ],
      expect: {
        requireAssertions: true,
      },
    },
  };
});
