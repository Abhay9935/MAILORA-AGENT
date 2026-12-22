import {
  ask,
  acknowledgment,
  highlights,
  reviewSources,
  weekly,
  writingPrompt,
} from "./aiTools";
import { categoryOf } from "./enginePolicy";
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
  relativeDay,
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
  purpose?: string;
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
    "SELECT heartbeat,token_hash FROM ai_device WHERE token_hash IS NOT NULL",
  ).first<{ heartbeat: number; token_hash: string }>();
  return {
    online: !!row && row.heartbeat > Date.now() - 90000,
    paired: !!row,
    binding: row?.token_hash,
  };
}

// A revoke can complete while cloud inference is running. Check the original
// device in the same statement that adds a prompt, document or semantic job.
async function enqueueLocal(
  env: Env,
  binding: string | undefined,
  job: { id: string; at: number },
  payload: string,
  state: "queued" | "queued:document" | "queued:semantic",
) {
  const claim =
    binding &&
    (await env.DB.prepare(
      `INSERT INTO ai_job(id,payload,state,at)
     SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM ai_device WHERE token_hash=?)
     AND (?<>'queued:document' OR (SELECT COUNT(*) FROM ai_job WHERE state LIKE 'queued%' OR state LIKE 'running%' OR state='failed')<4)
     RETURNING id`,
    )
      .bind(job.id, payload, state, job.at, binding, state)
      .first());
  if (!claim)
    throw new HTTPException(409, {
      message: "Check the paired device and pending jobs before retrying.",
    });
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
    .first<{ used: number }>();
  if (!reservation) return;
  const current = await get(env, "settings", "main");
  if (
    !current?.cloudAI ||
    current.paused ||
    Number(reservation.used) > (current.dailyAI ?? daily)
  )
    return;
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
  const { online, paired } = await device(env);
  return c.json({
    online,
    paired,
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
  const { binding } = await device(env);
  if ((await paused(env)) || !binding)
    throw new HTTPException(409, {
      message: "Unpause and pair a companion first.",
    });
  const m = await get<Message>(env, "messages", id);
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
  await enqueueLocal(env, binding, job, payload, "queued:document");
  await audit(env, "Assistant", "Local document analysis queued");
  return c.json({ ...job, state: "queued" });
});
app.post("/ai/ask", async (c) => {
  const env = c.env;
  const { question, consent, mode, replyTo, tone, review, writing, language } =
    parse(ask, await c.req.json());
  const allPreferences = await clean(env);
  if (!replyTo && !review && !writing && mode === "rules") {
    const answer = /^weekly productivity summary[?.!]?$/i.test(question)
      ? await weekly(env)
      : await answerQuestion(env, question);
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
  // Standalone writing must never search the mailbox, even for a fallback.
  const records =
    writing || replyTo || (review && !review.thread)
      ? []
      : await list<Message>(env, "messages", 100);
  if (mode === "semantic") {
    const { binding } = await device(env);
    if ((await paused(env)) || !binding)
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
    await enqueueLocal(env, binding, job, payload, "queued:semantic");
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
  const source = review ? await get<Message>(env, "messages", review.id) : null;
  if (
    review &&
    (!source ||
      source.labels.some((l) => ["SPAM", "TRASH", "DRAFT"].includes(l)))
  )
    throw new HTTPException(409, {
      message: "This source is no longer available. Refresh your inbox.",
    });
  const focus =
    source && review
      ? reviewSources(source, review.thread, records)
      : undefined;
  const zone =
    !focus && !target && !writing && relativeDay.test(question)
      ? (await get(env, "settings", "brief"))?.zone
      : undefined;
  const evidence = focus
    ? focus.map((m, i) => ({ ...retrieve("", [m])[0], n: i + 1 }))
    : target
      ? retrieve("", [target])
      : writing
        ? []
        : retrieve(question, records, zone);
  const selected = new Set(evidence.map((e) => e.id));
  const selectedMessages =
    focus ?? (target ? [target] : records.filter((m) => selected.has(m.id)));
  const job: Job = {
    id: uuid(),
    at: Date.now(),
    question,
    purpose: writing
      ? writing + (language ? " · " + language : "")
      : review
        ? review.thread
          ? "Cached conversation"
          : "Selected message"
        : undefined,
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
  const preferences =
    writing === "proofread" || writing === "translate" || review
      ? []
      : personalized(
          allPreferences,
          evidence.length === 1 ? evidence[0].from : undefined,
        );
  const restricted =
    sensitive([question, language, ...preferences].join(" ")) ||
    selectedMessages.some(
      (m) =>
        categoryOf(m) === "sensitive" ||
        sensitive([m.subject, m.from, m.body].join(" ")),
    );
  const data = JSON.stringify({
    question,
    language,
    evidence: evidence.map(({ id, ...e }) => e),
    preferences,
  });
  const messages: Prompt = [
    {
      role: "system",
      content: writing
        ? writingPrompt(writing, tone)
        : target
          ? instructions +
            " For this reply return only a plain text email body without source markers. Use only evidence item 1. Never make a commitment or disclose contact details. Use a " +
            (tone ?? "professional") +
            " tone."
          : review
            ? instructions +
              " Summarize the selected excerpts in chronological order. Cite the evidence for deadlines, priority, meetings and action items. Suggest one safe follow-up if appropriate."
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
  if ((!writing && !evidence.length) || settings?.paused) path = "rules";
  if (path === "cloud") {
    job.answer = await cloudAnswer(env, messages);
    if (!job.answer) path = mode === "hybrid" ? "local" : "rules";
  }
  if (path === "local" && !status.paired) path = "rules";
  if (writing && path === "rules")
    throw new HTTPException(409, {
      message:
        "Writing needs an available AI provider. Check pause, pairing, privacy and daily limits. Your text has not been saved.",
    });
  if (path === "rules")
    job.answer = focus
      ? highlights(focus)
      : evidence
          .map(
            (e) =>
              "[" + e.n + "] " + e.subject + " — " + e.excerpt.slice(0, 200),
          )
          .join("\n\n") || "No matching messages in the recent local index.";
  if (path === "rules" && target)
    job.answer = acknowledgment(target.subject, tone);
  const state = path === "local" ? "queued" : path;
  const payload = await seal(
    env,
    "ai",
    job.id,
    path === "local" ? { ...job, messages } : job,
  );
  if (state === "queued")
    await enqueueLocal(env, status.binding, job, payload, state);
  else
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
const pendingJobs =
  "SELECT 1 FROM ai_job WHERE state LIKE 'queued%' OR state LIKE 'running%'";
app.post("/ai/pair", async (c) => {
  if (await c.env.DB.prepare(pendingJobs + " LIMIT 1").first())
    throw new HTTPException(409, {
      message:
        "Finish pending requests or revoke the current device before pairing another.",
    });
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
    // A prompt may have queued after issuance. Refuse to transfer it to a replacement.
    `UPDATE ai_device SET code_hash=NULL, token_hash=?,heartbeat=0
      WHERE code_hash=? AND expires>? AND NOT EXISTS (${pendingJobs}) RETURNING id`,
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
