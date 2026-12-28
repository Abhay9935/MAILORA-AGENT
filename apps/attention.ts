import {
  danger,
  dateSignal,
  facts,
  injection,
  money,
  type Source,
} from "./decision";
import {
  currentText,
  topicTerms,
  wordPositions,
  type Evidence,
} from "./inboxAnswers";
import type { Item } from "./api/enginePolicy";
type Mail = Source & { threadId?: string; to?: string };
type Signals = {
  weight: number;
  reasons: string[];
  bulk: boolean;
  promise?: string;
  ask?: string;
  date?: string;
};
const cache = new WeakMap<Mail, Signals>();
export function signalsFor(m: Mail) {
  const known = cache.get(m);
  if (known) return known;
  const text = m.subject + "\n" + (m.body || "").slice(0, 5000);
  const active = currentText(text);
  const rows = facts(active),
    reasons: string[] = [];
  const bulk =
    m.labels.some((x) =>
      ["CATEGORY_PROMOTIONS", "CATEGORY_FORUMS"].includes(x),
    ) || /newsletter|unsubscribe|mailing list/i.test(active);
  const ask = rows.find(
    (x) => x.tags.includes("Question") || x.tags.includes("Request"),
  )?.quote;
  const promise = rows.find((x) => x.tags.includes("Promise"))?.quote;
  const date = rows.find((x) => x.tags.includes("Date"))?.quote;
  if (danger.test(text)) reasons.push("Sensitive wording");
  if (money.test(active)) reasons.push("Amount mentioned");
  if (date || /\b(?:deadlines?|due)\b/i.test(active))
    reasons.push("Date or deadline mentioned");
  if (injection.test(text)) reasons.push("Check suspicious instructions");
  const risk =
    (reasons.length > 0 && !bulk) ||
    /payment due|invoice due|pay by|security|password|login|sign.in|otp|due today|deadline today|by today/i.test(
      text,
    );
  if (ask) reasons.push("Question or request");
  if (promise) reasons.push("Possible promise");
  if (m.labels.includes("IMPORTANT")) reasons.push("Marked important in Gmail");
  if (m.labels.includes("STARRED")) reasons.push("Starred");
  if (bulk) reasons.unshift("Bulk / newsletter");
  const quiet = routineNotice(m);
  const value = {
    reasons: quiet ? [] : reasons,
    ask,
    promise,
    bulk,
    date,
    weight: quiet ? -10 : risk ? 100 : bulk ? -10 : reasons.length,
  };
  cache.set(m, value);
  return value;
}
export const link = (id: string) =>
  "#Smart%20Inbox?message=" + encodeURIComponent(id);
export function routineNotice(m: Mail) {
  if (
    m.labels.includes("STARRED") ||
    injection.test(m.body || "") ||
    injection.test(m.subject)
  )
    return false;
  const text = m.subject + "\n" + currentText((m.body || "").slice(0, 2000));
  if (
    /security alert|suspicious activity|account compromised|reset your password|new sign.in|unusual activity|password reset|unauthori[sz]ed|action required|payment due|invoice due|deadline today|verification code/i.test(
      text,
    )
  )
    return false;
  return (
    /you shared some .*account data with|you used sign in with google|we found \d+ opportunities for you/i.test(
      text,
    ) ||
    (/^(?:.*<)?(?:no[._-]?reply|notifications?)@/i.test(m.from) &&
      /confirmation|digest|newsletter|receipt/i.test(m.subject))
  );
}
export function dayPlan(
  mail: Mail[],
  tasks: Item[],
  stops: { source: string; subject: string; at: number; reason: string }[],
  now = Date.now(),
) {
  const current = new Map<string, Mail>();
  for (const m of mail) {
    if (m.labels.some((x) => ["TRASH", "SPAM", "DRAFT"].includes(x))) continue;
    const key = m.threadId || m.id;
    if ((current.get(key)?.date ?? -1) < m.date) current.set(key, m);
  }
  const focus: Array<{
    title: string;
    badge: string;
    detail: string;
    href: string;
    weight: number;
  }> = [];
  for (const s of stops)
    if (s.at >= now - 86400000 && s.reason.startsWith("Stopped"))
      focus.push({
        title: s.subject,
        badge: "Automation stopped",
        detail: s.reason,
        href: link(s.source),
        weight: 150,
      });
  for (const t of tasks)
    if (
      t.kind === "task" &&
      t.state === "active" &&
      (t.replyThread || (t.due && t.due <= now + 86400000))
    ) {
      focus.push({
        title: t.title,
        badge:
          t.due && t.due < now
            ? "Overdue"
            : t.due && t.due <= now + 86400000
              ? "Due soon"
              : "Follow up",
        detail:
          (t.replyThread ? "Awaiting reply · " : "") +
          (t.due ? new Date(t.due).toLocaleString() : "Check task"),
        href: t.source
          ? link(t.source)
          : "#Tasks?item=" + encodeURIComponent(t.id),
        weight: t.due && t.due <= now + 86400000 ? 120 : 15,
      });
    }
  for (const m of current.values()) {
    if (!m.labels.includes("INBOX") || m.labels.includes("SENT")) continue;
    const sig = signalsFor(m);
    if (routineNotice(m) || sig.weight < 1 || (sig.bulk && sig.weight < 100))
      continue;
    const alert =
        /security alert|suspicious activity|action required|payment due|invoice due/i.test(
          m.subject,
        ),
      reply = sig.ask && !sig.bulk;
    focus.push({
      title: m.subject,
      badge: alert ? "Alert" : reply ? "Reply requested" : "Review",
      detail: m.from,
      href: link(m.id),
      weight: alert ? 110 : reply ? 105 : sig.weight,
    });
  }
  const seen = new Set<string>();
  return focus
    .sort((a, b) => b.weight - a.weight)
    .filter((x) => !seen.has(x.href) && seen.add(x.href))
    .slice(0, 5);
}
export function answerFrom(q: string, items: Evidence[], pick?: number) {
  if (!items.length)
    return "No matching messages. Try a Gmail filter or another name.";
  const amount = /\b(?:amount|price|cost|how much|total|invoice)\b/i.test(q),
    date = /\b(?:dates?|deadlines?|when|due)\b/i.test(q);
  const terms = topicTerms(q);
  const matches = items
    .flatMap((e) => {
      const corpus = wordPositions([e.from, e.subject, e.excerpt].join(" "));
      if (!terms.every((t) => corpus.has(t))) return [];
      const rows = facts(e.excerpt + "\n" + e.subject).filter(
        (x) => !x.tags.includes("Untrusted instruction"),
      );
      const suitable = rows.filter((x) =>
        amount
          ? money.test(x.quote)
          : date
            ? dateSignal.test(x.quote)
            : /pending|owe|action|needs my attention/i.test(q)
              ? x.tags.some((k) =>
                  ["Promise", "Request", "Question", "Blocker"].includes(k),
                )
              : true,
      );
      const row =
        suitable.find((x) => {
          const words = wordPositions(x.quote);
          return terms.some((t) => words.has(t));
        }) || suitable[0];
      return row ? [{ e, quote: row.quote }] : [];
    })
    .sort((a, b) => Date.parse(b.e.date) - Date.parse(a.e.date));
  if (!matches.length)
    return "Not confirmed in the matched mail. Check the closest sources below.";
  const quotes = new Set<string>();
  const distinct = matches.filter(({ quote }) => {
    if (quotes.has(quote)) return false;
    quotes.add(quote);
    return true;
  });
  const different = distinct.length > 1;
  const top = different
    ? matches[0]
    : matches.find((x) => x.e.n === pick) || matches[0];
  const cite = (x: typeof top) =>
    "“" +
    x.quote.slice(0, 300) +
    (x.quote.length > 300 ? "…" : "") +
    "” [" +
    x.e.n +
    "]";
  return (
    (different ? "Latest match · " : "") +
    cite(top) +
    (different
      ? "\nPossible conflict or update. Compare earlier wording.\n" +
        distinct.slice(1).map(cite).join("\n")
      : "")
  );
}

// Corrections adjust ordinary mail without promoting newsletters above urgent mail.
export function inboxRank(
  weight: number,
  habit?: { count: number; preference?: "higher" | "lower" },
) {
  const adjustment =
    habit?.preference === "higher" ? 6 : habit?.preference === "lower" ? -6 : 0;
  return (
    weight +
    (weight >= 100 || weight < 0 ? adjustment / 100 : adjustment) +
    (habit?.count || 0) / 1000
  );
}
