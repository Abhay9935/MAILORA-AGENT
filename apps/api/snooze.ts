import { Hono } from "hono";
import { z } from "zod";
import { type Env, type ContextEnv, audit, put, get, del } from "./shared";

const app = new Hono<ContextEnv>();
export default app;

app.get("/signature", async (c) =>
  c.json({ text: (await get<string>(c.env, "settings", "signature")) ?? "" }),
);
app.post("/signature", async (c) => {
  const { text } = z
    .object({ text: z.string().trim().max(1500) })
    .parse(await c.req.json());
  if (text) await put(c.env, "settings", "signature", text);
  else await del(c.env, "settings", "signature");
  await audit(c.env, "Signature", text ? "Saved" : "Removed");
  return c.json({ text });
});

// Only metadata lives here. records.at holds a deadline instead of creation time.
// No body, subject, email address, or authentication data is copied.
export async function readSnoozes(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT id,at FROM records WHERE bucket='snooze' AND at>?",
  )
    .bind(Date.now())
    .all<{ id: string; at: number }>();
  return Object.fromEntries(rows.results.map((row) => [row.id, row.at]));
}
app.get("/snooze", async (c) => c.json(await readSnoozes(c.env)));
export function parseSnooze(input: unknown, now: number) {
  return z
    .object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
      until: z
        .number()
        .int()
        .gt(now)
        .max(now + 365 * 86400000)
        .nullable(),
    })
    .parse(input);
}
app.post("/snooze", async (c) => {
  const now = Date.now();
  const { id, until } = parseSnooze(await c.req.json(), now);
  const db = c.env.DB;
  if (until === null) await del(c.env, "snooze", id);
  else {
    const [_, result] = await db.batch([
      db
        .prepare("DELETE FROM records WHERE bucket='snooze' AND at<=?")
        .bind(now),
      db
        .prepare(
          "INSERT OR REPLACE INTO records(bucket,id,value,at) SELECT 'snooze',id,'',? FROM records WHERE bucket='messages' AND id=?",
        )
        .bind(until, id),
    ]);
    if (!result.meta.changes)
      return c.json({ error: "Message is no longer cached." }, 404);
  }
  await audit(c.env, until ? "Message snoozed" : "Snooze cleared", id);
  return c.json({ id, until });
});
