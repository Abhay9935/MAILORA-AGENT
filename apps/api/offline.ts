import { Hono } from "hono";
import { z } from "zod";
import { list, open, seal, type ContextEnv } from "./shared";

// Private MailOS drafts. These records never enter the Gmail or delivery queues.
const app = new Hono<ContextEnv>();
const bucket = "offlineDraft";
const draft = z
  .object({
    id: z.uuid(),
    revision: z.uuid(),
    to: z.string().max(512),
    subject: z.string().max(512),
    body: z.string().max(10000),
  })
  .strict();
const write = z
  .object({ draft, base: z.uuid().nullable(), workspace: z.uuid() })
  .strict();

// Erasing records invalidates queued requests from other devices and old backups.
app.post("/offline/enable", async (c) => {
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO records VALUES('offlineWorkspace','main',?,?)",
  )
    .bind(crypto.randomUUID(), Date.now())
    .run();
  const workspace = await c.env.DB.prepare(
    "SELECT value FROM records WHERE bucket='offlineWorkspace' AND id='main'",
  ).first<string>("value");
  return c.json({ workspace });
});
app.get("/offline/drafts", async (c) => c.json(await list(c.env, bucket, 20)));
app.post("/offline/drafts", async (c) => {
  const { draft: next, base, workspace } = write.parse(await c.req.json());
  const { id, revision } = next;
  const previous = await c.env.DB.prepare(
    "SELECT value FROM records WHERE bucket=? AND id=?",
  )
    .bind(bucket, id)
    .first<string>("value");
  const current = previous
    ? await open<z.infer<typeof draft>>(c.env, bucket, id, previous)
    : null;
  const conflict = () =>
    c.json(
      {
        error: "Workspace or draft changed. Your local edits are still saved.",
      },
      409,
    );
  if (current?.revision === revision) {
    if (
      current.to !== next.to ||
      current.subject !== next.subject ||
      current.body !== next.body
    )
      return conflict();
    return c.json({ revision });
  }
  if ((current?.revision ?? null) !== base) return conflict();
  const value = await seal(c.env, bucket, id, next);
  // Compare encrypted versions in the same statement as the write. Never
  // recreate a missing draft when an edit was based on a previous version.
  const result = await c.env.DB.prepare(
    `INSERT INTO records(bucket,id,value,at)
       SELECT ?,?,?,? WHERE EXISTS (
         SELECT 1 FROM records WHERE bucket='offlineWorkspace' AND id='main' AND value=?
       ) AND (? IS NULL OR EXISTS (SELECT 1 FROM records WHERE bucket=? AND id=?))
       ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value,at=excluded.at
       WHERE records.value=?`,
  )
    .bind(bucket, id, value, Date.now(), workspace, base, bucket, id, previous)
    .run();
  return result.meta.changes ? c.json({ revision }) : conflict();
});
export default app;
