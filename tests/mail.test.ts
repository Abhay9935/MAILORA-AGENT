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
