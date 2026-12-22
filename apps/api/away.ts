import { Hono } from "hono";
import { z } from "zod";
import { get, put, del, type ContextEnv, type Env } from "./shared";
import { header, type Part } from "./googleMime";
import { enqueueSend } from "./engineSend";
import { digest } from "./workspaces";
import { classify } from "./enginePolicy";
const app = new Hono<ContextEnv>();
export default app;
const schema = z.object({
  addresses: z.array(z.email().toLowerCase()).min(1).max(5),
  text: z.string().trim().min(1).max(500),
  days: z.number().int().min(1).max(7),
});
type Away = z.infer<typeof schema> & { start: number; until: number };
app.get("/away", async (c) => {
  const rule = await get<Away>(c.env, "google", "away");
  return c.json(rule && rule.until > Date.now() ? rule : {});
});
app.post("/away", async (c) => {
  const input = schema
    .nullable()
    .parse((await c.req.json<{ rule: unknown }>()).rule);
  if (!input) await del(c.env, "google", "away");
  else {
    if (!(await get(c.env, "google", "grant")))
      return c.json({ error: "Connect Gmail first." }, 409);
    const start = Date.now();
    await put(c.env, "google", "away", {
      ...input,
      start,
      until: start + input.days * 86400000,
    });
  }
  return c.json({ ok: true });
});
export function directSender(part: Part, owner: string) {
  const address = (name: string) => {
    const value = header(part, name).trim().toLowerCase();
    return z.email().safeParse(value.match(/^[^<>,]*<([^<>]+)>$/)?.[1] || value)
      .data;
  };
  const from = address("From");
  if (
    !from ||
    from === owner.toLowerCase() ||
    address("To") !== owner.toLowerCase() ||
    /no[-_.]?reply|mailer-daemon|postmaster/i.test(from)
  )
    return;
  if (
    [
      "Cc",
      "List-Id",
      "List-Unsubscribe",
      "Reply-To",
      "Auto-Submitted",
      "Precedence",
      "X-Auto-Response-Suppress",
      "In-Reply-To",
      "References",
    ].some((k) => header(part, k))
  )
    return;
  const auth = header(part, "Authentication-Results").toLowerCase();
  if (
    !auth.startsWith("mx.google.com;") ||
    !auth.includes("dmarc=pass") ||
    auth.match(/header\.from=([^;\s]+)/)?.[1] !== from.split("@")[1]
  )
    return;
  return from;
}
type Incoming = {
  date: number;
  direct?: string;
  subject: string;
  body: string;
  historical: boolean;
  labels: string[];
};
export async function away(env: Env, messages: Incoming[]) {
  const rule = await get<Away>(env, "google", "away");
  if (!rule) return;
  if (rule.until <= Date.now()) {
    await del(env, "google", "away");
    return;
  }
  for (const m of messages) {
    if (
      m.historical ||
      !m.direct ||
      !rule.addresses.includes(m.direct) ||
      !(
        m.date >= Math.max(rule.start, Date.now() - 3600000) &&
        m.date <= Date.now()
      ) ||
      !m.labels.includes("INBOX") ||
      !m.labels.includes("UNREAD") ||
      m.labels.some((l) =>
        ["TRASH", "SPAM", "DRAFT", "SENT", "CATEGORY_PROMOTIONS"].includes(l),
      ) ||
      classify(m.subject, m.body) === "sensitive"
    )
      continue;
    if ((await get(env, "google", "away"))?.start !== rule.start) return;
    // Only use the approved text and approved address. One claim per sender per rule.
    await enqueueSend(
      env,
      { to: m.direct, subject: "Automatic reply", body: rule.text },
      "away-" + (await digest(rule.start + ":" + m.direct)),
      Date.now(),
    );
  }
}
