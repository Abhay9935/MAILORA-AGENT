import { it, expect } from "vitest";
import { availability, initialHours } from "../apps/api/googleSlots";
import { alternatives } from "../apps/web/MailSlots";
it("enforces ordered working hours and weekdays", () => {
  expect(availability.parse(initialHours)).toEqual(initialHours);
  expect(
    availability.safeParse({ ...initialHours, start: "18:00" }).success,
  ).toBe(false);
  expect(availability.safeParse({ ...initialHours, days: [] }).success).toBe(
    false,
  );
});
it("suggests available periods excluding all-day and timed commitments in owner time", () => {
  const slots = alternatives(
    "2026-01-04",
    "Asia/Kolkata",
    30,
    initialHours,
    [
      { start: "2026-01-05", end: "2026-01-06" },
      { start: "2026-01-06T03:30:00Z", end: "2026-01-06T04:30:00Z" },
      {
        start: "2026-01-06T04:30:00Z",
        end: "2026-01-06T08:30:00Z",
        busy: false,
      },
    ],
    0,
  );
  expect(slots[0]).toEqual({
    start: "2026-01-06T10:00",
    end: "2026-01-06T10:30",
  });
});
it("skips nonexistent wall times across DST", () => {
  const slots = alternatives(
    "2026-03-08",
    "America/New_York",
    30,
    { days: [0], start: "01:30", end: "04:00" },
    [],
    0,
  );
  expect(slots[0].start).toBe("2026-03-08T03:00");
});
