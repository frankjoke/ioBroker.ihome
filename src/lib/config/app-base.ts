// The deployed app base with a trailing slash, e.g. `/ihome/` or `/`.
// The main SPA uses Vite's build base; an iPlugin sets the host's base at
// startup because its own build base is `./`.
let override = "";

/** Called by `startIPlugin` with the host app's base. */
export function setAppBase(base: string): void {
  override = base;
}

export function appBase(): string {
  const base = override || import.meta.env.BASE_URL || "/";
  return base.endsWith("/") ? base : `${base}/`;
}
