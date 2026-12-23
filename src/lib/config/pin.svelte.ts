// Static PIN validation shared by user config/UI PINs and per-tile detail PINs.
// Static PINs are digits, 4 to 6 characters; the shipped default is "4321".
// User PINs and route gating live in users.ts/access.svelte.ts.

import { isValidPin } from "#lib/config/pin-pattern.ts";

export { isValidPin };

export const DEFAULT_PIN = "4321";

/** Still on the shipped default: anything missing, empty or malformed counts. */
export function isDefaultPin(value: unknown): boolean {
  return !isValidPin(value) || value === DEFAULT_PIN;
}

/** A tile's own PIN guards its detail page, and only there: with no detail
 *  page there is nothing to open, and anything but a valid PIN (empty, a
 *  half-typed draft, junk) leaves the tile as open as it always was. Every
 *  open asks again. */
export function tileNeedsPin(pin: unknown, hasDetail: boolean): boolean {
  return hasDetail && isValidPin(pin);
}
