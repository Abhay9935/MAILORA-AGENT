import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { audit, get, list, seal, type ContextEnv, type Env } from "./shared";
import { sensitive } from "./aiPolicy";
const app = new Hono<ContextEnv>();
const change = z
  .object({
    id: z.uuid().optional(),
    text: z.string().trim().min(1).max(500).optional(),
    contact: z.email().max(254).toLowerCase().optional(),
    expires: z.number().int().positive().optional(),
    version: z.uuid().optional(),
    feedback: z.uuid().optional(),
    confirmed: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.id || v.text);
export type Memory = {
  id: string;
  text: string;
  contact?: string;
  expires?: number;
  at: number;
  version?: string;
  feedback?: string;
};
export function address(from: string) {
  const raw = from.trim().match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? from.trim();
  return z.email().safeParse(raw).data?.toLowerCase();
}
export async function expire(env: Env) {
  const all = await list<Memory>(env, "memory", 100);
  const expired = all.filter((m) => m.expires && m.expires <= Date.now());
  if (expired.length) {
    await env.DB.batch([
      ...expired.map((m) =>
        env.DB.prepare(
          "DELETE FROM records WHERE bucket='memory' AND id=? AND at=?",
        ).bind(m.id, m.at),
      ),
      env.DB.prepare("DELETE FROM ai_job"),
    ]);
  }
  return all.filter((m) => !m.expires || m.expires > Date.now());
}
export function personalized(all: Memory[], from?: string) {
  const contact = from && address(from);
  return all
    .filter((m) => !m.contact || m.contact === contact)
    .sort((a, b) => Number(!!b.contact) - Number(!!a.contact))
    .slice(0, 8)
    .map((m) => (m.contact ? "For this contact: " : "") + m.text.slice(0, 180));
}
app.get("/memory", async (c) => c.json(await expire(c.env)));
app.post("/memory", async (c) => {
  const env = c.env;
  const data = change.parse(await c.req.json());
  const conflict = () => {
    throw new HTTPException(409, {
      message: "Preference changed. Refresh and review before saving.",
    });
  };
  const id = data.id ?? crypto.randomUUID();
  const previous = data.id ? await get<Memory>(env, "memory", id) : null;
  if (
    data.id &&
    (!previous || (data.version && data.version !== previous.version))
  )
    conflict();
  if (data.expires && data.expires <= Date.now())
    throw new HTTPException(400, {
      message: "Choose a future expiration date.",
    });
  if (data.text && (data.feedback || sensitive(data.text)) && !data.confirmed)
    throw new HTTPException(400, {
      message: "Confirm this preference before saving.",
    });
  if (
    data.feedback &&
    !(await env.DB.prepare(
      "SELECT id FROM ai_job WHERE id=? AND at>? AND state IN ('rules','cloud','local')",
    )
      .bind(data.feedback, Date.now() - 86400000)
      .first())
  )
    conflict();
  const at = Math.max(Date.now(), (previous?.at ?? 0) + 1);
  const value = {
    id,
    text: data.text,
    at,
    version: crypto.randomUUID(),
    contact: data.contact,
    expires: data.expires,
    feedback: data.feedback ?? previous?.feedback,
  };
  const cipher = await seal(env, "memory", id, value);
  const db = env.DB;
  if (previous) {
    const query = data.text
      ? db
          .prepare(
            "UPDATE records SET value=?,at=? WHERE bucket='memory' AND id=? AND at=? RETURNING id",
          )
          .bind(cipher, at, id, previous.at)
      : db
          .prepare(
            "DELETE FROM records WHERE bucket='memory' AND id=? AND at=? RETURNING id",
          )
          .bind(id, previous.at);
    if (!(await query.first())) conflict();
    await db.prepare("DELETE FROM ai_job").run();
  } else {
    if (
      !(await db
        .prepare(
          "INSERT INTO records(bucket,id,value,at) SELECT 'memory',?,?,? WHERE (SELECT COUNT(*) FROM records WHERE bucket='memory')<100 RETURNING id",
        )
        .bind(id, cipher, at)
        .first())
    )
      throw new HTTPException(409, {
        message: "Memory is full. Delete an entry and retry.",
      });
  }
  await audit(
    env,
    "Memory",
    !data.text
      ? "Removed preference"
      : data.feedback
        ? "Approved feedback"
        : "Saved preference",
  );
  return c.json({ ok: true });
});
export default app;
