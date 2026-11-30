import { mount } from "svelte";
import App from "./App.svelte";
import { startIPlugin } from "#lib/iplugin/context.ts";
import "../../../src/app.css";

async function boot(): Promise<void> {
  const target = globalThis.document.getElementById("app");
  if (!target) return;
  const context = await startIPlugin({ id: "settings" });
  globalThis.document.title = "Settings - iHome";
  // Clear the boot placeholder before mounting.
  target.textContent = "";
  mount(App, { target, props: { context } });
}

void boot();
