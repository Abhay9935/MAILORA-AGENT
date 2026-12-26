import { it, expect, vi, afterEach } from "vitest";
import { generate } from "../apps/web/device";
import { compact } from "../apps/mailText";
import { readBody, encode } from "../apps/api/googleMime";
afterEach(() => vi.unstubAllGlobals());
it("strips hidden HTML, separates paragraphs and preserves destinations", () => {
  const html =
    '<style>tracking</style><p>News &amp; notes</p><div><a href="https://example.org/a">More</a></div><script>hidden()</script>';
  const { body } = readBody({
    mimeType: "text/html",
    body: { data: encode(html) },
  });
  expect(body).toContain("News & notes\n");
  expect(body).toContain("More <https://example.org/a>");
  expect(body).not.toMatch(/hidden|tracking/);
  expect(compact("<!-- notes -->Accept:https://example.org/a?token=abc")).toBe(
    "Accept: example.org",
  );
});
it("uses the available local model, closes it and falls back on failure", async () => {
  const destroy = vi.fn(),
    prompt = vi
      .fn()
      .mockResolvedValueOnce("Draft")
      .mockRejectedValueOnce(Error());
  vi.stubGlobal("LanguageModel", {
    availability: async () => "available",
    create: async () => ({ destroy, prompt }),
  });
  expect(await generate("Write", {})).toBe("Draft");
  expect(await generate("Write", {})).toBeNull();
  expect(destroy).toHaveBeenCalledTimes(2);
});

import { extractAnswer, keyLines } from "../apps/inboxAnswers";
import { retrieve } from "../apps/api/aiPolicy";
it("finds deadlines and tasks with citations without requiring a browser model", () => {
  const mail = {
    id: "1",
    from: "Sam",
    labels: ["INBOX"],
    subject: "Report",
    date: 1,
    body:
      "Good morning. ".repeat(50) + "Please send the slides by Friday. Thanks.",
  };
  const dates = retrieve("Show deadlines", [mail]);
  expect(extractAnswer("Show deadlines", dates)).toContain(
    "[1] Report\nPlease send the slides by Friday.",
  );
  expect(keyLines(mail.body, "What needs my attention?", 1)).toEqual([
    "Please send the slides by Friday.",
  ]);
  expect(extractAnswer("Draft a reply", dates)).toContain("Report");
  expect(extractAnswer("Show deadlines", [])).toContain("No matching");
});
import { inferStyle, wrapReply, defaults } from "../apps/replyStyle";
it("suggests only style patterns, and keeps the configured sender and greeting", () => {
  const hint = inferStyle([
    "Dear Anna,\nWelcome!\nRegards,\nAlice",
    "Dear Bob,\nOkay.\nRegards,\nAlice",
    "Thanks",
  ]);
  expect(hint).toEqual({
    count: 3,
    greeting: "Dear",
    closing: "Regards",
    tone: "Formal",
  });
  expect(
    wrapReply(
      "Hi,\n\nThanks for the update.\n\nBest,",
      { ...defaults, ...hint, name: "Lee" },
      "Robin Doe <r@example.org>",
    ),
  ).toBe("Dear Robin,\n\nThanks for the update.\n\nRegards,\nLee");
});

it("ranks embedding matches by similarity and keeps private price limits out of counteroffers", async () => {
  const { similarity } = await import("../apps/web/localModels");
  expect(similarity([1, 0], [3, 0])).toBe(1);
  expect(similarity([1, 0], [0, 1])).toBe(0);
  const { counterOffer } = await import("../apps/web/Negotiation");
  expect(() => counterOffer(true, 500, 400, 350, "INR")).toThrow();
  const draft = counterOffer(false, 1000, 800, 1200, "INR");
  expect(draft.body).toContain("800.00");
  expect(draft.body).not.toContain("1000");
});

it("keeps old deadlines out of the current message and filters starred mail", () => {
  const m = {
    id: "a",
    subject: "Launch",
    body: "Meet on 15 May.\n> Please call by Friday.\nOn Sunday Joan wrote:\nThe old deadline was Tuesday.",
    labels: ["STARRED"],
    from: "Jo",
    date: 1,
  };
  const matches = retrieve("Show starred deadlines", [
    m,
    { ...m, id: "b", labels: [] },
  ]);
  expect(matches).toHaveLength(1);
  expect(extractAnswer("Show deadlines", matches)).toContain("15 May");
  expect(matches[0].excerpt).not.toMatch(/Friday|Tuesday/);
});

import { answerFrom, signalsFor } from "../apps/attention";
import { currentText, mentionsName, eligibleMail } from "../apps/inboxAnswers";
import { plan, safeDraft } from "../apps/draftChecks";

it("ignores forwarded deadlines, language and signoffs in current replies", () => {
  const body =
    "Can you review the brief?\n---------- Forwarded message ---------\nDear Alex,\nकल deadline Friday.\nSincerely,";
  const m = {
    id: "one",
    from: "Sam <sam@example.org>",
    subject: "Brief",
    date: 1,
    labels: ["INBOX"],
    body,
  };
  expect(currentText(body)).toBe("Can you review the brief?");
  expect(signalsFor(m).reasons).not.toContain("Date or deadline mentioned");
  expect(safeDraft(plan([m], m), defaults, m.from)).toContain("Hi Sam,");
  expect(inferStyle([body, body]).closing).toBe("");
});
it("centres evidence on the requested deadline even after earlier dates", () => {
  const messages = retrieve("When is the launch due?", [
    {
      id: "1",
      date: 1,
      from: "Lee",
      labels: ["INBOX"],
      subject: "Updates",
      body:
        "Sales meet Monday. " +
        "Other details. ".repeat(70) +
        "Launch is due Friday.",
    },
  ]);
  expect(answerFrom("When is the launch due?", messages)).toContain(
    "Launch is due Friday.",
  );
});
it("keeps names and labels separate in semantic search and private notes", () => {
  expect(mentionsName("Anything pending for Joanne?", "Ann")).toBe(false);
  expect(mentionsName("What is pending for Riya Sharma?", "Riya Sharma")).toBe(
    true,
  );
  expect(mentionsName("pending", "")).toBe(false);
  expect(
    eligibleMail("Summarize unread", ["INBOX", "DRAFT", "UNREAD"], "Sam"),
  ).toBe(false);
  expect(eligibleMail("Show starred deadlines", ["INBOX"], "Sam")).toBe(false);
  expect(eligibleMail("Draft a reply", ["INBOX", "SENT"], "Sam")).toBe(false);
  expect(eligibleMail("Summarize unread", ["INBOX", "UNREAD"], "Sam")).toBe(
    true,
  );
});
it("does not mistake update for a date request or repeat the same quote", () => {
  const e = {
    id: "1",
    n: 1,
    from: "Riya",
    date: "2026-01-03",
    subject: "Team update",
    excerpt: "The update is ready.",
  };
  expect(answerFrom("What is the update?", [e])).toContain(
    "The update is ready.",
  );
  const result = answerFrom("When?", [
    e,
    { ...e, n: 2, excerpt: "Due Friday." },
    { ...e, n: 3, excerpt: "Due Monday." },
    { ...e, n: 4, excerpt: "Due Monday." },
  ]);
  expect(result.match(/Due Monday/g)).toHaveLength(1);
});
