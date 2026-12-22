import { money, injection, danger } from "../decision";
import { classify } from "./enginePolicy";
import { get, type Env } from "./shared";
import { preset, prioritize, type Profile } from "./modes";
export type Incoming = {
  id: string;
  date: number;
  from: string;
  direct?: string;
  subject: string;
  body: string;
  labels: string[];
  historical: boolean;
  attachments?: unknown[];
};
export const notification =
  /no[-_.]?repl|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|notif|alerts?|automated|noreponse|bounce|newsletter|updates?@|robot@|auto[-_.]?reply/i;
export function canonical(email: string) {
  const [user, domain] = email.toLowerCase().split("@");
  return /^(gmail|googlemail)\.com$/.test(domain)
    ? user.split("+")[0].replaceAll(".", "") + "@gmail.com"
    : user.split("+")[0] + "@" + domain;
}
export function exclude(m: Incoming, owner: string, addresses: string[]) {
  if (
    !m.direct ||
    notification.test(m.direct) ||
    canonical(m.direct) === canonical(owner) ||
    !addresses.includes(m.direct)
  )
    return "Excluded · sender, address, authentication or loop check failed";
  if (
    m.historical ||
    !m.labels.includes("INBOX") ||
    !m.labels.includes("UNREAD") ||
    m.labels.some((l) =>
      /^(SPAM|TRASH|DRAFT|SENT|CATEGORY_(PROMOTIONS|UPDATES|SOCIAL|FORUMS))$/.test(
        l,
      ),
    )
  )
    return "Excluded · historical, read, bulk or outside inbox";
  const text = m.subject + " " + m.body;
  if (
    /out of (?:the )?office|vacation reply|automatic (?:response|reply)|auto.?reply|newsletter|unsubscribe|mailing list|bulk mail|notification|mail delivery|do not reply|no.reply|delivery status|automated (?:message|response)/i.test(
      text,
    )
  )
    return "Excluded · possible bulk mail or automatic reply";
  if (
    !m.body.trim() ||
    m.attachments?.length ||
    m.body.length >= 50000 ||
    classify(m.subject, m.body) === "sensitive" ||
    [
      money,
      danger,
      injection,
      /money|price|billing|overdue|remit|past due|court|lawyer|dismissal|disciplin|complain|frustrat|outrag|disgust|pissed|rage|rude|worst|idiot|damn|angry|mad at|angrier|infuriat|one.time|2fa|pin code|!!!/i,
    ].some((r) => r.test(text))
  )
    return "Stopped · sensitive or incomplete message. Review it yourself.";
  return "";
}
export async function quiet(env: Env) {
  const name =
    (await get<Profile["name"]>(env, "modes", "active")) || "Personal";
  return prioritize(
    (await get<Profile>(env, "modes", name)) || preset(name),
    [],
  ).quiet;
}
export async function permitted(
  env: Env,
  id: string,
  mail: { to: string; body: string },
) {
  const rule = await get(env, "google", "away"),
    event = await get(env, "awayLog", id);
  return !!(
    rule?.version &&
    event?.rule === rule.version &&
    rule.until > Date.now() &&
    event.day === day(Date.now()) &&
    rule.text === mail.body &&
    rule.addresses.includes(mail.to) &&
    event.sender === mail.to &&
    !(await quiet(env))
  );
}
export const day = (now: number) => new Date(now).toISOString().slice(0, 10);
