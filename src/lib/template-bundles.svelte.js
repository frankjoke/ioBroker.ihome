// @ts-nocheck
// Combined templates (bundles) live as one file per bundle in the shared space
// (`ihome.meta/templates/bundle/<id>.json`). The folder is the truth.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import {
  getTemplateBundleLibrary,
  isTemplateBundlesWritable,
  setTemplateBundleLibrary,
  setTemplateBundleSaveFailed,
  setTemplateBundlesLoadKind,
} from "#lib/stores/template-bundles.svelte.ts";
import { listTemplates, syncKind } from "#lib/config/template-files.ts";

let initPromise = null;
let saveTimer = null;
/** Ids present in the folder at the last load/save; deleting removes the rest. */
let knownIds = {};

function libraryOf(bundles) {
  return { version: 1, updatedAt: Date.now(), bundles };
}

export function saveTemplateBundles() {
  clearTimeout(saveTimer);
  const bundles = getTemplateBundleLibrary().bundles ?? [];
  saveTimer = setTimeout(() => {
    if (!isTemplateBundlesWritable() || !ioBroker.connected) {
      setTemplateBundleSaveFailed(true);
      return;
    }
    void (async () => {
      try {
        await syncKind(
          "bundle",
          bundles,
          Object.keys(knownIds),
          ioBroker.namespace,
        );
        knownIds = Object.fromEntries(
          bundles.map((bundle) => [bundle.id, true]),
        );
        setTemplateBundleSaveFailed(false);
      } catch (e) {
        setTemplateBundleSaveFailed(true);
        console.error("save template bundles:", e);
      }
    })();
  }, 250);
}

export function initTemplateBundles() {
  if (!initPromise) {
    initPromise = (async () => {
      const until = Date.now() + 10_000;
      while (!ioBroker.connected && Date.now() < until) {
        await ioBroker.wait(200);
      }
      if (!ioBroker.connected) {
        initPromise = null;
        return;
      }

      const files = await listTemplates("bundle", ioBroker.namespace);
      const readable = files.filter((row) => !!row.file);
      if (files.length) {
        setTemplateBundlesLoadKind("loaded");
        knownIds = Object.fromEntries(readable.map((row) => [row.id, true]));
        setTemplateBundleLibrary(
          libraryOf(readable.map((row) => row.file.definition)),
        );
        return;
      }

      setTemplateBundlesLoadKind("absent");
      knownIds = {};
      setTemplateBundleLibrary(libraryOf([]));
    })().catch((e) => {
      console.error("initTemplateBundles:", e);
      initPromise = null;
    });
  }
  return initPromise;
}
