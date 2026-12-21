import { expect, it } from "vitest";
import { mailbox, summarize, profile } from "../apps/api/people";
it("uses a single mailbox and ignores spoofable display addresses", () => {
  expect(mailbox('"x@fake.org" <a@EXAMPLE.org>')).toBe("a@example.org");
  expect(mailbox("a@example.org, b@example.org")).toBeNull();
  expect(mailbox("a@domain.org\n<a@x.org>")).toBeNull();
});
it("shows real threads, pending replies and linked commitments, excluding drafts", () => {
  const inbound = {
    id: "a",
    threadId: "t",
    subject: "Meeting",
    date: 1,
    labels: ["INBOX", "UNREAD"],
    from: "a@example.org",
    to: "owner@example.org",
  };
  const sent = {
    ...inbound,
    id: "b",
    date: 2,
    from: inbound.to,
    to: inbound.from,
    labels: ["SENT"],
  };
  const messages = [
    sent,
    inbound,
    { ...inbound, labels: ["DRAFT"] },
    { ...inbound, id: "c", date: 3 },
  ];
  const [p] = summarize(messages, [], inbound.to, [
    { kind: "commitment", source: "a", title: "Meeting", state: "review" },
  ]);
  expect(p).toMatchObject({
    received: 2,
    sent: 1,
    threads: 1,
    awaiting: 0,
    commitments: ["Meeting"],
  });
  expect(summarize(messages.slice(0, 2), [], inbound.to, [])[0].awaiting).toBe(
    1,
  );
  expect(profile.safeParse({ email: "x@y.net", send: true }).success).toBe(
    false,
  );
});
