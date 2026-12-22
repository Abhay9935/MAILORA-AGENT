import { Hono } from "hono";
import { z } from "zod";
import { open, list, seal, type ContextEnv } from "./shared";
import { digest } from "./workspaces";

const app = new Hono<ContextEnv>();
export default app;
const email = z.email().max(254).toLowerCase();
const profile = z.object({
  name: z.string().trim().min(1).max(120),
  organization: z.string().trim().max(120),
  source: z
    .string()
    .regex(/^[\w-]{1,1024}$/)
    .optional(),
  notes: z.string().trim().max(1000),
});
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), email, profile }),
  z.object({ action: z.literal("dismiss"), email }),
  z.object({ action: z.literal("restore"), email }),
  z.object({ action: z.literal("remove"), email }),
]);
export type ContactRecord = {
  email: string;
  profile?: z.infer<typeof profile>;
  dismissed?: boolean;
  version: string;
};
const bucket = "relationships";
const limit = 500;
app.get("/relationships", async (c) =>
  c.json(await list<ContactRecord>(c.env, bucket, limit)),
);
app.post("/relationships", async (c) => {
  const input = await c.req.json();
  const data = command.parse(input);
  const { version } = z.object({ version: z.uuid().optional() }).parse(input);
  const id = await digest([c.env.WORKSPACE || "admin", data.email].join(":"));
  const db = c.env.DB;
  const raw = await db
    .prepare("SELECT value FROM records WHERE bucket=? AND id=?")
    .bind(bucket, id)
    .first<string>("value");
  const old = raw ? await open<ContactRecord>(c.env, bucket, id, raw) : null;
  const conflict = () =>
    c.json({ error: "Contact changed. Refresh before editing again." }, 409);
  if (version !== old?.version) return conflict();
  const next: ContactRecord = {
    ...old,
    email: data.email,
    version: crypto.randomUUID(),
  };
  if (data.action === "save") next.profile = data.profile;
  if (data.action === "remove") delete next.profile;
  if (data.action === "dismiss") next.dismissed = true;
  if (data.action === "restore") delete next.dismissed;
  // Check the original ciphertext so another tab cannot silently overwrite an edit.
  if (raw) {
    const result =
      next.profile || next.dismissed
        ? await db
            .prepare(
              "UPDATE records SET value=?,at=? WHERE bucket=? AND id=? AND value=?",
            )
            .bind(
              await seal(c.env, bucket, id, next),
              Date.now(),
              bucket,
              id,
              raw,
            )
            .run()
        : await db
            .prepare("DELETE FROM records WHERE bucket=? AND id=? AND value=?")
            .bind(bucket, id, raw)
            .run();
    if (!result.meta.changes) return conflict();
  } else if (next.profile || next.dismissed) {
    const result = await db
      .prepare(
        "INSERT OR IGNORE INTO records(bucket,id,value,at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM records WHERE bucket=?)<?",
      )
      .bind(
        bucket,
        id,
        await seal(c.env, bucket, id, next),
        Date.now(),
        bucket,
        limit,
      )
      .run();
    if (!result.meta.changes)
      return c.json(
        {
          error:
            "Refresh contacts. If the 500-entry limit is full, remove an entry first.",
        },
        409,
      );
  }
  return c.json({ ok: true });
});
