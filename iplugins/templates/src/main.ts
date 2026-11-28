import { mount } from "svelte";
import App from "./App.svelte";
import { startIPlugin } from "$lib/iplugin/context";
import "../../../src/app.css";

async function boot(): Promise<void> {
  const target = globalThis.document.getElementById("app");
  if (!target) return;
  const context = await startIPlugin({ id: "templates" });
  globalThis.document.title = "Templates - iHome (iPlugin test)";
  mount(App, { target, props: { context } });
}

void boot();
