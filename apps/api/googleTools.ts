import { Hono } from "hono";
import { z } from "zod";
import { audit, list, seal, type ContextEnv } from "./shared";
import { addressKey } from "./people";

const tools = new Hono<ContextEnv>();
export default tools;

// These are owner-written snippets, kept separately from provider messages.
// A saved template is immutable. Saving a variant never overwrites another tab.
const template = z.strictObject({
  name: z.string().trim().min(1).max(64),
  subject: z
    .string()
    .max(180)
    .regex(/^[^\r\n]*$/),
  body: z
    .string()
    .max(8000)
    .refine((value) => !!value.trim()),
  rich: z.boolean(),
});
export type MailTemplate = z.infer<typeof template> & { id: string };
const maxTemplates = 20;
const bucket = async (kind: string, email: string) =>
  kind + ":" + (await addressKey(email.toLowerCase()));

tools.get("/templates", async (c) => {
  const key = await bucket("templates", c.env.OWNER_EMAIL);
  return c.json(await list<MailTemplate>(c.env, key, maxTemplates));
});
tools.post("/templates", async (c) => {
  const input = z
    .union([template, z.strictObject({ remove: z.uuid() })])
    .parse(await c.req.json());
  const key = await bucket("templates", c.env.OWNER_EMAIL);
  const db = c.env.DB;
  if ("remove" in input) {
    await db
      .prepare("DELETE FROM records WHERE bucket=? AND id=?")
      .bind(key, input.remove)
      .run();
    await audit(c.env, "Mail template", "Removed");
  } else {
    const id = crypto.randomUUID();
    const cipher = await seal(c.env, key, id, { ...input, id });
    const result = await db
      .prepare(
        "INSERT INTO records(bucket,id,value,at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM records WHERE bucket=?) < ?",
      )
      .bind(key, id, cipher, Date.now(), key, maxTemplates)
      .run();
    if (!result.meta.changes)
      return c.json({ error: "Remove a template before saving more." }, 409);
    await audit(c.env, "Mail template", "Saved");
  }
  return c.json({ ok: true });
});

// A pin records only an existing primary message ID. It never extends mail
// retention, sends mail, changes labels or triggers a provider request.
tools.get("/pins", async (c) => {
  const key = await bucket("pins", c.env.OWNER_EMAIL);
  const rows = await c.env.DB.prepare(
    "SELECT p.id FROM records p JOIN records m ON m.bucket='messages' AND m.id=p.id WHERE p.bucket=? ORDER BY p.at DESC LIMIT 100",
  )
    .bind(key)
    .all<{ id: string }>();
  return c.json(rows.results.map((row) => row.id));
});
tools.post("/pins", async (c) => {
  const { id, pinned } = z
    .strictObject({
      id: z.string().regex(/^[\w-]{1,1024}$/),
      pinned: z.boolean(),
    })
    .parse(await c.req.json());
  const key = await bucket("pins", c.env.OWNER_EMAIL);
  const db = c.env.DB;
  if (!pinned) {
    await db
      .prepare("DELETE FROM records WHERE bucket=? AND id=?")
      .bind(key, id)
      .run();
  } else {
    const [, result] = await db.batch([
      db
        .prepare(
          "DELETE FROM records WHERE bucket=? AND NOT EXISTS (SELECT 1 FROM records m WHERE m.bucket='messages' AND m.id=records.id)",
        )
        .bind(key),
      db
        .prepare(
          "INSERT OR REPLACE INTO records(bucket,id,value,at) SELECT ?,id,'',? FROM records WHERE bucket='messages' AND id=? AND (SELECT count(*) FROM records WHERE bucket=? AND id<>?)<100",
        )
        .bind(key, Date.now(), id, key, id),
    ]);
    if (!result.meta.changes)
      return c.json(
        { error: "Message uncached or 100-pin limit reached." },
        409,
      );
  }
  return c.json({ ok: true });
});
