import { checkReply } from "./google";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { get, list, open, seal, type Env, type ContextEnv } from "./shared";
import { flushOutbox, outbox, cancel } from "./engineSend";
import {
  plan,
  type Item,
  type Event,
  type EngineSnapshot,
} from "./enginePolicy";
export type { Item, Event, EngineSnapshot } from "./enginePolicy";

const app = new Hono<ContextEnv>();
export default app;
const title = z.string().trim().min(1).max(200);
const detail = z.string().trim().max(1000);
const due = z
  .number()
  .int()
  .positive()
  .max(Date.UTC(2100, 0, 1));
const create = z.object({
  source: z
    .string()
    .regex(/^[\w-]{1,1024}$/)
    .optional(),
  promise: z.boolean().optional(),
  dismissed: z.boolean().optional(),
  kind: z.enum(["task", "workflow", "rule"]),
  title,
  detail: detail.default(""),
  sequence: z.array(title).min(2).max(10).optional(),
  due: due.nullable().default(null),
});
const change = z.object({
  id: z.string().min(1).max(300),
  action: z.enum([
    "complete",
    "approve",
    "reject",
    "dismiss",
    "snooze",
    "pause",
    "resume",
    "cancel",
    "edit",
  ]),
  due: due.nullable().optional(),
  title: title.optional(),
  detail: detail.optional(),
});
function conflict(): never {
  throw new HTTPException(409, {
    message: "Item changed or action unavailable. Refresh and try again.",
  });
}

export function transition(
  item: Item,
  input: z.infer<typeof change>,
  now = Date.now(),
): Item {
  const { action, due } = input;
  if (action === "edit" && (item.state === "review" || item.state === "active"))
    return {
      ...item,
      title: input.title ?? item.title,
      detail: input.detail ?? item.detail,
      due:
        due === undefined || (item.replyThread && due === null)
          ? item.due
          : due,
    };
  if (
    action === "snooze" &&
    due &&
    due > now &&
    (item.state === "review" || item.state === "active")
  )
    return { ...item, state: "snoozed", due };
  if (item.state === "review") {
    if (action === "approve")
      return { ...item, replyThread: undefined, state: "active", kind: "task" };
    if (action === "reject" || action === "dismiss")
      return { ...item, state: action === "reject" ? "rejected" : "dismissed" };
  }
  if (item.state === "active") {
    if (action === "complete") return { ...item, state: "completed" };
    if (action === "pause" && ["rule", "workflow"].includes(item.kind))
      return { ...item, state: "paused" };
  }
  if (["snoozed", "paused"].includes(item.state) && action === "resume")
    return {
      ...item,
      state: ["task", "workflow", "rule"].includes(item.kind)
        ? "active"
        : "review",
    };
  if (
    ["snoozed", "paused", "active"].includes(item.state) &&
    action === "cancel"
  )
    return { ...item, state: "cancelled" };
  return conflict();
}

async function record(
  env: Env,
  event: Event,
  id: string = crypto.randomUUID(),
  claim?: { owner: string; attempts: number },
) {
  const value = await seal(env, "events", id, event);
  return claim
    ? env.DB.prepare(
        "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'events',?,?,? WHERE EXISTS (SELECT 1 FROM engine_jobs WHERE id=? AND owner=? AND state='running' AND attempts=?)",
      ).bind(id, value, event.at, id, claim.owner, claim.attempts)
    : env.DB.prepare(
        "INSERT OR IGNORE INTO records(bucket,id,value,at) VALUES('events',?,?,?)",
      ).bind(id, value, event.at);
}

async function save(env: Env, item: Item, action: string, previous?: string) {
  const value = await seal(env, "items", item.id, item);
  const stmt = previous
    ? env.DB.prepare(
        "UPDATE records SET value=?,at=? WHERE bucket='items' AND id=? AND value=?",
      ).bind(value, Date.now(), item.id, previous)
    : env.DB.prepare(
        "INSERT INTO records(bucket,id,value,at) VALUES('items',?,?,?)",
      ).bind(item.id, value, Date.now());
  // A secondary index keeps reminders and rules runnable after they leave the recent feed.
  const indexBucket =
    item.state === "snoozed" ||
    (item.state === "active" &&
      (item.kind === "workflow" || item.replyThread) &&
      item.due)
      ? "timers"
      : item.state === "active" && item.kind === "rule"
        ? "rules"
        : null;
  const index = [
    env.DB.prepare(
      "DELETE FROM records WHERE bucket IN ('timers','rules') AND id=? AND EXISTS (SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
    ).bind(item.id, item.id, value),
  ];
  if (indexBucket)
    index.push(
      env.DB.prepare(
        "INSERT OR REPLACE INTO records(bucket,id,value,at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
      ).bind(
        indexBucket,
        item.id,
        await seal(
          env,
          indexBucket,
          item.id,
          indexBucket === "rules" ? item : item.id,
        ),
        indexBucket === "rules" ? Date.now() : item.due,
        item.id,
        value,
      ),
    );
  const [result] = await env.DB.batch([stmt, ...index]);
  if (!result.meta.changes) conflict();
  await (
    await record(env, {
      agent:
        action === "wake" || action === "reply received"
          ? "Scheduler"
          : "Owner",
      action,
      result: item.state,
      reason: item.kind + " • " + item.id,
      at: Date.now(),
      source: item.source,
    })
  ).run();
}

app.post("/engine", async (c) => {
  const body = z.union([change, create]).parse(await c.req.json());
  if ("action" in body) {
    const old = await c.env.DB.prepare(
      "SELECT value FROM records WHERE bucket='items' AND id=?",
    )
      .bind(body.id)
      .first<string>("value");
    if (!old) conflict();
    const item = await open<Item>(c.env, "items", body.id, old);
    const next = transition(item, body);
    await save(c.env, next, body.action, old);
    return c.json(next);
  }
  if (body.sequence && (body.kind !== "workflow" || !body.due)) conflict();
  if (body.source && body.kind !== "task") conflict();
  if ((body.promise && !body.source) || (body.dismissed && !body.promise))
    conflict();
  const { dismissed, ...fields } = body;
  const item: Item = {
    ...fields,
    id: crypto.randomUUID(),
    created: Date.now(),
    state: dismissed ? "dismissed" : "active",
  };
  await save(c.env, item, "create");
  return c.json(item);
});
export async function readEngine(env: Env) {
  const [items, events, logs, counts] = await Promise.all([
    list<Item>(env, "items", 200),
    list<Event>(env, "events", 150),
    list(env, "audit", 100),
    env.DB.prepare(
      "SELECT state,COUNT(*) AS n FROM engine_jobs WHERE owner=? GROUP BY state",
    )
      .bind(env.OWNER_EMAIL || "local")
      .all<{ state: string; n: number }>(),
  ]);
  const activity: Event[] = [
    ...events,
    ...logs.map((l) => ({
      at: l.at,
      agent: "System",
      action: l.action,
      result: "recorded",
      reason: l.detail,
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 200);
  const stats: Record<string, number> = {
    ...Object.fromEntries(counts.results.map((r) => [r.state, r.n])),
    approvals: activity.filter((e) => e.action === "approve").length,
    rejections: activity.filter((e) => e.action === "reject").length,
    decisions: items.filter((i) => i.state === "review").length,
  };
  return { items, activity, stats } satisfies EngineSnapshot;
}
app.get("/engine", async (c) => c.json(await readEngine(c.env)));
app.post("/engine/tick", async (c) => {
  await tick(c.env);
  return c.json({ ok: true });
});
app.get("/outbox", async (c) => c.json(await outbox(c.env)));
app.post("/outbox", async (c) => {
  const { id } = z
    .object({ id: z.string().max(100) })
    .parse(await c.req.json());
  await cancel(c.env, id);
  return c.json({ ok: true });
});

async function wake(env: Env, item: Pick<Item, "id">) {
  const old = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='items' AND id=?",
  )
    .bind(item.id)
    .first<string>("value");
  if (!old) return;
  const latest = await open<Item>(env, "items", item.id, old);
  if (!latest.due || latest.due > Date.now()) return;
  if (latest.replyThread && latest.source) {
    let status;
    try {
      status = await checkReply(env, latest.replyThread, latest.source);
    } catch {
      // Retry later without blocking other due timers when Google is offline.
      await env.DB.prepare(
        "UPDATE records SET at=? WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
      )
        .bind(Date.now() + 1800000, latest.id, latest.id, old)
        .run();
      return;
    }
    const answered = status === "answered";
    await save(
      env,
      {
        ...latest,
        kind: answered ? "task" : "attention",
        state: answered ? "completed" : "review",
        detail: answered
          ? "Reply received in Gmail."
          : status === "unknown"
            ? "Could not verify the sent message. Check Gmail before following up."
            : "No reply found in this Gmail thread. Review before following up.",
      },
      answered ? "reply received" : "wake",
      old,
    );
    return;
  }
  if (latest.state === "snoozed")
    await save(
      env,
      transition(latest, { id: item.id, action: "resume" }),
      "wake",
      old,
    );
  else if (latest.state === "active" && latest.kind === "workflow") {
    const step = latest.step || 0,
      more = !!latest.sequence && step + 1 < latest.sequence.length;
    const nextDue = Date.now() + 86400000;
    const proposal: Item = {
      ...latest,
      sequence: undefined,
      step: undefined,
      id: "next-" + item.id + "-" + step,
      kind: "attention",
      state: "review",
      title:
        latest.sequence?.[step] || latest.detail.slice(0, 200) || latest.title,
      detail: "Workflow due • " + latest.title,
      created: Date.now(),
    };
    const completed = await seal(env, "items", item.id, {
      ...latest,
      step: step + 1,
      state: more ? "active" : "completed",
      due: more ? nextDue : latest.due,
    });
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE records SET value=?,at=? WHERE bucket='items' AND id=? AND value=?",
      ).bind(completed, Date.now(), item.id, old),
      env.DB.prepare(
        "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'items',?,?,? WHERE EXISTS (SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
      ).bind(
        proposal.id,
        await seal(env, "items", proposal.id, proposal),
        Date.now(),
        item.id,
        completed,
      ),
      more
        ? env.DB.prepare(
            "UPDATE records SET at=? WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
          ).bind(nextDue, item.id, item.id, completed)
        : env.DB.prepare(
            "DELETE FROM records WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
          ).bind(item.id, item.id, completed),
    ]);
    if (results[0].meta.changes)
      await (
        await record(env, {
          agent: "Scheduler",
          action: "workflow step " + (step + 1),
          reason: item.id,
          result: "review",
          at: Date.now(),
        })
      ).run();
  }
}

export async function tick(env: Env) {
  const now = Date.now(),
    owner = env.OWNER_EMAIL || "local";
  if ((await get(env, "settings", "main"))?.paused) return;
  await flushOutbox(env);
  const items = await list<Item>(env, "rules", 200);
  const dueItems = await env.DB.prepare(
    "SELECT id FROM records WHERE bucket='timers' AND at<=? ORDER BY at LIMIT 3",
  )
    .bind(now)
    .all<{ id: string }>();
  for (const item of dueItems.results) {
    try {
      await wake(env, item);
    } catch {
      // The encrypted item remains the source of truth. Only defer a still-due timer.
      await env.DB.prepare(
        "UPDATE records SET at=? WHERE bucket='timers' AND id=? AND at<=?",
      )
        .bind(now + 900000, item.id, now)
        .run();
      await (
        await record(env, {
          agent: "Scheduler",
          action: "Retry in 15 minutes",
          reason: item.id,
          result: "deferred",
          at: now,
        })
      ).run();
    }
  }
  // Create claims from the cache without decrypting or duplicating the message body.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO engine_jobs(id,owner,kind,priority,state,due,created,updated)
 SELECT 'mail-'||id,?,'triage',5,'queued',?,?,? FROM records WHERE bucket='messages' AND at>0 AND NOT EXISTS
 (SELECT 1 FROM engine_jobs j WHERE j.id='mail-'||records.id) ORDER BY at DESC LIMIT 10`,
  )
    .bind(owner, now, now, now)
    .run();
  await env.DB.prepare(
    "UPDATE engine_jobs SET state='failed',error='Exhausted leases' WHERE state='running' AND lease<=? AND attempts>=max_attempts",
  )
    .bind(now)
    .run();
  const jobs = await env.DB.prepare(
    `UPDATE engine_jobs SET state='running',attempts=attempts+1,lease=?,updated=? WHERE id IN (
 SELECT id FROM engine_jobs WHERE owner=? AND kind='triage' AND attempts<max_attempts AND due<=? AND (state='queued' OR (state='running' AND lease<=?))
 ORDER BY priority DESC,due LIMIT 5) RETURNING id,attempts`,
  )
    .bind(now + 120000, now, owner, now, now)
    .all<{ id: string; attempts: number }>();
  for (const [index, { id, attempts }] of jobs.results.entries()) {
    try {
      const message = await get(env, "messages", id.slice(5));
      const settings = await get(env, "settings", "main");
      if (settings?.paused) {
        // Claimed work has not started. A pause is not a processing failure:
        // return this and the rest of the batch without spending retry budget.
        // The attempt guard keeps a stale worker from releasing a newer lease.
        await env.DB.batch(
          jobs.results
            .slice(index)
            .map((job) =>
              env.DB.prepare(
                "UPDATE engine_jobs SET state='queued',attempts=attempts-1,lease=0,updated=? WHERE id=? AND owner=? AND state='running' AND attempts=?",
              ).bind(Date.now(), job.id, owner, job.attempts),
            ),
        );
        break;
      }
      const statements: D1PreparedStatement[] = [];
      if (
        message &&
        message.labels.includes("INBOX") &&
        !message.labels.some((label: string) =>
          ["SENT", "SPAM", "TRASH", "DRAFT"].includes(label),
        )
      ) {
        const mode = settings?.mode || "Manual";
        const decision = plan(message, items, mode, now);
        const { item } = decision;
        if (item)
          statements.push(
            env.DB.prepare(
              "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'items',?,?,? WHERE EXISTS (SELECT 1 FROM engine_jobs WHERE id=? AND owner=? AND state='running' AND attempts=?)",
            ).bind(
              item.id,
              await seal(env, "items", item.id, item),
              now,
              id,
              owner,
              attempts,
            ),
          );
        statements.push(
          await record(
            env,
            {
              at: now,
              agent: "Inbox",
              action: decision.category,
              source: message.id,
              result:
                item?.state || (decision.proposed ? "shadow" : "classified"),
              reason:
                mode +
                " • attempt " +
                attempts +
                (decision.rule ? " • rule " + decision.rule : ""),
            },
            id,
            { owner, attempts },
          ),
        );
      }
      statements.push(
        env.DB.prepare(
          "UPDATE engine_jobs SET state='done',updated=?,error=NULL WHERE id=? AND owner=? AND state='running' AND attempts=?",
        ).bind(Date.now(), id, owner, attempts),
      );
      await env.DB.batch(statements);
    } catch {
      await env.DB.prepare(
        "UPDATE engine_jobs SET state=CASE WHEN attempts>=max_attempts THEN 'failed' ELSE 'queued' END,error='Processing failed',updated=?,due=? WHERE id=? AND owner=? AND state='running' AND attempts=?",
      )
        .bind(now, now + 60000 * 2 ** attempts, id, owner, attempts)
        .run();
    }
  }
}
