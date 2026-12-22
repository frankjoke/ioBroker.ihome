import { expect, it } from "vitest";
import { withoutSecured } from "#lib/config/secured.ts";

it("ignores retired secured flags on every session", () => {
  const items = [{ id: "open" }, { id: "secret", secured: true }];
  expect(withoutSecured(items, true).map((item) => item.id)).toEqual([
    "open",
    "secret",
  ]);
  expect(withoutSecured(items, false).map((item) => item.id)).toEqual([
    "open",
    "secret",
  ]);
});
