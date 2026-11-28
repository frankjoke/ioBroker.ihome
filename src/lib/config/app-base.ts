import { asset } from "$app/paths";

/** The deployed app base with a trailing slash, e.g. `/ihome/` or `/`. */
export function appBase(): string {
  return asset("favicon.ico").replace(/[^/]+$/, "");
}
