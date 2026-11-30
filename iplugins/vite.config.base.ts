import { defineConfig, loadEnv, type UserConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { singleFile } from "./single-file.ts";

export interface IPluginConfigOptions {
  id: string;
  root: string;
  projectRoot: string;
}

/** Shared Vite configuration for a pure Svelte iPlugin. */
export function createIPluginConfig({
  id,
  root,
  projectRoot,
}: IPluginConfigOptions): UserConfig {
  return defineConfig(({ mode }) => {
    // Dev only: open the plugin entry with the broker query, even though the
    // plugin root has no index.html. The built page still has no query.
    const env = loadEnv(mode, projectRoot, "");
    const query = new URLSearchParams();
    query.set("namespace", env.VITE_NAMESPACE || "ihome.0");
    if (env.VITE_SOCKET_URL) query.set("socket", env.VITE_SOCKET_URL);
    if (env.VITE_IOBROKER_ORIGIN)
      query.set("webBase", env.VITE_IOBROKER_ORIGIN);
    const devEntry = `/${id}.html?${query.toString()}`;

    return {
      root,
      base: "./",
      // The project's .env lives above the plugin root; without this the tool
      // falls back to localhost for the broker and cannot verify file mirrors.
      envDir: projectRoot,
      plugins: [
        svelte({ configFile: false, preprocess: vitePreprocess() }),
        singleFile(),
        {
          // The plugin root has no index.html; send a bare dev URL to the
          // entry with the broker query, so opening / just works.
          name: "ihome-iplugin-dev-entry",
          apply: "serve",
          configureServer(server) {
            server.middlewares.use((req, res, next) => {
              const url = req.url ?? "/";
              if (url === "/" || url.startsWith("/index.html")) {
                res.statusCode = 302;
                res.setHeader("Location", devEntry);
                res.end();
                return;
              }
              next();
            });
          },
        },
      ],
      resolve: {
        alias: {
          // A workspace package has no root package.json imports map, so the
          // shared aliases are resolved here before Node sees the specifier.
          "#lib": `${projectRoot}/src/lib`,
          "#logic": `${projectRoot}/adapter/logic`,
          "#adapter": `${projectRoot}/adapter`,
          $lib: `${projectRoot}/src/lib`,
          $logic: `${projectRoot}/adapter/logic`,
          $adapter: `${projectRoot}/adapter`,
        },
      },
      server: {
        open: mode === "development" ? devEntry : undefined,
      },
      build: {
        outDir: `${projectRoot}/www/iplugins`,
        emptyOutDir: false,
        cssCodeSplit: false,
        rollupOptions: {
          input: `${root}/${id}.html`,
          output: { codeSplitting: false },
        },
      },
    };
  });
}
