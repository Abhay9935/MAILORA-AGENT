import { expect, it } from "vitest";
import { preference, prioritize, preset } from "../apps/api/modes";
import type { Item } from "../apps/api/enginePolicy";
const now = Date.parse("2026-01-01T16:30:00Z");
const task: Item = {
  kind: "task",
  id: "a",
  title: "Exam",
  detail: "",
  due: null,
  state: "active",
  created: now,
};
it("honors Kolkata quiet hours through midnight with exclusive ending", () => {
  const p = { ...preset("Exam"), quiet: true };
  expect(prioritize(p, [task], now).alerts).toHaveLength(0);
  expect(prioritize(p, [task], now + 9 * 3600000).alerts).toHaveLength(1);
  expect(prioritize(preset("Do Not Disturb"), [task], now).quiet).toBe(true);
});
it("limits upcoming notifications to active work and mode priorities", () => {
  const items: Item[] = [
    task,
    { ...task, state: "completed", due: now },
    { ...task, id: "b", title: "Prepare report", due: now + 3600000 },
  ];
  expect(
    prioritize(preset("Personal"), items, now).alerts.map((i) => i.id),
  ).toEqual(["b"]);
  expect(
    prioritize(preset("Exam"), items, now).alerts.map((i) => i.id),
  ).toEqual(["b", "a"]);
  expect(prioritize(preset("Vacation"), items, now).alerts).toHaveLength(0);
});
it("rejects bad zones, invalid clock and permission changes", () => {
  for (const invalid of [
    { zone: "bad/zone" },
    { start: "25:60" },
    { paused: false },
    { hours: -1 },
  ])
    expect(
      preference.safeParse({ ...preset("Custom"), ...invalid }).success,
    ).toBe(false);
});
