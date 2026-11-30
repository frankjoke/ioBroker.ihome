// The SPA's copy of the iPlugin index: the cog Tools group and the tool host
// read it. Loaded once per session; a failure leaves the menu without tools
// and retries on the next call instead of caching the error.
import {
  loadIPluginIndex,
  toolEntries,
  type IPluginIndex,
  type IPluginManifest,
} from "#lib/iplugin/manifest.ts";

let index = $state<IPluginIndex | null>(null);
let problem = $state("");
let loading = $state(false);
let inFlight: Promise<void> | null = null;

export function getIPluginIndex(): IPluginIndex | null {
  return index;
}

export function ipluginIndexLoading(): boolean {
  return loading;
}

export function ipluginIndexProblem(): string {
  return problem;
}

export function getToolList(): IPluginManifest[] {
  return toolEntries(index);
}

export function ensureIPluginIndex(base: string): Promise<void> {
  if (index) return Promise.resolve();
  if (inFlight) return inFlight;
  loading = true;
  inFlight = (async () => {
    try {
      const value = await loadIPluginIndex(base);
      if (value) {
        index = value;
        problem = "";
      } else {
        problem = "No iPlugins index is available.";
      }
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    } finally {
      loading = false;
      inFlight = null;
    }
  })();
  return inFlight;
}
