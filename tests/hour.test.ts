import { expect, it } from "vitest";
import {
  nextMailCheck,
  needsSessionCheck,
  refreshPeriod,
} from "../apps/inboxCache";
import { backgroundSlots } from "../apps/api/budget";

it("backs off when quiet and resumes fast checks after a change", () => {
  let quiet = 0;
  for (let i = 1; i <= 5; i++) {
    const next = nextMailCheck(quiet, { checked: true, changed: false });
    expect(next.delay).toBe(i === 5 ? 120000 : 30000);
    quiet = next.quiet;
  }
  expect(nextMailCheck(quiet, { checked: true, changed: true })).toEqual({
    delay: 30000,
    quiet: 0,
  });
  expect(nextMailCheck(0, { checked: false }).delay).toBe(120000);
  expect(needsSessionCheck(120001, 1)).toBe(true);
  expect(needsSessionCheck(120000, 1)).toBe(false);
  expect(refreshPeriod("/google/messages?offset=150")).toBe(300000);
  expect(refreshPeriod("/reply-style")).toBe(900000);
});
it("reduces optional work without starving the oldest mailbox", () => {
  const slots = (requests: number, writes: number, runs = 0) =>
    backgroundSlots({ requests, writes, runs });
  expect(slots(11999, 0)).toBe(3);
  expect(slots(12000, 0)).toBe(2);
  expect(slots(10000, 20000, 2000)).toBe(2);
  expect(slots(20000, 26000, 2000)).toBe(1);
});
