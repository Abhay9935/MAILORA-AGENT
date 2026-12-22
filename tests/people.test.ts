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

it("groups exact normalized addresses and keeps timeline, opportunity and follow-up signals separate", () => {
  const base = {
    from: "Staff <STAFF@example.org>",
    to: "owner@example.org",
    labels: ["INBOX"],
    subject: "Review materials",
    date: 1,
    threadId: "t",
    id: "a",
  };
  const sent = {
    from: base.to,
    to: "staff@example.org",
    labels: ["SENT"],
    date: 2,
    subject: "Thanks",
    threadId: "t",
    id: "b",
  };
  const [p] = summarize(
    [
      base,
      sent,
      { ...sent, date: 3, threadId: "u", id: "c" },
      { ...base, id: "d", date: 4, threadId: "w" },
      { ...base, labels: ["SPAM"] },
    ],
    [],
    base.to,
    [
      { kind: "opportunity", source: "a", title: "Call", state: "review" },
      {
        kind: "opportunity",
        source: "d",
        title: "Canceled event",
        state: "cancelled",
      },
    ],
  );
  expect(p).toMatchObject({
    email: "staff@example.org",
    activity: "Repeated two-way contact",
    lastSentWithoutReply: { date: 3, id: "c" },
    opportunities: ["Call"],
    awaiting: 2,
  });
  expect(p.recent.map((r) => r.outgoing)).toEqual([false, true, true, false]);
});
it("normalizes tags, limits notes and rejects arbitrary workflow fields", () => {
  const base = {
    email: "a@example.org",
    name: "A",
    relationship: "",
    organization: "",
    preference: "",
    vip: true,
    review: false,
  };
  expect(
    profile.parse({ ...base, groups: ["School", " school ", "Club"] }).groups,
  ).toEqual(["school", "club"]);
  for (const bad of [
    { groups: ["one,two"] },
    { groups: Array(13).fill("a") },
    { notes: "x".repeat(2001) },
    { autoReply: true },
  ])
    expect(profile.safeParse({ ...base, ...bad }).success).toBe(false);
});
