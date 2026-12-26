import { defaults as replyDefaults, tones, inferStyle } from "../replyStyle";
import { intent } from "../inboxAnswers";
import { searchMail } from "./google";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  del,
  type Env,
  type ContextEnv,
  audit,
  open,
  seal,
  put,
  get,
  list,
} from "./shared";
import {
  type Prompt,
  type Message,
  instructions,
  route,
  retrieve,
  sensitive,
  daily,
} from "./aiPolicy";

const app = new Hono<ContextEnv>();
const day = () => new Date().toISOString().slice(0, 10);
const uuid = () => crypto.randomUUID();
const digest = async (token: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
type Job = {
  id: string;
  at: number;
  question: string;
  answer?: string;
  sources: { id: string; subject: string }[];
  messages?: Prompt;
};
type Row = { id: string; state: string; payload: string };
function demand(condition: unknown): asserts condition {
  if (!condition)
    throw new HTTPException(403, {
      message: "Unauthorized or expired request",
    });
}
function parse<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new HTTPException(400, { message: "Invalid request" });
  return result.data;
}
async function paused(env: Env) {
  return (await get(env, "settings", "main"))?.paused;
}
async function device(env: Env) {
  const row = await env.DB.prepare(
    "SELECT heartbeat FROM ai_device WHERE token_hash IS NOT NULL",
  ).first<{ heartbeat: number }>();
  return { online: !!row && row.heartbeat > Date.now() - 90000, paired: !!row };
}
async function clean(env: Env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ai_job WHERE at<?").bind(now - 86400000),
    env.DB.prepare(
      "UPDATE ai_job SET state='failed' WHERE state='running' AND until_ms<? AND attempts>=3",
    ).bind(now),
  ]);
}
const verified = (env: Env) => !!env.AI && env.AI_TERMS_VERIFIED === "yes";
async function cloudAnswer(env: Env, messages: Prompt) {
  if (
    !verified(env) ||
    !(await get(env, "settings", "main"))?.cloudAI ||
    (await paused(env))
  )
    return;
  const reservation = await env.DB.prepare(
    "INSERT INTO ai_budget(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used",
  )
    .bind(day(), daily)
    .first();
  if (!reservation) return;
  try {
    const response: any = await env.AI!.run(
      "@cf/meta/llama-3.1-8b-instruct-fast",
      { messages, max_tokens: 512 },
    );
    return parse(z.string().trim().min(1).max(6000), response.response);
  } catch {
    return;
  }
}

app.get("/ai", async (c) => {
  const env = c.env;
  const rows = await env.DB.prepare(
    "SELECT * FROM ai_job WHERE at>? ORDER BY at DESC LIMIT 20",
  )
    .bind(Date.now() - 86400000)
    .all<Row>();
  const jobs = await Promise.all(
    rows.results.map(async (row) => {
      const { messages, ...job } = await open<Job>(
        env,
        "ai",
        row.id,
        row.payload,
      );
      return { ...job, state: row.state };
    }),
  );
  const used = await env.DB.prepare("SELECT used FROM ai_budget WHERE day=?")
    .bind(day())
    .first<number>("used");
  return c.json({
    ...(await device(env)),
    cloud: verified(env),
    used: used ?? 0,
    limit: daily,
    jobs,
  });
});
// Match the context window used by list() without decrypting message bodies.
// A device with a recent inbox can rank these messages privately.
app.get("/ai/context-index", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id FROM records WHERE bucket=? ORDER BY at DESC LIMIT 100",
  )
    .bind("messages")
    .all<{ id: string }>();
  return c.json({
    ids: rows.results.map((row) => row.id),
    paused: !!(await paused(c.env)),
  });
});
app.post("/ai/context", async (c) => {
  const { question, gmailQuery } = z
    .object({
      question: z.string().trim().min(1).max(1200),
      gmailQuery: z.string().trim().max(500).optional(),
    })
    .parse(await c.req.json());
  const records = gmailQuery
    ? (await searchMail(c.env, gmailQuery, undefined, true)).messages
    : await list<Message>(c.env, "messages", 100);
  const evidence = retrieve(question, records);
  return c.json({ evidence, paused: !!(await paused(c.env)) });
});
app.post("/ai/ask", async (c) => {
  const env = c.env;
  const { question, consent, mode } = parse(
    z.object({
      question: z.string().trim().min(1).max(1200),
      consent: z.boolean().optional(),
      mode: z.enum(["rules", "cloud", "local", "hybrid"]),
    }),
    await c.req.json(),
  );
  await clean(env);
  const records = await list<Message>(env, "messages", 100);
  const evidence = retrieve(question, records);
  const selected = new Set(evidence.map((e) => e.id));
  const job: Job = {
    id: uuid(),
    at: Date.now(),
    question,
    sources: evidence.map(({ id, subject }) => ({ id, subject })),
  };
  const memory =
    mode === "rules" ? [] : await list<{ text: string }>(env, "memory", 8);
  const preferences = memory.map((m) => m.text.slice(0, 180));
  const restricted =
    sensitive(question) ||
    memory.some((m) => sensitive(m.text)) ||
    records.some(
      (m) =>
        selected.has(m.id) && sensitive([m.subject, m.from, m.body].join(" ")),
    );
  const data = JSON.stringify({
    question,
    evidence: evidence.map(({ id, ...e }) => e),
    preferences,
  });
  const messages: Prompt = [
    { role: "system", content: instructions },
    { role: "user", content: data },
  ];
  const status = await device(env);
  const settings = await get(env, "settings", "main");
  let path = route(
    mode,
    restricted,
    !!consent && verified(env) && !!settings?.cloudAI,
    status.online,
  );
  if (!evidence.length || settings?.paused) path = "rules";
  if (path === "cloud") {
    job.answer = await cloudAnswer(env, messages);
    // A generated summary must cite an available source. Draft text may
    // omit citations, but it must never point at a nonexistent source.
    if (job.answer) {
      const refs = [...job.answer.matchAll(/\[(\d+)\]/g)];
      if (
        (!refs.length && intent(question) !== "draft") ||
        refs.some(([, n]) => !evidence.some((e) => String(e.n) === n))
      )
        job.answer = undefined;
    }
    if (!job.answer) path = mode === "hybrid" ? "local" : "rules";
  }
  if (path === "local" && !status.paired) path = "rules";
  if (path === "rules")
    job.answer =
      evidence
        .map(
          (e) => "[" + e.n + "] " + e.subject + " — " + e.excerpt.slice(0, 200),
        )
        .join("\n\n") || "No matching messages in the recent local index.";
  const state = path === "local" ? "queued" : path;
  const payload = await seal(
    env,
    "ai",
    job.id,
    path === "local" ? { ...job, messages } : job,
  );
  await env.DB.prepare(
    "INSERT INTO ai_job(id,payload,state,at) VALUES (?,?,?,?)",
  )
    .bind(job.id, payload, state, job.at)
    .run();
  await audit(env, "Assistant", state);
  return c.json({ ...job, state });
});
app.post("/ai/clear", async (c) => {
  await c.env.DB.prepare("DELETE FROM ai_job").run();
  await audit(c.env, "Assistant", "History cleared");
  return c.json({ ok: true });
});
app.post("/ai/pair", async (c) => {
  const code = uuid();
  await c.env.DB.prepare(
    "INSERT INTO ai_device(id,code_hash,expires) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET code_hash=excluded.code_hash,expires=excluded.expires",
  )
    .bind(await digest(code), Date.now() + 300000)
    .run();
  await audit(c.env, "Companion", "Pairing requested");
  return c.json({ code });
});
app.post("/ai/revoke", async (c) => {
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM ai_device"),
    db.prepare("DELETE FROM ai_job WHERE state IN ('queued','running')"),
  ]);
  await audit(c.env, "Companion", "Revoked");
  return c.json({ ok: true });
});
app.post("/companion/pair", async (c) => {
  const { code } = parse(z.object({ code: z.uuid() }), await c.req.json());
  const token = uuid() + uuid();
  const result = await c.env.DB.prepare(
    "UPDATE ai_device SET code_hash=NULL, token_hash=?,heartbeat=0 WHERE code_hash=? AND expires>? RETURNING id",
  )
    .bind(await digest(token), await digest(code), Date.now())
    .first();
  demand(result);
  await audit(c.env, "Companion", "Device paired");
  return c.json({ token });
});
async function auth(env: Env, header?: string) {
  demand(header?.startsWith("Bearer ") && header.length === 79);
  const hash = await digest(header!.slice(7));
  demand(
    await env.DB.prepare("SELECT id FROM ai_device WHERE token_hash=?")
      .bind(hash)
      .first(),
  );
  return hash;
}
app.post("/companion/claim", async (c) => {
  const env = c.env;
  const hash = await auth(env, c.req.header("Authorization"));
  const now = Date.now();
  await env.DB.prepare("UPDATE ai_device SET heartbeat=? WHERE token_hash=?")
    .bind(now, hash)
    .run();
  if (await paused(env)) return c.json({});
  const lease = uuid();
  const row = await env.DB.prepare(
    `UPDATE ai_job SET lease=?,until_ms=?,attempts=attempts+1,state='running'
 WHERE id=(SELECT id FROM ai_job WHERE state IN ('queued','running') AND until_ms<? AND at>? AND attempts<3 ORDER BY at LIMIT 1)
 AND EXISTS (SELECT id FROM ai_device WHERE token_hash=?) RETURNING *`,
  )
    .bind(lease, now + 180000, now, now - 86400000, hash)
    .first<Row>();
  if (!row) return c.json({});
  const job = await open<Job>(env, "ai", row.id, row.payload);
  return c.json({ id: row.id, lease, messages: job.messages });
});
app.post("/companion/result", async (c) => {
  const env = c.env;
  const hash = await auth(env, c.req.header("Authorization"));
  const { id, lease, answer } = parse(
    z.object({
      id: z.uuid(),
      lease: z.uuid(),
      answer: z.string().trim().min(1).max(6000),
    }),
    await c.req.json(),
  );
  const row = await env.DB.prepare(
    "SELECT payload FROM ai_job WHERE id=? AND lease=?",
  )
    .bind(id, lease)
    .first<Row>();
  demand(row);
  const { messages, ...job } = await open<Job>(env, "ai", id, row.payload);
  const payload = await seal(env, "ai", id, { ...job, answer });
  demand(
    await env.DB.prepare(
      "UPDATE ai_job SET state='local',payload=?,lease=NULL WHERE id=? AND lease=? AND until_ms>? AND EXISTS (SELECT id FROM ai_device WHERE token_hash=?) RETURNING id",
    )
      .bind(payload, id, lease, Date.now(), hash)
      .first(),
  );
  await audit(env, "Assistant", "Local inference completed");
  return c.json({ ok: true });
});
export { clean as cleanupAI };
export default app;

const phrase = z
  .string()
  .trim()
  .max(60)
  .regex(/^[^\r\n]*$/);
export async function readStyle(env: Env) {
  return (await get(env, "settings", "reply-style")) || replyDefaults;
}
app.get("/reply-style", async (c) => c.json(await readStyle(c.env)));
app.post("/reply-style", async (c) => {
  const style = z
    .object({
      tone: z.enum(tones),
      greeting: phrase,
      closing: phrase,
      name: phrase,
      days: z
        .number()
        .int()
        .refine((d) => [0, 1, 2, 3, 5, 7, 14].includes(d)),
    })
    .parse(await c.req.json());
  await put(c.env, "settings", "reply-style", style);
  return c.json(style);
});
app.post("/reply-style/suggest", async (c) => {
  return c.json(await suggestion(c.env));
});
async function suggestion(env: Env) {
  const sent = (await list<Message>(env, "messages", 100))
    .filter(
      (m) =>
        m.labels.includes("SENT") &&
        !m.labels.some((l) => ["DRAFT", "TRASH", "SPAM"].includes(l)),
    )
    .sort((a, b) => b.date - a.date)
    .slice(0, 20);
  return inferStyle(sent.map((m) => m.body.slice(0, 5000)));
}
app.get("/style-learning", async (c) =>
  c.json((await get(c.env, "google", "styleLearning")) || {}),
);
app.post("/style-learning", async (c) => {
  const { enabled } = z
    .object({ enabled: z.boolean() })
    .parse(await c.req.json());
  if (enabled)
    await put(c.env, "google", "styleLearning", { enabled, next: 0 });
  else await del(c.env, "google", "styleLearning");
  return c.json({ ok: true });
});
export async function learnStyle(env: Env) {
  const previous = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='google' AND id='styleLearning'",
  ).first<string>("value");
  if (!previous) return;
  const state = await open<{ next: number }>(
    env,
    "google",
    "styleLearning",
    previous,
  );
  if (state.next > Date.now()) return;
  const data = await suggestion(env);
  const value = await seal(env, "google", "styleLearning", {
    enabled: true,
    next: Date.now() + 86400000,
    suggestion: data,
  });
  await env.DB.prepare(
    "UPDATE records SET value=?,at=? WHERE bucket='google' AND id='styleLearning' AND value=?",
  )
    .bind(value, Date.now(), previous)
    .run();
}

import { digest as profileId } from "./workspaces";
const personTone = z.object({
  email: z.email().toLowerCase(),
  greeting: phrase,
  closing: phrase,
  tone: z.enum(tones),
});
export const readTones = (env: Env) => list(env, "tones", 100);
app.get("/contact-tones", async (c) => c.json(await readTones(c.env)));
app.post("/contact-tones", async (c) => {
  const data = await c.req.json<{ email: unknown; remove?: boolean }>();
  const email = z.email().toLowerCase().parse(data.email);
  const key = await profileId(email);
  if (data.remove === true) await del(c.env, "tones", key);
  else {
    if (!(await get(c.env, "google", "grant")))
      return c.json(
        { error: "Connect Gmail before saving a contact style." },
        409,
      );
    if (
      !(await get(c.env, "tones", key)) &&
      (await list(c.env, "tones", 100)).length >= 100
    )
      return c.json(
        { error: "Remove a saved style before adding another." },
        409,
      );
    await put(c.env, "tones", key, personTone.parse(data));
  }
  return c.json({ ok: true });
});
app.post("/contact-tones/suggest", async (c) => {
  const email = z
    .email()
    .toLowerCase()
    .parse((await c.req.json<{ email: unknown; remove?: boolean }>()).email);
  const sent = (await list<Message & { to?: string }>(c.env, "messages", 100))
    .filter(
      (m) =>
        m.labels.includes("SENT") &&
        !m.labels.some((l) => ["DRAFT", "TRASH", "SPAM"].includes(l)) &&
        [email, "<" + email + ">"].includes(
          (m.to || "")
            .toLowerCase()
            .trim()
            .replace(/^[^<,]+</, "<"),
        ),
    )
    .slice(0, 20);
  return c.json(inferStyle(sent.map((m) => m.body.slice(0, 5000))));
});
