import { it, expect } from "vitest";
import {
  subscriptions,
  unsubscribeAddress,
  eligible,
} from "../apps/api/subscriptions";
const email = "list@example.org";
const m = {
  from: email,
  subject: "Weekly newsletter",
  body: "Unsubscribe",
  date: 123,
  id: "x",
  labels: ["INBOX", "UNREAD"],
  historical: false,
  unsubscribe: "<mailto:leave@example.org>",
};
it("restricts unsubscribe drafts to simple same-domain mailboxes", () => {
  expect(unsubscribeAddress(m.unsubscribe, email)).toBe("leave@example.org");
  for (const value of [
    "<https://example.org>",
    "<mailto:x@other.org>",
    "<mailto:x@example.org?bcc=y@example.org>",
    "<mailto:x@example.org>\r\n",
  ])
    expect(unsubscribeAddress(value, email)).toBeUndefined();
  expect(
    subscriptions([m, { ...m, labels: ["SPAM"] }], [], 124)[0],
  ).toMatchObject({ count: 1, recent: 1, unread: 1 });
});
it("archives only future ordinary newsletters", () => {
  const rule = { mode: "archive" as const, since: 120, email };
  expect(eligible(m, rule)).toBe(true);
  for (const change of [
    { date: 100 },
    { historical: true },
    { subject: "Password reset" },
    { attachments: [{ name: "file" }] },
    { labels: ["INBOX", "STARRED"] },
  ])
    expect(eligible({ ...m, ...change }, rule)).toBe(false);
});
