import { expect, it } from "vitest";
import { inboxRank } from "../apps/attention";
import { calendarFile } from "../apps/web/integrations/calendarExport";
it("keeps urgent signals above preferred senders and bulk below ordinary mail", () => {
  const high = { count: 20, preference: "higher" as const },
    low = { count: 0, preference: "lower" as const };
  expect(inboxRank(100, low)).toBeGreaterThan(inboxRank(4, high));
  expect(inboxRank(0, low)).toBeGreaterThan(inboxRank(-10, high));
  expect(inboxRank(0, high)).toBeGreaterThan(inboxRank(2));
  expect(inboxRank(1, low)).toBeLessThan(inboxRank(0));
});
it("exports only calendar fields and safely folds Unicode event titles", () => {
  const entry = {
    title: "नमस्ते".repeat(20) + ", test;\r\nATTENDEE:bad",
    guests: ["hidden@example.invalid"],
    description: "private",
    start: "2026-12-01T10:00:00+05:30",
    end: "2026-12-01T11:00:00+05:30",
    id: "sample",
  };
  const result = calendarFile([
    entry,
    { ...entry, id: "day", start: "2026-12-01", end: "2026-12-02" },
  ]);
  expect(result).toContain("DTSTART:20261201T043000Z");
  expect(result).toContain("DTEND;VALUE=DATE:20261202");
  expect(result).not.toMatch(/private|hidden|\r\nATTENDEE/);
  expect(result.replaceAll("\r\n ", "")).toContain(
    "नमस्ते".repeat(20) + "\\, test\\; ATTENDEE",
  );
  for (const line of result.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(() => calendarFile([{ ...entry, end: "bad" }])).toThrow();
});
