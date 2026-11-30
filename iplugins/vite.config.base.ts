import { defineConfig, type UserConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { singleFile } from "./single-file";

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
  return defineConfig({
    root,
    base: "./",
    // The project's .env lives above the plugin root; without this the tool
    // falls back to localhost for the broker and cannot verify file mirrors.
    envDir: projectRoot,
    plugins: [
      svelte({ configFile: false, preprocess: vitePreprocess() }),
      singleFile(),
    ],
    resolve: {
      alias: {
        $lib: `${projectRoot}/src/lib`,
        $logic: `${projectRoot}/adapter/logic`,
        $adapter: `${projectRoot}/adapter`,
      },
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
  });
}
