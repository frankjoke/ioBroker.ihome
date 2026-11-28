import { expect, it } from "vitest";
import { buildIPluginIndex } from "./manifest";

it("builds a sorted index with a fixed timestamp", () => {
  const index = buildIPluginIndex(
    [
      { id: "b", title: "B", order: 2 },
      { id: "a", title: "A", order: 1 },
    ],
    123,
  );
  expect(index).toEqual({
    version: 1,
    builtAt: 123,
    plugins: [
      { id: "a", title: "A", order: 1 },
      { id: "b", title: "B", order: 2 },
    ],
  });
});
