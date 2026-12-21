import { Hono } from "hono";
import { z } from "zod";
import { type ContextEnv, audit, put, get, del } from "./shared";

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
