import { personPolicy } from "./people";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { get, list, open, seal, type Env, type ContextEnv } from "./shared";
import { flushOutbox, outbox, cancel } from "./engineSend";
import {
  plan,
  ruleSchema,
  type Item,
  type Event,
  type EngineSnapshot,
  type Failure,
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
const create = z.strictObject({
  repeat: z
    .strictObject({
      days: z.union([z.literal(1), z.literal(7)]),
      remaining: z.number().int().min(2).max(12),
    })
    .optional(),
  source: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/)
    .optional(),
  rule: ruleSchema.optional(),
  kind: z.enum(["task", "workflow", "rule"]),
  title,
  detail: detail.default(""),
  due: due.nullable().default(null),
});
const change = z.strictObject({
  responsible: z.string().trim().min(1).max(200).optional(),
  rule: ruleSchema.optional(),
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
      ...(item.kind === "rule" && input.rule ? { rule: input.rule } : {}),
      title: input.title ?? item.title,
      ...(item.risk === "commitment" && input.responsible
        ? { responsible: input.responsible }
        : {}),
      detail: input.detail ?? item.detail,
      due: due === undefined ? item.due : due,
    };
  if (
    action === "snooze" &&
    due &&
    due > now &&
    (item.state === "review" || item.state === "active")
  )
    return { ...item, state: "snoozed", due };
  if (item.state === "review") {
    if (action === "approve") return { ...item, state: "active", kind: "task" };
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
) {
  return env.DB.prepare(
    "INSERT OR IGNORE INTO records(bucket,id,value,at) VALUES('events',?,?,?)",
  ).bind(id, await seal(env, "events", id, event), event.at);
}

type SavedEvent = Event & { before?: Item };
async function save(
  env: Env,
  item: Item,
  action: string,
  previous?: string,
  before?: Item,
) {
  const id = crypto.randomUUID();
  const at = Date.now();
  const reversible = before && action !== "undo" && action !== "wake";
  item.revision = reversible ? id : undefined;
  const event: SavedEvent = {
    agent: action === "wake" ? "Scheduler" : "Owner",
    at,
    action,
    result: item.state,
    reason: item.kind + " • " + item.id,
    source: item.source,
    itemId: item.id,
    revision: item.revision,
    previous: before?.state,
    before: reversible ? before : undefined,
  };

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
    (item.state === "active" && item.kind === "workflow" && item.due)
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

  const log = env.DB.prepare(
    "INSERT INTO records(bucket,id,value,at) SELECT 'events',?,?,? WHERE EXISTS (SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
  ).bind(id, await seal(env, "events", id, event), at, item.id, value);
  const [result] = await env.DB.batch([stmt, ...index, log]);
  if (!result.meta.changes) conflict();
}
app.post("/engine/undo", async (c) => {
  const { revision } = z
    .strictObject({ revision: z.uuid() })
    .parse(await c.req.json());
  const event = await get<SavedEvent>(c.env, "events", revision);
  if (
    !event?.before ||
    event.revision !== revision ||
    event.at < Date.now() - 90 * 86400000
  )
    conflict();
  const id = event.before.id;
  const old = await c.env.DB.prepare(
    "SELECT value FROM records WHERE bucket='items' AND id=?",
  )
    .bind(id)
    .first<string>("value");
  if (!old) conflict();
  const current = await open<Item>(c.env, "items", id, old);
  if (current.revision !== revision) conflict();
  const restored = { ...event.before, revision: undefined };
  await save(c.env, restored, "undo", old, current);
  return c.json(restored);
});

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
    if (item.repeat && body.action === "edit" && body.due === null) conflict();
    const next = transition(item, body);
    await save(c.env, next, body.action, old, item);
    return c.json(next);
  }
  if (body.repeat && (body.kind !== "workflow" || !body.due))
    return c.json(
      { error: "Only scheduled review workflows can repeat." },
      400,
    );
  const item: Item = {
    ...body,
    id: crypto.randomUUID(),
    created: Date.now(),
    state: "active",
  };
  await save(c.env, item, "create");
  return c.json(item);
});
app.post("/engine/recover", async (c) => {
  const { id, updated, action } = z
    .strictObject({
      id: z.string().regex(/^mail-[a-zA-Z0-9_-]{1,128}$/),
      updated: z.number().int(),
      action: z.enum(["retry", "dismiss"]),
    })
    .parse(await c.req.json());
  const env = c.env;
  const now = Date.now();
  const owner = env.OWNER_EMAIL || "local";
  const retry = action === "retry";
  if (retry && !(await get(env, "messages", id.slice(5))))
    throw new HTTPException(409, {
      message: "Email no longer cached. Refresh it from Gmail before retrying.",
    });
  const state = retry ? "queued" : "dismissed";
  const eventId = crypto.randomUUID();
  const event: Event = {
    agent: "Owner",
    action,
    result: state,
    source: id.slice(5),
    reason: "Triage failure reviewed",
    at: now,
  };
  const [, result] = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO records(bucket,id,value,at) SELECT 'events',?,?,? FROM engine_jobs WHERE id=? AND owner=? AND kind='triage' AND state='failed' AND updated=?",
    ).bind(
      eventId,
      await seal(env, "events", eventId, event),
      now,
      id,
      owner,
      updated,
    ),
    env.DB.prepare(
      "UPDATE engine_jobs SET state=?,updated=?,due=?,attempts=CASE WHEN ? THEN 0 ELSE attempts END,lease=0,error=NULL WHERE id=? AND owner=? AND kind='triage' AND state='failed' AND updated=?",
    ).bind(state, now, now, Number(retry), id, owner, updated),
  ]);
  if (!result.meta.changes) conflict();
  return c.json({ state });
});
app.get("/engine", async (c) => {
  const env = c.env;
  const [items, events, logs, counts, failed] = await Promise.all([
    list<Item>(env, "items", 200),
    list<SavedEvent>(env, "events", 150),
    list(env, "audit", 100),
    env.DB.prepare(
      "SELECT state,COUNT(*) AS n FROM engine_jobs WHERE owner=? GROUP BY state",
    )
      .bind(env.OWNER_EMAIL || "local")
      .all<{ state: string; n: number }>(),
    env.DB.prepare(
      "SELECT id,updated,attempts,error FROM engine_jobs WHERE owner=? AND kind='triage' AND state='failed' ORDER BY updated DESC LIMIT 30",
    )
      .bind(env.OWNER_EMAIL || "local")
      .all<Failure>(),
  ]);
  const activity: Event[] = [
    ...events.map(({ before, ...event }) => event),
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
  return c.json({
    items,
    activity,
    stats,
    failures: failed.results,
  } satisfies EngineSnapshot);
});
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
  if (latest.state === "snoozed")
    await save(
      env,
      transition(latest, { id: item.id, action: "resume" }),
      "wake",
      old,
    );
  else if (latest.state === "active" && latest.kind === "workflow") {
    // One catch-up review after downtime. Never replay each elapsed interval.
    const now = Date.now();
    const interval = (latest.repeat?.days ?? 1) * 86400000;
    const elapsed = Math.floor((now - latest.due) / interval) + 1;
    const remaining = (latest.repeat?.remaining ?? 1) - elapsed;
    const next = latest.due + elapsed * interval;
    const repeat =
      latest.repeat && remaining > 0 && next <= Date.UTC(2100, 0, 1)
        ? { ...latest.repeat, remaining }
        : undefined;
    const proposal: Item = {
      ...latest,
      repeat: undefined,
      revision: undefined,
      id: "next-" + item.id + (latest.repeat ? "-" + latest.due : ""),
      kind: "attention",
      state: "review",
      title: latest.detail.slice(0, 200) || latest.title,
      detail: "Workflow due • " + latest.title,
      created: Date.now(),
    };
    const completed = await seal(env, "items", item.id, {
      ...latest,
      revision: undefined,
      repeat,
      due: repeat ? next : latest.due,
      state: repeat ? "active" : "completed",
    });
    const eventId = crypto.randomUUID();
    const event = {
      agent: "Scheduler",
      action: "workflow",
      reason: item.id,
      result: "review",
      at: now,
    };
    await env.DB.batch([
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
      repeat
        ? env.DB.prepare(
            "UPDATE records SET at=? WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
          ).bind(next, item.id, item.id, completed)
        : env.DB.prepare(
            "DELETE FROM records WHERE bucket='timers' AND id=? AND EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
          ).bind(item.id, item.id, completed),
      env.DB.prepare(
        "INSERT INTO records(bucket,id,value,at) SELECT 'events',?,?,? WHERE EXISTS(SELECT 1 FROM records WHERE bucket='items' AND id=? AND value=?)",
      ).bind(
        eventId,
        await seal(env, "events", eventId, event),
        now,
        item.id,
        completed,
      ),
    ]);
  }
}

export async function tick(env: Env, includeDelivery = true) {
  const now = Date.now(),
    owner = env.OWNER_EMAIL || "local";
  if ((await get(env, "settings", "main"))?.paused) return;
  if (includeDelivery) await flushOutbox(env);
  const items = await list<Item>(env, "rules", 200);
  const profile = (await get<string>(env, "modes", "active")) ?? "Personal";
  const dueItems = await env.DB.prepare(
    "SELECT id FROM records WHERE bucket='timers' AND at<=? ORDER BY at LIMIT 3",
  )
    .bind(now)
    .all<{ id: string }>();
  for (const item of dueItems.results) await wake(env, item);
  // Create claims from the cache without decrypting or duplicating the message body.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO engine_jobs(id,owner,kind,priority,state,due,created,updated)
 SELECT 'mail-'||id,?,'triage',5,'queued',?,?,? FROM records WHERE bucket='messages' AND NOT EXISTS
 (SELECT 1 FROM engine_jobs j WHERE j.id='mail-'||records.id) ORDER BY at DESC LIMIT 10`,
  )
    .bind(owner, now, now, now)
    .run();
  await env.DB.prepare(
    "UPDATE engine_jobs SET state='failed',error='Exhausted leases' WHERE owner=? AND kind='triage' AND state='running'  AND lease<=? AND attempts>=max_attempts",
  )
    .bind(owner, now)
    .run();
  const jobs = await env.DB.prepare(
    `UPDATE engine_jobs SET state='running',attempts=attempts+1,lease=?,updated=? WHERE id IN (
 SELECT id FROM engine_jobs WHERE owner=? AND kind='triage' AND attempts<max_attempts AND due<=? AND (state='queued' OR (state='running' AND lease<=?))
 ORDER BY priority DESC,due LIMIT 5) RETURNING id,attempts`,
  )
    .bind(now + 120000, now, owner, now, now)
    .all<{ id: string; attempts: number }>();
  for (const { id, attempts } of jobs.results) {
    try {
      const message = await get(env, "messages", id.slice(5));
      const settings = await get(env, "settings", "main");
      if (settings?.paused) {
        await env.DB.prepare(
          "UPDATE engine_jobs SET state='queued',lease=0,attempts=attempts-1 WHERE owner=? AND kind='triage' AND state='running' AND lease=?",
        )
          .bind(owner, now + 120000)
          .run();
        break;
      }
      if (!message) {
        await env.DB.prepare(
          "UPDATE engine_jobs SET state='failed',updated=?,error='Message no longer cached' WHERE id=? AND attempts=? AND state='running'",
        )
          .bind(Date.now(), id, attempts)
          .run();
        continue;
      }
      const statements: D1PreparedStatement[] = [];
      if (
        message &&
        (message.labels.includes("INBOX") || message.labels.includes("SENT")) &&
        !message.labels.some((label: string) =>
          ["SPAM", "TRASH", "DRAFT"].includes(label),
        )
      ) {
        const mode = settings?.mode || "Assisted";
        const contact = await personPolicy(env, message);
        const decision = plan(
          message,
          items,
          mode,
          now,
          profile,
          contact,
          settings?.reviewCategories,
        );
        const { item } = decision;
        if (item)
          statements.push(
            env.DB.prepare(
              "INSERT OR IGNORE INTO records(bucket,id,value,at) VALUES('items',?,?,?)",
            ).bind(item.id, await seal(env, "items", item.id, item), now),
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
                (contact.vip ? " • VIP" : "") +
                (contact.review ? " • review contact" : "") +
                " • attempt " +
                attempts +
                (decision.rule ? " • rule " + decision.rule : ""),
            },
            id,
          ),
        );
      }
      statements.push(
        env.DB.prepare(
          "UPDATE engine_jobs SET state='done',updated=?,error=NULL WHERE id=? AND attempts=?",
        ).bind(Date.now(), id, attempts),
      );
      await env.DB.batch(statements);
    } catch {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE engine_jobs SET state=CASE WHEN attempts>=max_attempts THEN 'failed' ELSE 'queued' END,error='Processing failed',updated=?,due=? WHERE id=? AND attempts=?",
        ).bind(now, now + 60000 * 2 ** attempts, id, attempts),
        await record(env, {
          agent: "Scheduler",
          at: Date.now(),
          source: id.slice(5),
          action: "triage",
          result: "error",
          reason: "Processing failed on attempt " + attempts,
        }),
      ]);
    }
  }
}
