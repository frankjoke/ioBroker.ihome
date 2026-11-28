import { mount } from "svelte";
import App from "./App.svelte";
import { startIPlugin } from "#lib/iplugin/context.ts";
import "../../../src/app.css";

async function boot(): Promise<void> {
  const target = globalThis.document.getElementById("app");
  if (!target) return;
  const context = await startIPlugin({ id: "plugins" });
  globalThis.document.title = "Plugins - iHome (iPlugin test)";
  mount(App, { target, props: { context } });
}

void boot();
