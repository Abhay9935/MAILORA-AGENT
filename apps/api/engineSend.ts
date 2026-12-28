import { permitted } from "./awayPolicy";
import { reminderStatements } from "./followUps";
import { HTTPException } from "hono/http-exception";
import { audit, get, seal, open, type Env } from "./shared";
import { mailSchema } from "./googleMime";
import { send } from "./google";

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
  if ((await get(env, "settings", "main"))?.paused) return;
  // The claim is the point of no automatic retry. A crash after claiming is ambiguous.
  const claimed = await env.DB.prepare(
    `UPDATE engine_jobs SET state='sending',updated=?,attempts=attempts+1,lease=?
 WHERE id=? AND owner=? AND state='queued' AND due<=? AND kind='send'
 AND (SELECT count(*) FROM engine_jobs WHERE kind='send' AND state IN ('sending','sent','uncertain') AND updated>?)<20`,
  )
    .bind(now, now + 300000, id, owner(env), now, now - 3600000)
    .run();
  if (!claimed.meta.changes) return;
  let state = "uncertain";
  let reminder: D1PreparedStatement[] = [];
  try {
    const mail = await get(env, "outbox", id);
    if ((await get(env, "settings", "main"))?.paused) {
      if (id.startsWith("send-away-")) state = "cancelled";
      else {
        // No request has been issued. A global pause holds explicitly queued
        // mail; do not silently lose it or mark it as an ambiguous delivery.
        await env.DB.prepare(
          "UPDATE engine_jobs SET state='queued',attempts=attempts-1,lease=0,updated=? WHERE id=? AND owner=? AND state='sending'",
        )
          .bind(Date.now(), id, owner(env))
          .run();
        return;
      }
    } else if (
      mail &&
      id.startsWith("send-away-") &&
      !(await permitted(env, id, mail))
    )
      state = "cancelled";
    else if (mail) {
      const sent = id.startsWith("send-away-")
        ? await send(env, mail, true)
        : await send(env, mail);
      if (sent.id) {
        state = "sent";
        if (mail.remindDays && sent.threadId)
          reminder = await reminderStatements(
            env,
            sent.threadId,
            sent.id,
            mail.subject,
            mail.remindDays,
            Date.now(),
          );
      }
    }
  } catch {
    /* May have reached Gmail. Never resend automatically. */
  }
  await env.DB.batch([
    ...reminder,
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
}

export async function outbox(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT j.id,state,due,value FROM engine_jobs j LEFT JOIN records r ON r.bucket='outbox' AND r.id=j.id WHERE owner=? AND kind='send' AND state IN ('queued','held','uncertain','sending') ORDER BY due LIMIT 30",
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

// Build a bounded series in one transaction. Reusing the compose key cannot
// create more deliveries, even after individual occurrences have been sent.
export async function enqueueSeries(
  env: Env,
  input: unknown,
  key: string,
  due: number,
  days: number,
  count: number,
) {
  const mail = mailSchema.parse(input),
    now = Date.now();
  if (
    !Number.isSafeInteger(due) ||
    due <= now ||
    ![1, 7, 14].includes(days) ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > 12 ||
    due + (count - 1) * days * 86400000 > now + 365 * 86400000
  )
    throw new HTTPException(400, {
      message: "Schedule 2–12 deliveries in the next year.",
    });
  if (new TextEncoder().encode(JSON.stringify(mail)).length * count > 1000000)
    throw new HTTPException(413, {
      message: "Keep all copies together under 1 MB.",
    });
  if ((await get(env, "settings", "main"))?.paused)
    throw new HTTPException(409, { message: "Delivery paused" });
  const prefix = "series-" + key + "-";
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < count; i++) {
    const id = prefix + i;
    statements.push(
      env.DB.prepare(
        "INSERT INTO records(bucket,id,value,at) SELECT 'outbox',?,?,? WHERE NOT EXISTS(SELECT 1 FROM engine_jobs WHERE id=?)",
      ).bind(id, await seal(env, "outbox", id, mail), now, prefix + "0"),
      env.DB.prepare(
        "INSERT INTO engine_jobs(id,owner,kind,priority,state,due,created,updated,max_attempts) SELECT ?,?,'send',10,'queued',?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM engine_jobs WHERE id=?)",
      ).bind(id, owner(env), due + i * days * 86400000, now, now, prefix + "0"),
    );
  }
  // Insert occurrence zero last so its presence gates every statement on retry.
  const first = statements.splice(0, 2);
  const result = await env.DB.batch([...statements, ...first]);
  if (!result[0].meta.changes)
    throw new HTTPException(409, {
      message: "Series already scheduled. Check Outbox.",
    });
  return { state: "queued", count };
}
export async function seriesAction(
  env: Env,
  key: string,
  action: "pause" | "resume" | "cancel",
) {
  const now = Date.now(),
    pattern = "series-" + key + "-%";
  const db = env.DB;
  const updates = [
    db
      .prepare(
        `UPDATE engine_jobs SET state=CASE WHEN ?='resume' AND due<=? THEN 'cancelled' ELSE ? END,updated=?
 WHERE owner=? AND kind='send' AND id LIKE ? AND state IN ('queued','held') AND (?='cancel' OR state=?)`,
      )
      .bind(
        action,
        now,
        action === "resume"
          ? "queued"
          : action === "pause"
            ? "held"
            : "cancelled",
        now,
        owner(env),
        pattern,
        action,
        action === "resume" ? "held" : "queued",
      ),
    db
      .prepare(
        "DELETE FROM records WHERE bucket='outbox' AND id IN (SELECT id FROM engine_jobs WHERE owner=? AND state='cancelled' AND id LIKE ?)",
      )
      .bind(owner(env), pattern),
  ];
  const [result] = await db.batch(updates);
  if (!result.meta.changes)
    throw new HTTPException(409, {
      message: "No matching scheduled deliveries.",
    });
  await audit(env, "Series " + action, String(result.meta.changes));
}
