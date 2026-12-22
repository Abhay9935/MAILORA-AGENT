import { it, expect } from "vitest";
import { pollDelay } from "../apps/web/poll";
it("backs off after quiet checks and inactivity", () => {
  expect([0, 1, 2, 3, 4, 5, 6, 40].map((n) => pollDelay(n, 400))).toEqual([
    30000, 30000, 30000, 60000, 60000, 60000, 120000, 120000,
  ]);
  expect(pollDelay(0, 300000)).toBe(300000);
});
