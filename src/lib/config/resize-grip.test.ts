import { expect, it } from "vitest";
import {
  RESIZE_GRIP_RADIUS,
  resizeGripAt,
} from "#lib/config/resize-grip.ts";

const box = { left: 100, top: 100, right: 200, bottom: 300 };

it("hits the corner, right-middle and bottom-middle touch grips", () => {
  expect(resizeGripAt(box, 203, 303)).toBe("wh");
  expect(resizeGripAt(box, 203, 200)).toBe("w");
  expect(resizeGripAt(box, 150, 303)).toBe("h");
});

it("picks the nearest grip on a narrow tile", () => {
  const narrow = { left: 143, top: 100, right: 203, bottom: 180 };
  expect(resizeGripAt(narrow, 203, 179)).toBe("wh");
  expect(resizeGripAt(narrow, 203, 140)).toBe("w");
  expect(resizeGripAt(narrow, 173, 183)).toBe("h");
});

it("misses outside the finger radius and in the tile centre", () => {
  expect(resizeGripAt(box, 203 + RESIZE_GRIP_RADIUS + 3, 200)).toBeNull();
  expect(resizeGripAt(box, 150, 200)).toBeNull();
});
