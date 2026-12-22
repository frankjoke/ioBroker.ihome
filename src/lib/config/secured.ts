/** Retired visibility filter: `secured` flags are ignored; users, roles and
 *  page allowlists decide what the UI shows. Kept as an identity helper so
 *  existing call sites do not need a mechanical rename. */
export function withoutSecured<T extends { secured?: boolean }>(
  items: readonly T[],
  _local?: boolean,
): T[] {
  return [...items];
}
