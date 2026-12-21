import { Hono } from "hono";
import { z } from "zod";
import { addressKey, mailbox, personPolicy } from "./people";
import { categoryOf } from "./enginePolicy";
import {
  audit,
  get,
  put,
  list,
  del,
  type ContextEnv,
  type Env,
} from "./shared";
import { modify } from "./google";
const input = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  mode: z.enum(["default", "keep", "mute", "archive", "block"]),
});
type Rule = z.infer<typeof input> & { since: number };
type Mail = Parameters<typeof categoryOf>[0] & {
  unsubscribe?: string;
  historical?: boolean;
};
export function unsubscribeAddress(value: string, sender: string) {
  if (/[\r\n]/.test(value)) return;
  const address = value
    .match(/(?:^|,\s*)<mailto:([^?<>]+)(?:\?subject=unsubscribe)?>/i)?.[1]
    ?.toLowerCase();
  if (
    address &&
    z.email().safeParse(address).success &&
    address.split("@")[1] === sender.split("@")[1]
  )
    return address;
}
function marketing(m: Mail) {
  return (
    m.labels.includes("CATEGORY_PROMOTIONS") ||
    !!m.unsubscribe ||
    categoryOf(m) === "subscription"
  );
}
export function subscriptions(rows: Mail[], rules: Rule[], now = Date.now()) {
  const groups = new Map<
    string,
    {
      email: string;
      mode: Rule["mode"];
      recent: number;
      count: number;
      unread: number;
      last: number;
      recipient?: string;
      ids: string[];
    }
  >();
  for (const r of rules)
    groups.set(r.email, {
      email: r.email,
      mode: r.mode,
      recent: 0,
      count: 0,
      unread: 0,
      last: 0,
      ids: [],
    });
  for (const m of [...rows].sort((a, b) => b.date - a.date)) {
    const email = mailbox(m.from || "");
    if (
      !email ||
      m.labels.some((l) => ["SPAM", "TRASH", "DRAFT", "SENT"].includes(l)) ||
      !marketing(m)
    )
      continue;
    const g = groups.get(email) ?? {
      email,
      mode: "default" as const,
      recent: 0,
      count: 0,
      unread: 0,
      last: 0,
      ids: [] as string[],
      recipient: undefined as string | undefined,
    };
    g.count++;
    if (m.date >= now - 30 * 86400000) g.recent++;
    if (m.labels.includes("UNREAD")) g.unread++;
    if (!g.last) {
      g.last = m.date;
      if (categoryOf(m) !== "sensitive")
        g.recipient = unsubscribeAddress(m.unsubscribe || "", email);
    }
    if (m.labels.includes("INBOX") && categoryOf(m) === "subscription")
      g.ids.push(m.id);
    groups.set(email, g);
  }
  return [...groups.values()].sort(
    (a, b) => b.recent - a.recent || b.last - a.last,
  );
}
export function eligible(m: Mail, rule: Rule) {
  return (
    rule.mode === "archive" &&
    m.date > rule.since &&
    m.historical === false &&
    mailbox(m.from || "") === rule.email &&
    !!m.unsubscribe &&
    m.labels.includes("INBOX") &&
    !m.labels.some((l) =>
      ["SENT", "DRAFT", "IMPORTANT", "STARRED", "SPAM", "TRASH"].includes(l),
    ) &&
    categoryOf(m) === "subscription" &&
    !m.attachments?.length
  );
}
export async function archiveSubscriptions(env: Env) {
  const rules = await list<Rule>(env, "subscriptions", 200);
  if (!rules.some((r) => r.mode === "archive")) return;
  const messages = await list<Mail>(env, "messages", 100);
  const picked = messages
    .filter((m) => rules.some((r) => eligible(m, r)))
    .slice(0, 3);
  for (const m of picked) {
    const p = await personPolicy(env, { from: m.from! });
    if (p.vip || p.review) continue;
    const rule = await get<Rule>(
      env,
      "subscriptions",
      await addressKey(mailbox(m.from!)!),
    );
    if (!rule || !eligible(m, rule)) continue;
    const s = await get(env, "settings", "main");
    if (s?.paused || s?.mode !== "Autonomous") return;
    await modify(env, { ids: [m.id], remove: ["INBOX"] });
    await audit(env, "Newsletter archived", m.id);
  }
}
const app = new Hono<ContextEnv>();
app.get("/subscriptions", async (c) =>
  c.json(
    subscriptions(
      await list(c.env, "messages", 200),
      await list(c.env, "subscriptions", 200),
    ),
  ),
);
app.post("/subscriptions", async (c) => {
  const r = input.parse(await c.req.json());
  const id = await addressKey(r.email);
  if (r.mode === "default") await del(c.env, "subscriptions", id);
  else await put(c.env, "subscriptions", id, { ...r, since: Date.now() });
  await audit(c.env, "Subscription rule", r.mode);
  return c.json({ ok: true });
});
export default app;
