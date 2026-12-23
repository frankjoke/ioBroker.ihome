// The state ids the program uses beyond the pages/overrides themselves:
// documents (settings, variables, templates, …), formula/function library ids
// and state ids a runtime piece (HTML bridge, placeholders) reads. They are
// subscribed and kept live by the connection layer through this one set.
import { SvelteSet } from "svelte/reactivity";

// A plain Set on purpose: mutations must not each trigger a recompute —
// `programVersion` below is the one reactive signal the connection watches.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const PROGRAM_STATE_IDS = new Set<string>();

/** Bumped whenever the program (layouts, overrides, variables) changed, so
 *  `getUsedStateIds` recomputes. `$state` on purpose: the connection layer
 *  watches the used set to (re)subscribe. */
let programVersion = $state(0);

export function registerProgramStateId(id: string) {
  if (!id || PROGRAM_STATE_IDS.has(id)) return;
  PROGRAM_STATE_IDS.add(id);
  programVersion++;
}

/** Every id registered by the loaded program documents. */
export function getUsedStateIds(): Set<string> {
  void programVersion;
  return new SvelteSet<string>(PROGRAM_STATE_IDS);
}
