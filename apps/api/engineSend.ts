import { HTTPException } from "hono/http-exception";
import { audit, get, seal, open, type Env } from "./shared";
import { mailSchema } from "./googleMime";
import { send, reconcileSent } from "./google";

type Job = { id: string; state: string; due: number; value: string | null };
const owner = (env: Env) => env.OWNER_EMAIL || "local";
export async function enqueueSend(
  env: Env,
  input: unknown,
  idempotencyKey: string,
  due: number,
) {
  const mail = mailSchema.parse(input);
  if (
    !Number.isSafeInteger(due) ||
    due > Date.now() + 365 * 86400000 ||
    due < 0
  )
    throw new HTTPException(400, { message: "Invalid delivery time" });
  if (new TextEncoder().encode(JSON.stringify(mail)).length > 1000000)
    throw new HTTPException(413, {
      message: "Keep combined message and base64 attachments under 1 MB",
    });
  if ((await get(env, "settings", "main"))?.paused)
    throw new HTTPException(409, { message: "Delivery paused" });
  const id = "send-" + idempotencyKey,
    now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'outbox',?,?,? WHERE NOT EXISTS(SELECT 1 FROM engine_jobs WHERE id=?)",
    ).bind(id, await seal(env, "outbox", id, mail), now, id),
    env.DB.prepare(
      "INSERT OR IGNORE INTO engine_jobs(id,owner,kind,priority,state,due,created,updated,max_attempts) VALUES(?,?,'send',10,'queued',?,?,?,1)",
    ).bind(id, owner(env), due, now, now),
  ]);
  if (due <= now) await deliver(env, id);
  const state = await env.DB.prepare(
    "SELECT state FROM engine_jobs WHERE id=? AND owner=?",
  )
    .bind(id, owner(env))
    .first<string>("state");
  return { id, state: state || "uncertain" };
}

async function deliver(env: Env, id: string) {
  const now = Date.now();
  const settings = await get(env, "settings", "main");
  if (settings?.paused) return;
  // The claim is the point of no automatic retry. A crash after claiming is ambiguous.
  const claimed = await env.DB.prepare(
    `UPDATE engine_jobs SET state='sending',updated=?,attempts=attempts+1,lease=?
 WHERE id=? AND owner=? AND state='queued' AND due<=? AND kind='send'
 AND (SELECT count(*) FROM engine_jobs WHERE kind='send' AND state IN ('sending','sent','uncertain') AND updated>?)<?`,
  )
    .bind(
      now,
      now + 300000,
      id,
      owner(env),
      now,
      now - 3600000,
      settings?.hourlySends ?? 20,
    )
    .run();
  if (!claimed.meta.changes) return;
  let state = "uncertain";
  try {
    const mail = await get(env, "outbox", id);
    if ((await get(env, "settings", "main"))?.paused) state = "cancelled";
    else if (mail && (await send(env, mail, undefined, id)).id) state = "sent";
  } catch {
    /* May have reached Gmail. Never resend automatically. */
  }
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE engine_jobs SET state=?,updated=?,error=? WHERE id=?",
    ).bind(
      state,
      Date.now(),
      state === "uncertain" ? "Check Gmail Sent before recreating" : null,
      id,
    ),
    env.DB.prepare("DELETE FROM records WHERE bucket='outbox' AND id=?").bind(
      id,
    ),
  ]);
  await audit(env, "Delivery " + state, id);
}

export async function flushOutbox(env: Env) {
  await env.DB.prepare(
    "UPDATE engine_jobs SET state='uncertain',error='Expired delivery lease' WHERE state='sending' AND lease<?",
  )
    .bind(Date.now())
    .run();
  const jobs = await env.DB.prepare(
    "SELECT id FROM engine_jobs WHERE owner=? AND kind='send' AND state='queued' AND due<=? ORDER BY due LIMIT 3",
  )
    .bind(owner(env), Date.now())
    .all<Job>();
  for (const job of jobs.results) await deliver(env, job.id);
  // A missing provider response never authorizes a retry. Only positive
  // evidence from Sent can settle a manual delivery after the fact.
  const now = Date.now();
  const row = await env.DB.prepare(
    "UPDATE engine_jobs SET lease=? WHERE id=(SELECT id FROM engine_jobs WHERE owner=? AND kind='send' AND id LIKE 'send-%' AND state='uncertain' AND lease<=? AND updated>? ORDER BY lease LIMIT 1) RETURNING id",
  )
    .bind(now + 3600000, owner(env), now, now - 7 * 86400000)
    .first<string>("id");
  if (row) {
    await env.DB.prepare("DELETE FROM records WHERE bucket='outbox' AND id=?")
      .bind(row)
      .run();
    let confirmed = false;
    try {
      confirmed = await reconcileSent(env, row);
    } catch {
      return;
    }
    if (confirmed) {
      const result = await env.DB.prepare(
        "UPDATE engine_jobs SET state='sent',error=NULL,updated=? WHERE id=? AND state='uncertain'",
      )
        .bind(now, row)
        .run();
      if (result.meta.changes)
        await audit(env, "Delivery confirmed in Gmail Sent", row);
    }
  }
}

export async function outbox(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT j.id,state,due,value FROM engine_jobs j LEFT JOIN records r ON r.bucket='outbox' AND r.id=j.id WHERE owner=? AND kind='send' AND state IN ('queued','uncertain','sending') ORDER BY due LIMIT 20",
  )
    .bind(owner(env))
    .all<Job>();
  return Promise.all(
    rows.results.map(async ({ id, state, due, value }) => {
      const mail = value ? await open(env, "outbox", id, value) : null;
      return {
        id,
        state,
        due,
        subject: mail?.subject || "Verify delivery in Gmail Sent",
        to: mail?.to || "",
      };
    }),
  );
}
export async function cancel(env: Env, id: string) {
  const [result] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE engine_jobs SET state='cancelled',updated=? WHERE owner=? AND id=? AND kind='send' AND state='queued'",
    ).bind(Date.now(), owner(env), id),
    env.DB.prepare(
      "DELETE FROM records WHERE bucket='outbox' AND id=? AND EXISTS (SELECT 1 FROM engine_jobs WHERE id=? AND owner=? AND state='cancelled')",
    ).bind(id, id, owner(env)),
  ]);
  if (!result.meta.changes)
    throw new HTTPException(409, { message: "No queued delivery to cancel" });
  await audit(env, "Delivery cancelled", id);
}

// Follow-ups may never enter the generic send queue. Delayed jobs must be
// reconsidered by the conversation workflow with fresh Gmail evidence.
export async function dispatchFollowup(
  env: Env,
  id: string,
  mail: { to: string; body: string; subject: string; threadId: string },
  expected: string,
  allowed: () => Promise<boolean>,
): Promise<{ state: "blocked" | "uncertain" | "sent"; message?: string }> {
  const now = Date.now();
  const settings = await get(env, "settings", "main");
  if (settings?.paused) return { state: "blocked" };
  const claim = await env.DB.prepare(
    `INSERT OR IGNORE INTO engine_jobs(id,owner,kind,priority,state,due,created,updated,max_attempts,attempts,lease)
 SELECT ?,?,'send',5,'sending',?,?,?,1,1,?
 WHERE (SELECT COUNT(*) FROM engine_jobs WHERE kind='send' AND state IN ('sending','sent','uncertain') AND updated>?)<?`,
  )
    .bind(
      id,
      owner(env),
      now,
      now,
      now,
      now + 300000,
      now - 3600000,
      settings?.hourlySends ?? 20,
    )
    .run();
  if (!claim.meta.changes) return { state: "blocked" };
  let state: "blocked" | "uncertain" | "sent" = "blocked";
  let message: string | undefined;
  try {
    if (await allowed()) {
      state = "uncertain";
      message = (await send(env, mail, expected, id)).id;
      if (message) state = "sent";
    }
  } catch {
    /* A failure during provider dispatch may already have delivered. */
  }
  await env.DB.prepare(
    "UPDATE engine_jobs SET state=?,updated=? WHERE id=? AND state='sending'",
  )
    .bind(state === "blocked" ? "cancelled" : state, Date.now(), id)
    .run();
  return { state, message };
}
