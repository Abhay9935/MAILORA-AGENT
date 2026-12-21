import { Hono } from "hono";
import { z } from "zod";
import {
  get,
  put,
  del,
  list,
  audit,
  type Env,
  type ContextEnv,
} from "./shared";
const email = z.email().max(254).toLowerCase();
export const profile = z.strictObject({
  email,
  name: z.string().trim().max(100),
  organization: z.string().trim().max(120),
  relationship: z.string().trim().max(80),
  preference: z.string().trim().max(500),
  vip: z.boolean(),
  review: z.boolean(),
});
export type Profile = z.infer<typeof profile>;
type Message = {
  id: string;
  date: number;
  labels: string[];
  from: string;
  to: string;
  subject: string;
  threadId: string;
  unsubscribe?: string;
};
export function mailbox(value: string) {
  const raw = value.trim();
  const parsed = email.safeParse(
    raw.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] ?? raw,
  );
  return parsed.success ? parsed.data : null;
}
export async function addressKey(value: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function personPolicy(env: Env, message: { from: string }) {
  const addr = mailbox(message.from || "");
  const saved = addr
    ? await get<Profile>(env, "people", await addressKey(addr))
    : null;
  return { vip: saved?.vip ?? false, review: saved?.review ?? false };
}
export function summarize(
  messages: Message[],
  profiles: Profile[],
  owner: string,
  items: { kind: string; state: string; title: string; source?: string }[],
) {
  const contacts = new Map<string, ReturnType<typeof empty>>();
  function empty(address: string) {
    return {
      email: address,
      saved: profiles.find((p) => p.email === address),
      received: 0,
      sent: 0,
      unread: 0,
      first: 0,
      last: 0,
      threads: new Map<string, boolean>(),
      recent: [] as { id: string; date: number; subject: string }[],
      commitments: [] as string[],
    };
  }
  for (const p of profiles) contacts.set(p.email, empty(p.email));
  const pending = items.filter(
    (x) => x.kind === "commitment" && ["active", "review"].includes(x.state),
  );
  for (const m of [...messages].sort((a, b) => b.date - a.date)) {
    if (m.labels.some((x) => ["DRAFT", "TRASH", "SPAM"].includes(x))) continue;
    const outgoing = m.labels.includes("SENT");
    const addr = mailbox(outgoing ? m.to : m.from);
    if (!addr || addr === owner.toLowerCase()) continue;
    const row = contacts.get(addr) ?? empty(addr);
    row[outgoing ? "sent" : "received"]++;
    if (!outgoing && m.labels.includes("UNREAD")) row.unread++;
    row.first = m.date;
    row.last ||= m.date;
    if (!row.threads.has(m.threadId)) row.threads.set(m.threadId, outgoing);
    if (row.recent.length < 5)
      row.recent.push({ id: m.id, date: m.date, subject: m.subject });
    for (const i of pending)
      if (i.source === m.id) row.commitments.push(i.title);
    contacts.set(addr, row);
  }
  return Array.from(contacts.values(), ({ threads, ...row }) => ({
    ...row,
    awaiting: [...threads.values()].filter(Boolean).length,
    threads: threads.size,
  })).sort(
    (a, b) =>
      Number(!!b.saved?.vip) - Number(!!a.saved?.vip) || b.last - a.last,
  );
}
export type Person = ReturnType<typeof summarize>[number];
const app = new Hono<ContextEnv>();
app.get("/people", async (c) => {
  const [messages, profiles, items] = await Promise.all([
    list<Message>(c.env, "messages", 200),
    list<Profile>(c.env, "people", 300),
    list(c.env, "items", 200),
  ]);
  return c.json(summarize(messages, profiles, c.env.OWNER_EMAIL || "", items));
});
app.post("/people", async (c) => {
  const body = z
    .union([profile, z.strictObject({ email, remove: z.literal(true) })])
    .parse(await c.req.json());
  const key = await addressKey(body.email);
  if ("remove" in body) await del(c.env, "people", key);
  else {
    if (
      !(await get(c.env, "people", key)) &&
      (await list(c.env, "people", 300)).length >= 300
    )
      return c.json({ error: "Limit of 300 saved contacts reached" }, 409);
    await put(c.env, "people", key, body);
  }
  await audit(
    c.env,
    "Contact",
    "remove" in body ? "Profile deleted" : "Profile updated",
  );
  return c.json({ ok: true });
});
export default app;
