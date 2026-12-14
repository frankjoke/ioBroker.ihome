import { expect, it } from "vitest";
import { fitTail } from "#lib/utils/tail-fit.ts";

it("keeps a label that fits exactly as written, including trailing punctuation", () => {
  const fits = (candidate: string) => candidate.length <= 8;
  expect(fitTail("ZimmerT.", fits)).toBe("ZimmerT.");
});

it("cuts from the front with an ellipsis when the label is too long", () => {
  const fits = (candidate: string) => candidate.length <= 6;
  expect(fitTail("ZimmerT.", fits)).toBe("…merT.");
});

it("does not split surrogate pairs when shortening", () => {
  const fits = (candidate: string) => candidate.length <= 5;
  // "😀😀😀" measures 6 UTF-16 units (too long); "…😀😀" measures 5.
  expect(fitTail("😀😀😀", fits)).toBe("…😀😀");
});

it("returns empty input unchanged", () => {
  expect(fitTail("", () => false)).toBe("");
});
