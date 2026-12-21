import { answerQuestion } from "./questions";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  type Env,
  type ContextEnv,
  audit,
  open,
  seal,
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

import memory, { address, expire, personalized } from "./aiMemory";
const app = new Hono<ContextEnv>();
app.route("/", memory);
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
  document?: { suffix: string; content: string; search: string };
  messages?: Prompt;
  reply?: { to: string; subject: string; threadId?: string; excerpt: string };
  semantic?: { id: string; subject: string; excerpt: string }[];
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
  const preferences = await expire(env);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ai_job WHERE at<?").bind(now - 86400000),
    env.DB.prepare(
      "UPDATE ai_job SET state='failed' WHERE state LIKE 'running%' AND until_ms<? AND attempts>=3",
    ).bind(now),
  ]);
  return preferences;
}
const verified = (env: Env) => !!env.AI && env.AI_TERMS_VERIFIED === "yes";
async function cloudAnswer(env: Env, messages: Prompt) {
  if (
    !verified(env) ||
    !(await get(env, "settings", "main"))?.cloudAI ||
    (await paused(env))
  )
    return;
  const limit = (await get(env, "settings", "main"))?.dailyAI ?? daily;
  if (limit === 0) return;
  const reservation = await env.DB.prepare(
    "INSERT INTO ai_budget(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used",
  )
    .bind(day(), limit)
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
      const { messages, document, semantic, ...job } = await open<Job>(
        env,
        "ai",
        row.id,
        row.payload,
      );
      return { ...job, state: row.state.split(":")[0] };
    }),
  );
  const used = await env.DB.prepare("SELECT used FROM ai_budget WHERE day=?")
    .bind(day())
    .first<number>("used");
  return c.json({
    ...(await device(env)),
    cloud: verified(env),
    used: used ?? 0,
    limit: (await get(env, "settings", "main"))?.dailyAI ?? daily,
    jobs,
  });
});
app.post("/ai/document", async (c) => {
  const env = c.env;
  const { id, attachment, content, search } = parse(
    z.object({
      id: z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/),
      attachment: z.string().min(1).max(2048),
      content: z.string().min(4).max(349528).base64(),
      search: z.string().max(80).default(""),
      confirmed: z.literal(true),
    }),
    await c.req.json(),
  );
  if ((await paused(env)) || !(await device(env)).paired)
    throw new HTTPException(409, {
      message: "Unpause and pair a companion first.",
    });
  const m = await get<
    Message & { attachments: { id: string; name: string; size: number }[] }
  >(env, "messages", id);
  const file = m?.attachments?.find((f) => f.id === attachment);
  const suffix = file?.name
    .toLowerCase()
    .match(/\.(pdf|docx|png|jpe?g|md|txt|csv)$/)?.[0];
  demand(
    m &&
      file &&
      suffix &&
      file.size > 0 &&
      file.size <= 262144 &&
      atob(content).length === file.size &&
      !m.labels.some((l) => ["SPAM", "TRASH", "DRAFT"].includes(l)),
  );
  const job = {
    id: uuid(),
    at: Date.now(),
    documentName: file.name.slice(0, 180),
    question: "Analyze " + file.name.slice(0, 180),
    sources: [{ id, subject: m.subject.slice(0, 180) }],
  };
  const payload = await seal(env, "ai", job.id, {
    ...job,
    document: { suffix, content, search },
  });
  if (
    !(await env.DB.prepare(
      "INSERT INTO ai_job(id,payload,state,at) SELECT ?,?,'queued:document',? WHERE (SELECT COUNT(*) FROM ai_job WHERE state LIKE 'queued%' OR state LIKE 'running%' OR state='failed')<4 RETURNING id",
    )
      .bind(job.id, payload, job.at)
      .first())
  )
    throw new HTTPException(409, {
      message: "Finish or clear pending jobs first.",
    });
  await audit(env, "Assistant", "Local document analysis queued");
  return c.json({ ...job, state: "queued" });
});
app.post("/ai/ask", async (c) => {
  const env = c.env;
  const { question, consent, mode, replyTo } = parse(
    z.object({
      question: z.string().trim().min(1).max(1200),
      consent: z.boolean().optional(),
      replyTo: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,255}$/)
        .optional(),
      mode: z.enum(["rules", "cloud", "local", "hybrid", "semantic"]),
    }),
    await c.req.json(),
  );
  const allPreferences = await clean(env);
  if (!replyTo && mode === "rules") {
    const answer = await answerQuestion(env, question);
    if (answer) {
      const job: Job = { id: uuid(), at: Date.now(), question, ...answer };
      await env.DB.prepare(
        "INSERT INTO ai_job(id,payload,state,at) VALUES (?,?,'rules',?)",
      )
        .bind(job.id, await seal(env, "ai", job.id, job), job.at)
        .run();
      await audit(env, "Assistant", "Workspace query");
      return c.json({ ...job, state: "rules" });
    }
  }
  const records = await list<Message>(env, "messages", 100);
  if (mode === "semantic") {
    if ((await paused(env)) || !(await device(env)).paired)
      throw new HTTPException(409, {
        message: "Unpause and pair a companion first.",
      });
    const semantic = records
      .filter(
        (m) => !m.labels.some((l) => ["SPAM", "TRASH", "DRAFT"].includes(l)),
      )
      .sort((a, b) => b.date - a.date)
      .slice(0, 24)
      .map((m) => ({
        id: m.id,
        subject: m.subject.slice(0, 180),
        excerpt: m.body.slice(0, 640),
      }));
    if (!semantic.length)
      throw new HTTPException(409, {
        message: "No cached messages available.",
      });
    const job = { id: uuid(), at: Date.now(), question, sources: [] };
    const payload = await seal(env, "ai", job.id, { ...job, semantic });
    await env.DB.prepare(
      "INSERT INTO ai_job(id,payload,state,at) VALUES (?,?,'queued:semantic',?)",
    )
      .bind(job.id, payload, job.at)
      .run();
    await audit(env, "Assistant", "Local semantic search queued");
    return c.json({ ...job, state: "queued" });
  }
  const target = replyTo
    ? await get<Message & { threadId?: string; replyTo?: string }>(
        env,
        "messages",
        replyTo,
      )
    : null;
  if (
    replyTo &&
    (!target ||
      target.labels.some((l) =>
        ["SENT", "SPAM", "TRASH", "DRAFT"].includes(l),
      ) ||
      !address(target.from) ||
      (target.replyTo && address(target.replyTo) !== address(target.from)))
  )
    throw new HTTPException(409, {
      message:
        "Check the sender and Reply-To addresses in Smart Inbox. Assisted reply is unavailable.",
    });
  const evidence = target
    ? retrieve("", [target])
    : retrieve(question, records);
  const selected = new Set(evidence.map((e) => e.id));
  const job: Job = {
    id: uuid(),
    at: Date.now(),
    question,
    reply: target
      ? {
          to: address(target.from)!,
          subject: (/^re:/i.test(target.subject)
            ? target.subject
            : "Re: " + target.subject
          )
            .replace(/[\r\n]/g, " ")
            .slice(0, 180),
          threadId: target.threadId,
          excerpt: target.body.slice(0, 640),
        }
      : undefined,
    sources: evidence.map(({ id, subject }) => ({ id, subject })),
  };
  const preferences = personalized(
    allPreferences,
    evidence.length === 1 ? evidence[0].from : undefined,
  );
  const restricted =
    (!!target &&
      sensitive([target.subject, target.from, target.body].join(" "))) ||
    sensitive([question, ...preferences].join(" ")) ||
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
    {
      role: "system",
      content: target
        ? instructions +
          " For this reply return only a plain text email body without source markers. Use only evidence item 1. Never make a commitment or disclose contact details."
        : instructions,
    },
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
  if (path === "rules" && target)
    job.answer =
      "Hello,\n\nThank you for your message regarding “" +
      target.subject.replace(/[\r\n]/g, " ").slice(0, 120) +
      "”. Could you clarify the next step you would like me to take?\n\nBest regards";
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
    db.prepare(
      "DELETE FROM ai_job WHERE state LIKE 'queued%' OR state LIKE 'running%'",
    ),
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
  const capabilities = parse(
    z.object({
      documents: z.boolean().optional(),
      semantic: z.boolean().optional(),
    }),
    await c.req.json(),
  );
  const lease = uuid();
  const row = await env.DB.prepare(
    `UPDATE ai_job SET lease=?,until_ms=?,attempts=attempts+1,state=replace(state,'queued','running')
 WHERE id=(SELECT id FROM ai_job WHERE (state IN ('queued','running')
 OR (?=1 AND state IN ('queued:document','running:document'))
 OR (?=1 AND state IN ('queued:semantic','running:semantic'))) AND until_ms<? AND at>? AND attempts<3 ORDER BY at LIMIT 1)
 AND EXISTS (SELECT id FROM ai_device WHERE token_hash=?) RETURNING *`,
  )
    .bind(
      lease,
      now + 180000,
      Number(!!capabilities.documents),
      Number(!!capabilities.semantic),
      now,
      now - 86400000,
      hash,
    )
    .first<Row>();
  if (!row) return c.json({});
  const job = await open<Job>(env, "ai", row.id, row.payload);
  if (job.document)
    return c.json({ id: row.id, lease, document: job.document });
  if (job.semantic)
    return c.json({
      id: row.id,
      lease,
      semantic: [
        job.question,
        ...job.semantic.map((m) => m.subject + " " + m.excerpt),
      ],
    });
  return c.json({ id: row.id, lease, messages: job.messages });
});
app.post("/companion/result", async (c) => {
  const env = c.env;
  const hash = await auth(env, c.req.header("Authorization"));
  let { id, lease, answer, rank } = parse(
    z.object({
      id: z.uuid(),
      lease: z.uuid(),
      answer: z.string().trim().min(1).max(6000).optional(),
      rank: z.array(z.number().int().nonnegative()).min(1).max(5).optional(),
    }),
    await c.req.json(),
  );
  const row = await env.DB.prepare(
    "SELECT payload FROM ai_job WHERE id=? AND lease=?",
  )
    .bind(id, lease)
    .first<Row>();
  demand(row);
  const { messages, document, semantic, ...job } = await open<Job>(
    env,
    "ai",
    id,
    row.payload,
  );
  if (semantic) {
    demand(
      rank &&
        new Set(rank).size === rank.length &&
        rank.every((i) => i < semantic.length),
    );
    job.sources = rank.map((i) => ({
      id: semantic[i].id,
      subject: semantic[i].subject,
    }));
    answer =
      "Closest matches by local embedding similarity\n\n" +
      rank
        .map((i, n) => "[" + (n + 1) + "] " + semantic[i].excerpt.slice(0, 220))
        .join("\n\n");
  } else demand(answer && !rank);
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
