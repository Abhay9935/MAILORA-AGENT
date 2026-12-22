import { it, expect } from "vitest";
import { network } from "../apps/web/relationships/model";
const now = Date.UTC(2026, 3, 1),
  day = 86400000;
const me = "me@example.org";
const base = {
  id: "1",
  date: now - 20 * day,
  from: "Ada Patel <Ada@example.org>",
  to: me,
  subject: "Hi",
  labels: ["INBOX"],
};
const sent = {
  ...base,
  id: "2",
  labels: ["SENT"],
  to: "ada@example.org, Ada@example.org, " + me,
  from: me,
};
it("scores distinct two-way messages and suggests a check-in without changing contacts", () => {
  const rows = network(
    me,
    [
      sent,
      base,
      base,
      ...["DRAFT", "SPAM", "TRASH"].map((id) => ({
        ...base,
        from: "excluded@example.org",
        id,
        labels: [id],
      })),
    ],
    [],
    [],
    now,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    email: "ada@example.org",
    name: "Ada Patel",
    days: 20,
    sent: 1,
    received: 1,
    score: 62,
  });
  expect(rows[0].reason).toContain("20 days");
  expect(rows[0].record).toBeUndefined();
  expect(network(me, [base], [], [], now)[0].reason).toBe("");
  expect(network(me, [base, sent], [], [], now + 100 * day)[0].score).toBe(30);
});
it("prefers reviewed details, merges Google duplicates and avoids automated follow-ups", () => {
  const email = "ada@example.org",
    profile = { name: "A. Patel", notes: "Private", organization: "Acme" };
  const [p] = network(
    me,
    [base, { ...sent, labels: ["SENT", "CATEGORY_PROMOTIONS"] }],
    [{ email, profile, version: "1" }],
    [
      { name: "Ada", email },
      { name: "Ada", email },
    ],
    now,
  );
  expect(p.name).toBe(profile.name);
  expect(p.reason).toBe("");
  expect(p.google).toBe(true);
  expect(
    network(
      me,
      [{ ...base, subject: "Free tomorrow?", date: now - 4 * day }, sent],
      [],
      [],
      now,
    )[0].reason,
  ).toContain("question");
});
