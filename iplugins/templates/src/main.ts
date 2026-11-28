import { mount } from "svelte";
import App from "./App.svelte";
import { startIPlugin } from "#lib/iplugin/context.ts";
import { initFormulas } from "#lib/formulas.svelte.js";
import { initFunctions } from "#lib/functions.svelte.js";
import { initTemplateBundles } from "#lib/template-bundles.svelte.js";
import { initVariables } from "#lib/variables.svelte.js";
import { initTemplates } from "#lib/stores/templates.svelte.ts";
import { initLogics } from "#lib/stores/logics.svelte.ts";
import "../../../src/app.css";

async function boot(): Promise<void> {
  const target = globalThis.document.getElementById("app");
  if (!target) return;
  const context = await startIPlugin({ id: "templates" });
  // The main layout owns these shared documents; an iPlugin must load them
  // itself or the editors stay read-only.
  await initVariables().catch(() => undefined);
  await initTemplates().catch(() => undefined);
  await Promise.allSettled([
    initFormulas(),
    initFunctions(),
    initTemplateBundles(),
    initLogics(),
  ]);
  globalThis.document.title = "Templates - iHome (iPlugin test)";
  mount(App, { target, props: { context } });
}

void boot();
