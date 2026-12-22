import type { ContactRecord } from "../../api/relationships";
import { addresses } from "../MailUtils";
export type MailSummary = {
  body?: string;
  id: string;
  date: number;
  from: string;
  to: string;
  subject: string;
  labels: string[];
};
export type Person = {
  email: string;
  name: string;
  proposed: string;
  google: boolean;
  record?: ContactRecord;
  messages: MailSummary[];
  sent: number;
  received: number;
  days: number;
  score: number;
  reason: string;
};
const day = 86400000;
export function network(
  owner: string,
  mail: MailSummary[],
  saved: ContactRecord[],
  contacts: { name: string; email: string }[],
  now = Date.now(),
) {
  const people = new Map<string, Person>();
  function person(value: string) {
    const email = value.trim().toLowerCase();
    if (
      email === owner.toLowerCase() ||
      !email ||
      !addresses(email).includes(email)
    )
      return;
    if (!people.has(email))
      people.set(email, {
        email,
        name: email,
        proposed: "",
        google: false,
        messages: [],
        sent: 0,
        received: 0,
        days: Infinity,
        score: 0,
        reason: "",
      });
    return people.get(email)!;
  }
  for (const row of saved) {
    const p = person(row.email);
    if (p) p.record = row;
  }
  for (const row of contacts) {
    const p = person(row.email);
    if (p) {
      p.google = true;
      if (row.name && row.name !== row.email)
        p.proposed = row.name.slice(0, 120);
    }
  }
  const seen = new Set<string>();
  for (const m of [...mail].sort((a, b) => b.date - a.date)) {
    if (
      seen.has(m.id) ||
      !Number.isFinite(m.date) ||
      m.date <= 0 ||
      m.labels.some((l) => ["DRAFT", "SPAM", "TRASH"].includes(l))
    )
      continue;
    seen.add(m.id);
    const sent = m.labels.includes("SENT");
    const field = sent ? m.to : m.from;
    const keys = new Set(addresses(field || "").map((x) => x.toLowerCase()));
    for (const address of keys) {
      const p = person(address);
      if (!p) continue;
      if (!p.proposed && keys.size === 1) {
        const name = field
          .match(/^\s*"?([^"<>\r\n,]{1,120}?)"?\s*<[^<>]+>\s*$/)?.[1]
          ?.trim();
        if (name && !name.includes("@")) p.proposed = name;
      }
      p.messages.push(m);
      if (sent) p.sent++;
      else p.received++;
    }
  }
  for (const p of people.values()) {
    p.name = p.record?.profile?.name || p.proposed || p.email;
    if (!p.messages.length) continue;
    p.days = Math.max(0, Math.floor((now - p.messages[0].date) / day));
    const mutual = p.sent > 0 && p.received > 0;
    p.score =
      Math.min(40, p.messages.length * 5) +
      Math.max(0, 40 - Math.floor((p.days * 40) / 90)) +
      (mutual ? 20 : 0);
    if (
      !mutual ||
      /no[._-]?reply|notifications?|mailer-daemon|newsletter|do[._-]?not[._-]?reply/i.test(
        p.email,
      ) ||
      p.messages.some((m) => m.labels.includes("CATEGORY_PROMOTIONS"))
    )
      continue;
    if (p.days >= 14)
      p.reason =
        "You exchanged mail " + p.days + " days ago. Consider checking in.";
    else if (
      p.days >= 3 &&
      !p.messages[0].labels.includes("SENT") &&
      p.messages[0].subject.includes("?")
    )
      p.reason =
        "Their latest subject includes a question. Check whether it needs a reply.";
  }
  return [...people.values()].sort(
    (a, b) =>
      b.score - a.score || a.days - b.days || a.name.localeCompare(b.name),
  );
}
