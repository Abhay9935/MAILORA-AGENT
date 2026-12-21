import quotes from "./journeysQuotes";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  get,
  open,
  seal,
  list,
  audit,
  type ContextEnv,
  type Env,
} from "./shared";
import { journeyThread } from "./google";
import { header, type Part } from "./googleMime";
import { dispatchFollowup } from "./engineSend";
import { preset, prioritize, type Profile } from "./modes";
import { categoryOf } from "./enginePolicy";
import { personPolicy } from "./people";
import {
  DAY,
  templates,
  terminal,
  change,
  mailbox,
  type Journey,
} from "./journeysPolicy";

const app = new Hono<ContextEnv>();
app.route("/journeys", quotes);
export default app;
const bucket = "journeys";
const stop = 8640000000000000;
const read = (env: Env, id: string) =>
  env.DB.prepare("SELECT value FROM records WHERE bucket='journeys' AND id=?")
    .bind(id)
    .first<string>("value");
const fail = (message: string): never => {
  throw new HTTPException(409, { message });
};
type Stored = Journey & { connection: string; approvedBody?: string };
function visible({ connection, approvedBody, ...j }: Stored): Journey {
  return j;
}

async function persist(env: Env, j: Stored, previous?: string) {
  const value = await seal(env, bucket, j.id, j);
  const next = terminal.includes(j.state)
    ? stop
    : j.state === "paused"
      ? j.deadline
      : Math.min(j.due, j.deadline);
  const result = await (
    previous
      ? env.DB.prepare(
          "UPDATE records SET value=?,at=? WHERE bucket='journeys' AND id=? AND value=?",
        ).bind(value, next, j.id, previous)
      : env.DB.prepare(
          "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT 'journeys',?,?,? WHERE (SELECT COUNT(*) FROM records WHERE bucket='journeys')<50",
        ).bind(j.id, value, next)
  ).run();
  if (!result.meta.changes)
    return fail(
      "Existing workflow for this recipient, storage full, or concurrent edit. Refresh before trying again.",
    );
  await audit(
    env,
    "Follow-up " + j.state,
    j.run + " • " + j.history.at(-1)?.event,
  );
  return value;
}
function move(
  j: Stored,
  ...args: Parameters<typeof change> extends [Journey, ...infer T] ? T : never
): Stored {
  return { ...change(j, ...args), connection: j.connection };
}
async function quiet(env: Env) {
  const active =
    (await get<Profile["name"]>(env, "modes", "active")) || "Personal";
  const profile = (await get<Profile>(env, "modes", active)) || preset(active);
  return active === "Vacation" || prioritize(profile, []).quiet;
}
async function permits(env: Env, j: Stored) {
  const [settings, grant] = await Promise.all([
    get(env, "settings", "main"),
    get(env, "google", "grant"),
  ]);
  return (
    !!j.connection &&
    grant?.connection === j.connection &&
    !settings?.paused &&
    settings?.mode === "Autonomous" &&
    Date.now() < j.deadline &&
    !(await personPolicy(env, { from: j.to })).review &&
    !(await quiet(env))
  );
}
type Message = {
  id: string;
  internalDate: string;
  labelIds: string[];
  payload: Part;
};
async function inspect(env: Env, j: Journey) {
  const messages: Message[] = (await journeyThread(env, j.threadId)).messages;
  const anchor = messages.findIndex((m) => m.id === j.anchor);
  if (anchor < 0) return "changed";
  if (anchor !== messages.length - 1) {
    return messages
      .slice(anchor + 1)
      .some(
        (m) =>
          !m.labelIds.includes("SENT") &&
          mailbox(header(m.payload, "From")) === j.to,
      )
      ? "answered"
      : "changed";
  }
  for (const message of messages) {
    const h = (name: string) => header(message.payload, name);
    const from = mailbox(h("From")),
      to = mailbox(h("To")),
      owner = env.OWNER_EMAIL.toLowerCase();
    if (
      !((from === owner && to === j.to) || (to === owner && from === j.to)) ||
      ["Cc", "Bcc", "List-Id", "Auto-Submitted", "Reply-To"].some(h) ||
      message.labelIds.some((s) => ["SPAM", "TRASH", "DRAFT"].includes(s))
    )
      return "changed";
  }
  const last = messages[anchor];
  if (
    !last.labelIds.includes("SENT") ||
    mailbox(header(last.payload, "From")) !== env.OWNER_EMAIL.toLowerCase() ||
    header(last.payload, "Subject") !== j.subject ||
    !header(last.payload, "Message-ID")
  )
    return "changed";
  return "ok";
}
const create = z.strictObject({
  source: z.string().regex(/^[\w-]{1,200}$/),
  objective: z.string().trim().min(1).max(200),
  days: z.number().int().min(1).max(14),
  limit: z.number().int().min(1).max(2),
  deadline: z.number().int().positive(),
});
app.get("/journeys", async (c) =>
  c.json(
    (await list<Stored>(c.env, bucket, 50))
      .map(visible)
      .sort((a, b) => b.created - a.created),
  ),
);
app.post("/journeys", async (c) => {
  const input = create.parse(await c.req.json());
  const env = c.env,
    now = Date.now();
  const grant = await get(env, "google", "grant");
  if (!grant?.connection)
    return fail("Reconnect Google before creating a follow-up.");
  const m = await get(env, "messages", input.source);
  const to = m && mailbox(m.to);
  if (
    !to ||
    !m.labels.includes("SENT") ||
    !Number.isSafeInteger(m.date) ||
    m.date < now - DAY * 30 ||
    m.date > now + 300000 ||
    !m.subject ||
    m.subject.length > 180 ||
    /[\r\n]/.test(m.subject) ||
    !z.email().safeParse(to).success ||
    to === env.OWNER_EMAIL.toLowerCase() ||
    ["sensitive", "subscription"].includes(categoryOf(m)) ||
    /\b(?:unsubscribe|offer|otp|code|agreement|reset|bank|legal|password|contract)\b/i.test(
      m.subject + " " + m.body,
    )
  )
    return fail("Choose a recent, routine, single-recipient sent message.");
  const id = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(env.KEY + "|" + to),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const due = Math.max(m.date, now) + input.days * DAY;
  if (input.deadline <= due || input.deadline > now + 60 * DAY)
    return fail(
      "Choose a deadline after the first interval and within 60 days.",
    );
  const j: Stored = {
    ...input,
    id,
    run: crypto.randomUUID(),
    connection: grant.connection,
    version: 1,
    anchor: m.id,
    to,
    threadId: m.threadId,
    subject: m.subject,
    due,
    created: now,
    state: "waiting",
    sent: 0,
    attempts: 0,
    history: [
      {
        at: now,
        event: "Watching sent message. Each follow-up needs explicit approval.",
      },
    ],
  };
  if ((await inspect(env, j)) !== "ok")
    return fail(
      "This thread has changed or is unsuitable. Check the latest message and participants.",
    );
  await persist(env, j);
  return c.json(visible(j));
});
app.post("/journeys/change", async (c) => {
  const b = z
    .strictObject({
      id: z.string().length(64),
      run: z.uuid(),
      version: z.number().int(),
      action: z.enum(["cancel", "pause", "resume", "approve", "remove"]),
      body: z.string().optional(),
      to: z.string().optional(),
    })
    .parse(await c.req.json());
  const env = c.env,
    old = await read(env, b.id);
  if (!old) return fail("Workflow missing.");
  const j = await open<Stored>(env, bucket, b.id, old);
  if (j.run !== b.run || j.version !== b.version)
    return fail("Workflow changed. Review again.");
  if (terminal.includes(j.state)) {
    if (b.action !== "remove" || (j.history.at(-1)?.at || 0) + DAY > Date.now())
      return fail("Keep closed entries for a 24-hour cooldown.");
    await env.DB.prepare(
      "DELETE FROM records WHERE bucket='journeys' AND id=? AND value=?",
    )
      .bind(j.id, old)
      .run();
    return c.json({ ok: true });
  }
  let next: Stored;
  if (j.state === "dispatching")
    return fail("Delivery in progress. Do not resend.");
  if (b.action === "cancel")
    next = move(j, "cancelled", "Owner cancelled remaining steps.");
  else if (b.action === "pause" && j.state !== "paused")
    next = move(j, "paused", "Owner paused and revoked pending approval.");
  else if (b.action === "resume" && j.state === "paused")
    next = move(j, "waiting", "Monitoring resumed.");
  else if (
    b.action === "approve" &&
    ["waiting", "review"].includes(j.state) &&
    j.sent < j.limit &&
    b.body === templates[j.sent] &&
    b.to === j.to
  ) {
    if ((await personPolicy(env, { from: j.to })).review)
      return fail(
        "Contact requires manual review. Use Smart Inbox for this reply.",
      );
    const settings = await get(env, "settings", "main");
    if (
      settings?.paused ||
      settings?.mode !== "Autonomous" ||
      Date.now() >= j.deadline
    )
      return fail(
        "Enable Autonomous mode and resume processing before approving a pending step.",
      );
    next = move(
      { ...j, approvedBody: b.body },
      "authorized",
      "Owner approved message " + (j.sent + 1) + " only.",
      j.state === "review" ? Date.now() : j.due,
    );
  } else return fail("Invalid action for current step.");
  await persist(env, next, old);
  return c.json(visible(next));
});
async function step(env: Env, old: string, j: Stored) {
  const now = Date.now();
  const save = (next: Stored) => persist(env, next, old);
  if (j.state === "dispatching")
    return save(
      move(
        j,
        "escalated",
        "Interrupted delivery. Check Gmail Sent before any manual action.",
      ),
    );
  if (j.deadline <= now)
    return save(move(j, "closed", "Deadline reached. No further messages."));
  if ((await get(env, "google", "grant"))?.connection !== j.connection)
    return save(move(j, "escalated", "Google authorization changed."));
  let evidence;
  try {
    evidence = await inspect(env, j);
  } catch {
    const retry = { ...j, attempts: j.attempts + 1 };
    return save(
      retry.attempts >= 3
        ? move(retry, "escalated", "Thread verification failed three times.")
        : move(
            retry,
            j.state,
            "Verification failed. Will retry.",
            now + 900000 * 2 ** j.attempts,
          ),
    );
  }
  if (evidence === "answered")
    return save(
      move(j, "answered", "Reply observed. Stopped remaining follow-ups."),
    );
  if (evidence !== "ok")
    return save(
      move(
        j,
        "escalated",
        "Thread changed. Please check participants and messages.",
      ),
    );
  if (j.sent >= j.limit)
    return save(
      move(j, "closed", "Response window ended after final follow-up."),
    );
  if (j.state !== "authorized")
    return save(
      move(j, "review", "Waiting for individual approval.", now + DAY),
    );
  if (j.approvedBody !== templates[j.sent])
    return save(
      move(j, "review", "Template changed. Approval withdrawn.", now + DAY),
    );
  if ((await get(env, "settings", "main"))?.mode !== "Autonomous")
    return save(
      move(j, "review", "Mode changed. Approval withdrawn.", now + DAY),
    );
  if (await quiet(env))
    return save(
      move(j, "authorized", "Deferred for quiet hours.", now + 3600000),
    );
  const claimed = move(
    j,
    "dispatching",
    "Checking delivery authorization.",
    now + 300000,
  );
  const token = await save(claimed);
  const result = await dispatchFollowup(
    env,
    "chase-" + j.run + "-" + j.sent,
    {
      to: j.to,
      threadId: j.threadId,
      subject: j.subject,
      body: templates[j.sent],
    },
    j.anchor,
    async () => (await permits(env, j)) && (await read(env, j.id)) === token,
  );
  const next =
    result.state === "sent" && result.message
      ? move(
          { ...claimed, anchor: result.message, sent: j.sent + 1, attempts: 0 },
          "waiting",
          "Sent approved follow-up " + (j.sent + 1) + ". Waiting for reply.",
          Date.now() + j.days * DAY,
        )
      : move(
          claimed,
          "escalated",
          result.state === "blocked"
            ? "Delivery guard blocked dispatch."
            : "Uncertain delivery. Check Gmail Sent. No retries.",
        );
  return persist(env, next, token);
}
export async function advance(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket='journeys' AND at<=? ORDER BY at LIMIT 2",
  )
    .bind(Date.now())
    .all<{ id: string; value: string }>();
  for (const row of rows.results) {
    if ((await get(env, "settings", "main"))?.paused) break;
    await step(
      env,
      row.value,
      await open<Stored>(env, bucket, row.id, row.value),
    );
  }
}
