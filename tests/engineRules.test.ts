import { expect, it } from "vitest";
import { plan, type Item, ruleSchema } from "../apps/api/enginePolicy";
const m = {
  id: "e",
  from: "Office <office@example.org>",
  to: "me@example.org",
  subject: "March",
  body: "class notes",
  date: 1000,
  labels: ["INBOX", "IMPORTANT"],
  attachments: [{ filename: "notes.pdf" }],
};
const rule: Item = {
  id: "id",
  kind: "rule",
  title: "*",
  detail: "Read",
  state: "active",
  due: null,
  created: 1,
  rule: {
    sender: "office@example.org",
    recipient: "me@example.org",
    mode: "Exam",
    contains: "notes",
    important: true,
    attachments: true,
    after: 400,
    before: 2000,
    hours: 3,
    tag: "Study",
    approval: true,
  },
};
it("requires every condition, limits actions and respects explicit review", () => {
  const run = (msg: typeof m) => plan(msg, [rule], "Autonomous", 2000, "Exam");
  expect(run(m).item).toMatchObject({
    title: "Read",
    state: "review",
    tag: "Study",
    due: 10801000,
  });
  for (const patch of [
    { labels: [] },
    { from: "else@example.org" },
    { to: "" },
    { attachments: [] },
    { body: "" },
    { date: 2000 },
  ])
    expect(run({ ...m, ...patch }).item).toBeUndefined();
  expect(plan(m, [rule], "Autonomous").item).toBeUndefined();
  expect(ruleSchema.safeParse({ send: true }).success).toBe(false);
  expect(ruleSchema.safeParse({ after: 3, before: 1 }).success).toBe(false);
});
it("risky evidence overrides an otherwise autonomous rule", () => {
  const routine = { ...rule, rule: { tag: "Study" } };
  for (const patch of [
    { replyTo: "different@example.org" },
    { attachments: [{ filename: "notes.pdf.exe" }] },
    { body: "Verification code" },
  ]) {
    expect(
      plan({ ...m, ...patch }, [routine], "Autonomous").item,
    ).toMatchObject({ state: "review", risk: "sensitive" });
  }
  expect(plan(m, [routine], "Shadow").item).toBeUndefined();
  expect(plan(m, [routine], "Autonomous").item?.state).toBe("active");
});
it("escalates unclassified VIP mail and enforces contact review over automatic actions", () => {
  const vip = { vip: true, review: true };
  expect(plan(m, [], "Autonomous", 2000, "Personal", vip).item).toMatchObject({
    state: "review",
    vip: true,
  });
  expect(
    plan(m, [{ ...rule, rule: {} }], "Autonomous", 2000, "Personal", vip).item
      ?.state,
  ).toBe("review");
  expect(plan(m, [], "Shadow", 2000, "Personal", vip).item).toBeUndefined();
});
