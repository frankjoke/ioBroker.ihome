import { mount } from "svelte";
import App from "./App.svelte";
import { startIPlugin } from "#lib/iplugin/context.ts";
import "../../../src/app.css";

async function boot(): Promise<void> {
  const target = globalThis.document.getElementById("app");
  if (!target) return;
  const context = await startIPlugin({ id: "workbench" });
  globalThis.document.title = "States & Logic - iHome";
  // Clear the boot placeholder before mounting.
  target.textContent = "";
  // svelte-check quirk: this component needs no exports.
  mount(App as any, { target, props: { context } } as any);
}

void boot();
