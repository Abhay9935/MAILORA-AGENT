import { expect, it } from "vitest";
import {
  nextMailCheck,
  canReuseInbox,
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

it("requires recent sync evidence for the exact inbox snapshot and forces periodic reads", () => {
  const proof = { checked: true, changed: false, unchangedMs: 300000 };
  const can = (check: Parameters<typeof canReuseInbox>[3], round = 1) =>
    canReuseInbox(400000, 1000, 301000, check, round);
  expect(can(proof)).toBe(true);
  expect(can(proof, 2)).toBe(true);
  expect(can(proof, 3)).toBe(false);
  expect(can({ ...proof, unchangedMs: 299999 })).toBe(false);
  expect(can({ ...proof, changed: true })).toBe(false);
  expect(can({ ...proof, checked: false })).toBe(false);
  expect(can({})).toBe(false);
  expect(canReuseInbox(450000, 1000, 301000, proof, 1)).toBe(false);
  expect(canReuseInbox(400000, 302000, 301000, proof, 1)).toBe(false);
});
