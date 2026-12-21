import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { audit, get, list, open, seal, type ContextEnv } from "./shared";
const app = new Hono<ContextEnv>();
export default app;
// Canonical integer minor units only. No parsing prices out of untrusted emails.
const amount = z.number().int().nonnegative().max(99999999999);
const create = z.strictObject({
  title: z.string().trim().min(1).max(150),
  currency: z.enum(["INR", "USD", "EUR", "GBP"]),
  side: z.enum(["buy", "sell"]),
  limit: amount,
  quote: amount,
  source: z
    .string()
    .regex(/^[\w-]{1,200}$/)
    .optional(),
});
const update = z.strictObject({
  id: z.uuid(),
  revision: z.number().int(),
  action: z.enum(["quote", "close", "delete"]),
  quote: amount.optional(),
});
export type Deal = Omit<z.infer<typeof create>, "quote"> & {
  id: string;
  revision: number;
  closed: boolean;
  quotes: { value: number; at: number }[];
};
export function assess(deal: Deal) {
  const difference = deal.quotes.at(-1)!.value - deal.limit;
  const excess = deal.side === "buy" ? difference : -difference;
  return { excess: Math.max(0, excess), review: excess > 0 };
}
app.get("/quotes", async (c) =>
  c.json(
    (await list<Deal>(c.env, "quotes", 100)).map((d) => ({
      ...d,
      ...assess(d),
    })),
  ),
);
app.post("/quotes", async (c) => {
  const env = c.env,
    body = z.union([create, update]).parse(await c.req.json());
  const now = Date.now();
  if (!("action" in body)) {
    const { quote, ...fields } = body;
    if (body.source && !(await get(env, "messages", body.source)))
      throw new HTTPException(404, {
        message: "Source message no longer cached.",
      });
    const deal: Deal = {
      ...fields,
      id: crypto.randomUUID(),
      revision: 1,
      closed: false,
      quotes: [{ value: quote, at: now }],
    };
    const created = await env.DB.prepare(
      "INSERT INTO records(bucket,id,value,at) SELECT 'quotes',?,?,? WHERE (SELECT COUNT(*) FROM records WHERE bucket='quotes')<100",
    )
      .bind(deal.id, await seal(env, "quotes", deal.id, deal), now)
      .run();
    if (!created.meta.changes)
      throw new HTTPException(409, {
        message: "Remove a closed negotiation first.",
      });
    await audit(env, "Negotiation tracked", deal.id);
    return c.json({ ...deal, ...assess(deal) });
  }
  const value = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='quotes' AND id=?",
  )
    .bind(body.id)
    .first<string>("value");
  if (!value) throw new HTTPException(404, { message: "Negotiation missing." });
  const deal = await open<Deal>(env, "quotes", body.id, value);
  if (
    body.revision !== deal.revision ||
    deal.closed !== (body.action === "delete")
  )
    throw new HTTPException(409, {
      message: "Check current negotiation state.",
    });
  if (body.action === "quote") {
    if (body.quote === undefined || deal.quotes.length >= 50)
      throw new HTTPException(400, {
        message: "Record up to 50 prices per negotiation.",
      });
    deal.quotes.push({ value: body.quote, at: now });
  }
  deal.closed = body.action === "close";
  deal.revision++;
  const result = await (
    body.action === "delete"
      ? env.DB.prepare(
          "DELETE FROM records WHERE bucket='quotes' AND id=? AND value=?",
        ).bind(body.id, value)
      : env.DB.prepare(
          "UPDATE records SET value=?,at=? WHERE bucket='quotes' AND id=? AND value=?",
        ).bind(await seal(env, "quotes", body.id, deal), now, body.id, value)
  ).run();
  if (!result.meta.changes)
    throw new HTTPException(409, {
      message: "Negotiation changed. Refresh first.",
    });
  await audit(env, "Negotiation " + body.action, deal.id);
  return c.json({ ok: true });
});
