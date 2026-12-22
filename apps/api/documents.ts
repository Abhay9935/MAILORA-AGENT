import { Hono } from "hono";
import { z } from "zod";
import { open, seal, get, type ContextEnv } from "./shared";
import { categories } from "../docCategories";
import { digest } from "./workspaces";
const app = new Hono<ContextEnv>();
export default app;
const bucket = "fileCategories";
const key = z.string().regex(/^[a-f0-9]{64}$/);
type Labels = Record<string, string>;
app.get("/file-category/:key", async (c) => {
  const id = await digest(
    JSON.stringify([c.env.WORKSPACE, key.parse(c.req.param("key"))]),
  );
  return c.json((await get<Labels>(c.env, bucket, id)) || {});
});
app.post("/file-category/:key", async (c) => {
  const id = await digest(
    JSON.stringify([c.env.WORKSPACE, key.parse(c.req.param("key"))]),
  );
  const { file, value } = z
    .object({ file: key, value: z.union([z.enum(categories), z.literal("")]) })
    .parse(await c.req.json());
  // Keep one encrypted row per message. Compare the old ciphertext before writing.
  const db = c.env.DB;
  for (let retry = 0; retry < 3; retry++) {
    const raw = await db
      .prepare("SELECT value FROM records WHERE bucket=? AND id=?")
      .bind(bucket, id)
      .first<string>("value");
    const labels = raw ? await open<Labels>(c.env, bucket, id, raw) : {};
    if (value) labels[file] = value;
    else delete labels[file];
    const count = Object.keys(labels).length;
    if (count > 100)
      return c.json({ error: "Too many categories on one message." }, 400);
    if (!count && !raw) return c.json({});
    const result = count
      ? await db
          .prepare(
            "INSERT INTO records(bucket,id,value,at) VALUES(?,?,?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value,at=excluded.at WHERE records.value=?",
          )
          .bind(
            bucket,
            id,
            await seal(c.env, bucket, id, labels),
            Date.now(),
            raw,
          )
          .run()
      : await db
          .prepare("DELETE FROM records WHERE bucket=? AND id=? AND value=?")
          .bind(bucket, id, raw)
          .run();
    if (result.meta.changes) return c.json(labels);
  }
  return c.json({ error: "Refresh and retry." }, 409);
});
