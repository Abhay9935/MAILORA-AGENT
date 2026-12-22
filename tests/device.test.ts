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
