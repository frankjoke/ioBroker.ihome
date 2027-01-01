import { expect, it } from "vitest";
import {
  WORKBENCH_TABS,
  isWorkbenchTab,
  resolveWorkbenchTab,
} from "./workbench-tabs";

it("keeps Options after Logic and before Functions", () => {
  expect(WORKBENCH_TABS.map((tab) => tab.id)).toEqual([
    "states",
    "actions",
    "logic",
    "options",
    "functions",
  ]);
  expect(WORKBENCH_TABS.every((tab) => tab.icon.length > 0)).toBe(true);
  expect(isWorkbenchTab("options")).toBe(true);
  expect(isWorkbenchTab("variables")).toBe(false);
  expect(resolveWorkbenchTab("variables", "options")).toBe("options");
  expect(resolveWorkbenchTab("bogus", "options")).toBe("options");
});
