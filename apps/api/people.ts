import { Hono } from "hono";
import { z } from "zod";
import {
  get,
  seal,
  open,
  list,
  audit,
  type Env,
  type ContextEnv,
} from "./shared";
const email = z.email().max(254).toLowerCase();
const revision = z.union([z.literal("legacy"), z.uuid()]);
export const profile = z.strictObject({
  email,
  name: z.string().trim().max(100),
  organization: z.string().trim().max(120),
  relationship: z.string().trim().max(80),
  preference: z.string().trim().max(500),
  notes: z.string().trim().max(2000).optional(),
  groups: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(40)
        .regex(/^[^,\r\n]+$/),
    )
    .max(12)
    .transform((tags) =>
      Array.from(new Set(tags.map((tag) => tag.toLowerCase()))),
    )
    .optional(),
  version: revision.optional(),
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
  const byEmail = new Map(profiles.map((p) => [p.email, p]));
  const contacts = new Map<string, ReturnType<typeof empty>>();
  function empty(address: string) {
    return {
      email: address,
      saved: byEmail.get(address),
      received: 0,
      sent: 0,
      unread: 0,
      first: 0,
      last: 0,
      threads: new Map<
        string,
        { outgoing: boolean; date: number; id: string }
      >(),
      recent: [] as {
        id: string;
        date: number;
        subject: string;
        outgoing: boolean;
      }[],
      commitments: [] as string[],
      opportunities: [] as string[],
    };
  }
  for (const p of profiles) contacts.set(p.email, empty(p.email));
  const pending = items.filter(
    (x) =>
      ["commitment", "opportunity"].includes(x.kind) &&
      ["active", "review"].includes(x.state),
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
    const thread = m.threadId || m.id;
    if (!row.threads.has(thread))
      row.threads.set(thread, { outgoing, date: m.date, id: m.id });
    if (row.recent.length < 5)
      row.recent.push({ id: m.id, date: m.date, subject: m.subject, outgoing });
    for (const i of pending)
      if (i.source === m.id)
        (i.kind === "commitment" ? row.commitments : row.opportunities).push(
          i.title,
        );
    contacts.set(addr, row);
  }
  return Array.from(contacts.values(), ({ threads, ...row }) => ({
    ...row,
    awaiting: [...threads.values()].filter((t) => t.outgoing).length,
    lastSentWithoutReply: [...threads.values()].find((t) => t.outgoing),
    activity: !threads.size
      ? "No cached conversations"
      : row.sent && row.received
        ? threads.size >= 3
          ? "Repeated two-way contact"
          : "Two-way contact"
        : row.sent
          ? "Sent mail only"
          : "Received mail only",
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
  const current = profiles.map((p) => ({
    ...p,
    version: p.version ?? "legacy",
  }));
  return c.json(summarize(messages, current, c.env.OWNER_EMAIL || "", items));
});
app.post("/people", async (c) => {
  const body = z
    .union([
      profile,
      z.strictObject({ email, remove: z.literal(true), version: revision }),
    ])
    .parse(await c.req.json());
  const key = await addressKey(body.email);
  const db = c.env.DB;
  const conflict = () =>
    c.json(
      {
        error:
          "Contact changed or already exists. Refresh and review the saved profile.",
      },
      409,
    );
  // Create once. Recheck the limit and uniqueness inside the write, including
  // concurrent creations from other tabs. Do not merge policy flags.
  if (!("remove" in body) && !body.version) {
    const cipher = await seal(c.env, "people", key, {
      ...body,
      version: crypto.randomUUID(),
    });
    const inserted = await db
      .prepare(
        "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'people',?,?,? WHERE (SELECT COUNT(*) FROM records WHERE bucket='people') < 300 RETURNING id",
      )
      .bind(key, cipher, Date.now())
      .first();
    if (!inserted) {
      if (
        await db
          .prepare("SELECT id FROM records WHERE bucket='people' AND id=?")
          .bind(key)
          .first()
      )
        return conflict();
      return c.json({ error: "Limit of 300 saved contacts reached" }, 409);
    }
  } else {
    const previous = await db
      .prepare("SELECT value FROM records WHERE bucket='people' AND id=?")
      .bind(key)
      .first<string>("value");
    if (!previous) return conflict();
    const existing = await open<Profile>(c.env, "people", key, previous);
    if ((existing.version ?? "legacy") !== body.version) return conflict();
    const change =
      "remove" in body
        ? db
            .prepare(
              "DELETE FROM records WHERE bucket='people' AND id=? AND value=? RETURNING id",
            )
            .bind(key, previous)
        : db
            .prepare(
              "UPDATE records SET value=?,at=? WHERE bucket='people' AND id=? AND value=? RETURNING id",
            )
            .bind(
              await seal(c.env, "people", key, {
                ...existing,
                ...body,
                version: crypto.randomUUID(),
              }),
              Date.now(),
              key,
              previous,
            );
    if (!(await change.first())) return conflict();
  }
  await audit(
    c.env,
    "Contact",
    "remove" in body ? "Profile deleted" : "Profile updated",
  );
  return c.json({ ok: true });
});
export default app;
