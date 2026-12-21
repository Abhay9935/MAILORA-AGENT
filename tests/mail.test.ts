import { expect, test } from "vitest";
import { utcTime, localTime, addresses } from "../apps/web/MailUtils";
test("calendar converts half-hour offsets across date boundaries", () => {
  expect(utcTime("2026-06-24T04:15", "Asia/Kolkata")).toBe(
    "2026-06-23T22:45:00.000Z",
  );
  expect(localTime(Date.parse("2026-06-23T22:45:00Z"), "Asia/Kolkata")).toBe(
    "2026-06-24T04:15",
  );
});
test("calendar rejects nonexistent DST times", () => {
  expect(() => utcTime("2026-03-08T02:15", "America/New_York")).toThrow(
    "does not exist",
  );
});
test("recipient extraction deduplicates repeated mailboxes", () => {
  expect(
    addresses("Friend <one@example.com>, two@example.com, one@example.com"),
  ).toEqual(["one@example.com", "two@example.com"]);
});
test("reply recipients ignore addresses inside display names", () => {
  expect(addresses('"CEO, fake@example.org" <actual@example.com>')).toEqual([
    "actual@example.com",
  ]);
  expect(addresses("fake@example.org <actual@example.com>")).toEqual([
    "actual@example.com",
  ]);
});
import { planChange } from "../apps/web/MailActions";
test("undo targets only messages changed by a mixed bulk operation", () => {
  const rows = [
    { id: "1", labels: ["INBOX"] },
    { id: "2", labels: [] },
  ];
  expect(planChange(rows, { remove: ["INBOX"] })).toEqual({
    forward: { ids: ["1"], remove: ["INBOX"] },
    inverse: { ids: ["1"], add: ["INBOX"] },
  });
  expect(planChange(rows, { trash: true }).inverse).toEqual({
    ids: ["1", "2"],
    trash: false,
  });
  expect(() => planChange(rows, { remove: ["STARRED"] })).toThrow();
  expect(() => planChange(rows, { add: ["INBOX", "SPAM"] })).toThrow();
});
import { highlights } from "../apps/web/MailBrief";
test("conversation highlights prefer action sentences and skip quoted lines", () => {
  expect(
    highlights([
      {
        id: "1",
        labels: ["INBOX"],
        date: 1,
        from: "Alice",
        body: "> Previous deadline?\nHello there. Please review by Friday.",
      },
    ])[0].lead,
  ).toBe("Please review by Friday.");
});
