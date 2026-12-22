import { Hono } from "hono";
import { z } from "zod";
import {
  get,
  put,
  list,
  open,
  seal,
  type ContextEnv,
  type Env,
} from "./shared";
import { header, type Part } from "./googleMime";
import { digest } from "./workspaces";
import { placeholder } from "../draftChecks";
import {
  canonical,
  day,
  exclude,
  notification,
  quiet,
  type Incoming,
} from "./awayPolicy";
const app = new Hono<ContextEnv>();
export default app;
const schema = z.object({
  addresses: z.array(z.email().toLowerCase()).min(1).max(5),
  text: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((s) => !placeholder.test(s)),
  days: z.number().int().min(1).max(7),
});
type Input = z.infer<typeof schema>;
type Rule = Input & { start: number; until: number; version: string };
type Entry = {
  at: number;
  sender: string;
  source: string;
  rule: string;
  reason: string;
  day: string;
  subject: string;
};
app.get("/away", async (c) => {
  const rule = await get<Rule>(c.env, "google", "away");
  const rows = await c.env.DB.prepare(
    "SELECT r.id,r.value,j.state,j.due,j.updated FROM records r LEFT JOIN engine_jobs j ON r.id=j.id WHERE r.bucket='awayLog' ORDER BY CASE WHEN j.state='queued' THEN 0 ELSE 1 END,r.at DESC LIMIT 100",
  ).all<{
    id: string;
    value: string;
    state: string | null;
    due: number;
    updated: number;
  }>();
  const log = await Promise.all(
    rows.results.map(async ({ value, ...job }) => ({
      ...(await open<Entry>(c.env, "awayLog", job.id, value)),
      ...job,
    })),
  );
  return c.json({
    ...(rule?.version && rule.until > Date.now() ? rule : {}),
    log,
  });
});
const broad =
  "Cap hit · once per sender per rule and UTC day, three per rule per UTC day";
app.post("/away/preview", async (c) => {
  const rule = schema.parse(await c.req.json());
  const token = crypto.randomUUID(),
    at = Date.now();
  const recent = await list<Incoming>(c.env, "messages", 25);
  const sample = {
    id: "",
    date: at,
    from: rule.addresses[0],
    direct: rule.addresses[0],
    subject: "Example · project update",
    body: "Hello",
    historical: false,
    labels: ["INBOX", "UNREAD"],
  };
  const rows = [],
    seen = new Set<string>();
  const limitsToday = (
    await c.env.DB.prepare(
      "SELECT id FROM engine_jobs WHERE id LIKE 'send-away-%' AND created>=?",
    )
      .bind(Date.parse(day(at)))
      .all<{ id: string }>()
  ).results;
  const pause =
    (await get(c.env, "settings", "main"))?.paused || (await quiet(c.env));
  for (const m of recent.length
    ? recent
    : [sample, { ...sample, subject: "Example · payment request" }]) {
    let reason = exclude(m, c.env.OWNER_EMAIL, rule.addresses);
    if (!reason && pause) reason = "Excluded · paused or quiet hours";
    if (!reason) {
      const key = await digest(canonical(m.direct!)),
        ids = limitsToday;
      if (
        seen.has(key) ||
        seen.size >= 3 ||
        ids.some((j) => j.id.endsWith(key.slice(0, 32)))
      )
        reason = broad;
      else seen.add(key);
    }
    rows.push({
      id: m.id,
      from: m.from,
      subject: m.subject,
      reason: reason || "Would queue",
    });
  }
  await put(c.env, "google", "awayPreview", { token, rule, at });
  return c.json({ token, rule, rows });
});
app.post("/away", async (c) => {
  const { rule, token } = await c.req.json<{ rule: unknown; token?: string }>();
  const env = c.env;
  if (rule === null) {
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM records WHERE bucket='google' AND id IN ('away','awayPreview')",
      ),
      env.DB.prepare(
        "DELETE FROM records WHERE bucket='outbox' AND id IN (SELECT id FROM engine_jobs WHERE id LIKE 'send-away-%' AND state='queued')",
      ),
      env.DB.prepare(
        "UPDATE engine_jobs SET state='cancelled',updated=? WHERE id LIKE 'send-away-%' AND state='queued'",
      ).bind(Date.now()),
    ]);
    return c.json({ ok: true });
  }
  const input = schema.parse(rule),
    now = Date.now();
  const raw = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='google' AND id='awayPreview'",
  ).first<string>("value");
  const preview =
    raw &&
    (await open<{ token: string; rule: Input; at: number }>(
      env,
      "google",
      "awayPreview",
      raw,
    ));
  if (
    !preview ||
    preview.token !== token ||
    preview.at < now - 600000 ||
    JSON.stringify(input) !== JSON.stringify(preview.rule)
  )
    return c.json(
      { error: "Preview your current rule again before enabling it." },
      409,
    );
  const current = await get<Rule>(env, "google", "away");
  if (current?.version && current.until > now)
    return c.json({ error: "Stop the active rule first." }, 409);
  const value = await seal(env, "google", "away", {
    ...input,
    version: token,
    start: now,
    until: now + 86400000 * input.days,
  });
  const [result] = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR REPLACE INTO records SELECT 'google','away',?,? WHERE EXISTS(SELECT 1 FROM records WHERE bucket='google' AND id='grant') AND EXISTS(SELECT 1 FROM records WHERE bucket='google' AND id='awayPreview' AND value=?)",
    ).bind(value, now, raw),
    env.DB.prepare(
      "DELETE FROM records WHERE bucket='google' AND id='awayPreview' AND value=?",
    ).bind(raw),
  ]);
  return result.meta.changes
    ? c.json({ ok: true })
    : c.json({ error: "Connect Gmail and preview again." }, 409);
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
    notification.test(from) ||
    canonical(from) === canonical(owner) ||
    (part.headers || []).some((h) =>
      /^(list-|x-auto|x-loop|x-precedence|feedback-id|mailing-list)/i.test(
        h.name,
      ),
    ) ||
    ["From", "To"].some(
      (k) =>
        part.headers?.filter((h) => h.name.toLowerCase() === k.toLowerCase())
          .length !== 1,
    )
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
// Claim and enqueue in one D1 transaction. The unique job reserves the sender
// for this rule, including cancelled and uncertain attempts. Never retry a send.
export async function away(env: Env, messages: Incoming[]) {
  const rule = await get<Rule>(env, "google", "away");
  if (!rule?.version || rule.until <= Date.now()) return;
  const paused =
    (await get(env, "settings", "main"))?.paused || (await quiet(env));
  for (const m of messages) {
    const now = Date.now(),
      sender = m.direct || m.from;
    const event = {
      at: now,
      sender,
      source: m.id,
      subject: m.subject,
      rule: rule.version,
      day: day(now),
    };
    const reason =
      exclude(m, env.OWNER_EMAIL, rule.addresses) ||
      (paused
        ? "Excluded · paused or quiet hours"
        : !(m.date >= Math.max(rule.start, now - 3600000) && m.date <= now)
          ? "Excluded · outside the new mail window"
          : "");
    const trace = async (reason: string) =>
      put(env, "awayLog", crypto.randomUUID(), { ...event, reason });
    if (reason) {
      await trace(reason);
      continue;
    }
    const key = await digest(canonical(sender)),
      start = Date.parse(day(now));
    const prefix = "send-away-" + rule.version + "-",
      suffix = key.slice(0, 32),
      id = prefix + suffix;
    const claim = await digest(m.id);
    const mail = await seal(env, "outbox", id, {
      to: sender,
      subject: "Automatic reply",
      body: rule.text,
    });
    const log = await seal(env, "awayLog", id, {
      ...event,
      reason: "Direct match · approved text",
    });
    const [result] = await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO records(bucket,id,value,at)
 SELECT 'awayLog',?,?,? WHERE
 NOT EXISTS(SELECT 1 FROM records WHERE bucket='awayClaim' AND id=?)
 AND NOT EXISTS(SELECT 1 FROM engine_jobs WHERE id LIKE ? AND created>=?)
 AND (SELECT count(*) FROM engine_jobs WHERE id LIKE ? AND created>=?)<3
 AND EXISTS(SELECT 1 FROM records WHERE bucket='google' AND id='away' AND at=?)`,
      ).bind(
        id,
        log,
        now,
        claim,
        "send-away-%-" + suffix,
        start,
        prefix + "%",
        start,
        rule.start,
      ),
      env.DB.prepare(
        "INSERT INTO engine_jobs(id,owner,kind,priority,state,due,created,updated,max_attempts) SELECT ?,?,'send',10,'queued',?,?,?,1 WHERE EXISTS(SELECT 1 FROM records WHERE bucket='awayLog' AND id=? AND value=?)",
      ).bind(id, env.OWNER_EMAIL, now + 120000, now, now, id, log),
      ...[
        ["awayClaim", claim, await seal(env, "awayClaim", claim, id)],
        ["outbox", id, mail],
      ].map(([bucket, k, v]) =>
        env.DB.prepare(
          "INSERT INTO records(bucket,id,value,at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM records WHERE bucket='awayLog' AND id=? AND value=?)",
        ).bind(bucket, k, v, now, id, log),
      ),
    ]);
    if (!result.meta.changes)
      await trace(broad + " or duplicate message / stopped rule");
  }
}
