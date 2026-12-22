import { Hono } from "hono";
import { z } from "zod";
import { get, put, del, type Env, type ContextEnv } from "./shared";
import { modify, searchMail } from "./google";
const app = new Hono<ContextEnv>().basePath("/cleanup");
export default app;
const day = 86400000;
type Candidate = {
  id: string;
  subject: string;
  from: string;
  labels: string[];
  date: number;
};
export function eligible(m: Candidate, now = Date.now()) {
  return (
    m.date > 0 &&
    m.date < now - 30 * day &&
    m.labels.includes("INBOX") &&
    m.labels.includes("CATEGORY_PROMOTIONS") &&
    !m.labels.some((l) =>
      [
        "UNREAD",
        "STARRED",
        "IMPORTANT",
        "TRASH",
        "SPAM",
        "SENT",
        "DRAFT",
      ].includes(l),
    )
  );
}
async function candidates(env: Env) {
  const { messages } = await searchMail(
    env,
    "in:inbox is:read category:promotions older_than:30d -is:starred -is:important -is:snoozed",
  );
  const snoozed = await env.DB.prepare(
    "SELECT id FROM records WHERE bucket='snooze' AND at>?",
  )
    .bind(Date.now())
    .all<{ id: string }>();
  const excluded = new Set(snoozed.results.map((row) => row.id));
  return messages
    .filter((m) => eligible(m) && !excluded.has(m.id))
    .slice(0, 5)
    .map(({ id, subject, from }) => ({ id, subject, from }));
}
type Undo = { ids: string[]; at: number };
async function archive(env: Env, ids: string[]) {
  if (!ids.length || (await get(env, "settings", "main"))?.paused) return false;
  // Save recovery information before asking Gmail to remove the Inbox label.
  await put(env, "google", "cleanupUndo", { ids, at: Date.now() });
  await modify(env, { ids, remove: ["INBOX"] });
  return true;
}
export async function dailyCleanup(env: Env) {
  const run = await get<number>(env, "google", "cleanupDue");
  if (!run || Date.now() < run) return;
  const rows = await candidates(env);
  if ((await get(env, "google", "cleanupDue")) !== run) return;
  await put(env, "google", "cleanupDue", Date.now() + day);
  await archive(
    env,
    rows.map((m) => m.id),
  );
}
app.get("/", async (c) => {
  const undo = await get<Undo>(c.env, "google", "cleanupUndo");
  return c.json({
    due: await get(c.env, "google", "cleanupDue"),
    count: undo?.ids.length || 0,
    at: undo?.at,
  });
});
app.post("/preview", async (c) => {
  const rows = await candidates(c.env);
  const key = crypto.randomUUID();
  await put(c.env, "google", "cleanupPreview", {
    key,
    ids: rows.map((m) => m.id),
    expires: Date.now() + 600000,
  });
  return c.json({ key, rows });
});
app.post("/apply", async (c) => {
  const { key, daily } = z
    .object({ key: z.uuid(), daily: z.boolean() })
    .parse(await c.req.json());
  const preview = await get(c.env, "google", "cleanupPreview");
  if (preview?.key !== key || preview.expires < Date.now())
    return c.json({ error: "Preview again first." }, 409);
  if ((await get(c.env, "settings", "main"))?.paused)
    return c.json({ error: "Agents paused." }, 409);
  const rows = await candidates(c.env);
  const ids = rows.map((m) => m.id).filter((id) => preview.ids.includes(id));
  await del(c.env, "google", "cleanupPreview");
  if (ids.length && !(await archive(c.env, ids)))
    return c.json({ error: "Cleanup paused." }, 409);
  if (daily) await put(c.env, "google", "cleanupDue", Date.now() + day);
  return c.json({ count: ids.length });
});
app.post("/stop", async (c) => {
  await del(c.env, "google", "cleanupDue");
  return c.json({ ok: true });
});
app.post("/undo", async (c) => {
  const undo = await get<Undo>(c.env, "google", "cleanupUndo");
  if (!undo || undo.at !== (await c.req.json<{ at: number }>()).at)
    return c.json({ error: "Refresh the last batch." }, 409);
  await del(c.env, "google", "cleanupDue");
  await modify(c.env, { ids: undo.ids, add: ["INBOX"] });
  await del(c.env, "google", "cleanupUndo");
  return c.json({ ok: true });
});
