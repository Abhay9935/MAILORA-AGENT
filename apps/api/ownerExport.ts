import { z } from "zod";
import { Hono } from "hono";
import { open, type ContextEnv } from "./shared";
import { addressKey } from "./people";
const app = new Hono<ContextEnv>();
export default app;
// This list is deliberately closed. Never include token, session, push,
// pairing, connector or provider message stores in a portable owner export.
const input = z.strictObject({
  section: z.enum([
    "settings",
    "modes",
    "people",
    "memory",
    "items",
    "offlineDraft",
    "subscriptions",
    "templates",
  ]),
  after: z.string().max(512).default(""),
});
app.post("/export", async (c) => {
  const { section, after } = input.parse(await c.req.json());
  const bucket =
    section === "templates"
      ? "templates:" +
        (await addressKey((c.env.OWNER_EMAIL || "").toLowerCase()))
      : section;
  const { results } = await c.env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket=? AND id>? ORDER BY id LIMIT 41",
  )
    .bind(bucket, after)
    .all<{ id: string; value: string }>();
  const page = results.slice(0, 40);
  const records = await Promise.all(
    page.map((row) => open(c.env, bucket, row.id, row.value)),
  );
  return c.json({
    records:
      section === "memory"
        ? records.filter((r) => !r.expires || r.expires > Date.now())
        : records,
    next: results.length > 40 ? page.at(-1)!.id : null,
  });
});
