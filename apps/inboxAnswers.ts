// Extractive mode works without a language model. Quotes stay tied to the source.
// Keep older quoted requests out of current action and deadline suggestions.
export function currentText(text: string) {
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (
      /^\s*(?:on .{1,400} wrote:|--+\s*original message\s*--+|--\s*$)/i.test(
        line,
      )
    )
      break;
    if (!/^\s*>/.test(line)) lines.push(line);
  }
  return lines.join("\n").trim();
}
export type Evidence = {
  id: string;
  subject: string;
  from: string;
  date: string;
  excerpt: string;
  n: number;
};
const months =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const namedDate = new RegExp(
  String.raw`\b(?:(?:${months})\s+\d{1,2}|\d{1,2}\s+(?:${months}))\b`,
  "i",
);
const dates =
  /\b(deadlines?|due|before|no later than|end of day|\d{4}-\d{2}-\d{2}|by (?:the |next |this )?\w+day|today|tomorrow|tonight|eod|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|saturday|sunday|\d{1,2}[/-]\d{1,2}|\d{1,2}(?::\d\d)?\s?[ap]m)\b/i;
const tasks =
  /\b(please|could you|can you|would you|need you|action required|confirm|review|submit|complete|respond|request|approve|send|sign|follow up)\b|\?$/i;
const skip = new Set(
  "find the what when who which from about all unread summarize show please draft reply response messages message email emails latest inbox recent received this should need respond action summary follow next tasks with for and did have any are that tell write give does must answer required can you which needs mine was how newest last one create help suggest".split(
    " ",
  ),
);
export function questionTerms(question: string) {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])]
    .filter((w) => !skip.has(w))
    .slice(0, 24);
}
export function intent(q: string) {
  return /\b(draft|write|suggest)\b.*\b(reply|response)\b/i.test(q)
    ? "draft"
    : /\b(deadlines?|due|when)\b/i.test(q)
      ? "dates"
      : /\b(action|tasks?|follow[- ]?up|to do|needs? (my )?(reply|attention))\b/i.test(
            q,
          )
        ? "tasks"
        : "summary";
}
export function signals(kind: ReturnType<typeof intent>, line: string) {
  return kind === "dates"
    ? dates.test(line) || namedDate.test(line)
    : kind === "tasks"
      ? tasks.test(line)
      : false;
}
export function keyLines(body: string, question: string, limit = 2) {
  const kind = intent(question),
    terms = questionTerms(question);
  return currentText(body)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 3 &&
        !/^(>|unsubscribe|view in browser|on .* wrote:)/i.test(s),
    )
    .slice(0, 150)
    .map((s, i) => ({
      s,
      i,
      weight:
        (signals(kind, s) ? 10 : 0) +
        terms.filter((w) => s.toLowerCase().includes(w)).length * 3 +
        Number(tasks.test(s)) +
        Number(signals("dates", s)) +
        Number(i === 0),
    }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i)
    .map(({ s }) => (s.length > 300 ? s.slice(0, 299) + "…" : s));
}
export function replyTemplate(subject: string, body: string, tone: string) {
  const topic = subject
    .replace(/^(?:(?:re|fwd):\s*)+/i, "")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 90);
  const greeting = tone === "Formal" ? "Hello," : "Hi,";
  const thanks =
    "Thanks for your message" + (topic ? " about “" + topic + "”" : "") + ".";
  const request = currentText(body);
  const timed = /\b(?:\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?|\d{1,2}:\d{2})\b/i.test(
    request,
  );
  const zone = /\b(?:UTC|GMT|IST|PST|PDT|EST|EDT|CET|CEST|BST|ET|PT)\b/.test(
    request,
  );
  const follow = /\b(meet|meeting|schedule|appointment)\b/i.test(
    subject + " " + request,
  )
    ? timed
      ? zone
        ? "I haven’t confirmed my availability yet."
        : "Which time zone should I use for the proposed time?"
      : "Could you suggest a time and time zone?"
    : tasks.test(request)
      ? "I need to check a few details before I can answer."
      : "I’ve received the information.";
  return (
    greeting +
    "\n\n" +
    thanks +
    (tone === "Brief" ? "" : " " + follow) +
    "\n\n" +
    (tone === "Formal" ? "Kind regards," : "Best,")
  );
}
export function extractAnswer(q: string, items: Evidence[]) {
  if (!items.length)
    return "No matching messages. Try a different term or a Gmail search.";
  const kind = intent(q);
  if (kind === "draft")
    return replyTemplate(items[0].subject, items[0].excerpt, "Friendly");
  const lines = items
    .map((e) => {
      const excerpts = keyLines(e.excerpt, q).filter(
        (s) => kind === "summary" || signals(kind, s),
      );
      if (!excerpts.length && !signals(kind, e.subject) && kind !== "summary")
        return "";
      return "[" + e.n + "] " + e.subject + "\n" + excerpts.join(" ");
    })
    .filter(Boolean);
  if (!lines.length)
    return (
      "No clear " +
      (kind === "dates" ? "date" : "request") +
      " in the matched excerpts. Check the original messages."
    );
  return lines.join("\n\n");
}
