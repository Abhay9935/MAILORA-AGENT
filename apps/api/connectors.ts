import { Hono } from "hono";
import { z } from "zod";
import { audit, del, get, list, open, seal, type ContextEnv } from "./shared";
import { ProviderError, type Evidence, type Failure } from "./connectorsHttp";
import { github } from "./connectorsGithub";
import { slack } from "./connectorsSlack";
import { notion } from "./connectorsNotion";
import { telegram } from "./connectorsTelegram";

const providers = { github, slack, notion, telegram };
const name = z.enum(["github", "slack", "notion", "telegram"]);
const change = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("connect"),
    target: z.string().trim().max(180),
    token: z.string().trim().max(320),
  }),
  z.strictObject({
    action: z.literal("read"),
    issue: z
      .string()
      .regex(/^[1-9]\d{0,9}$/)
      .optional(),
  }),
  z.strictObject({ action: z.literal("disconnect") }),
]);
export type Provider = keyof typeof providers;
export type Connection = {
  id: Provider;
  target: string;
  state: Failure | "Connected" | "Checking access";
  checked: number;
  retryAt: number;
  saved: boolean;
};
type RecordValue = Omit<Connection, "saved"> & { token?: string };
function status({
  id,
  target,
  state,
  checked,
  retryAt,
  token,
}: RecordValue): Connection {
  return { id, target, state, checked, retryAt, saved: !!token };
}
const app = new Hono<ContextEnv>().basePath("/connectors");
export default app;
app.get("/", async (c) =>
  c.json((await list<RecordValue>(c.env, "connector", 4)).map(status)),
);
app.post("/:provider", async (c) => {
  const id = name.safeParse(c.req.param("provider"));
  const parsed = change.safeParse(await c.req.json());
  if (!id.success || !parsed.success)
    return c.json({ error: "Invalid connection request." }, 400);
  const provider = id.data;
  const adapter = providers[provider];
  const input = parsed.data;
  if (input.action === "disconnect") {
    await del(c.env, "connector", provider);
    await audit(c.env, "Disconnect", provider + " local access removed");
    return c.json({ ok: true });
  }
  if ((await get(c.env, "settings", "main"))?.paused)
    return c.json({ error: "MailOS is paused." }, 409);

  // Reserve a single attempt before contacting a provider. Updates require the same
  // ciphertext, so disconnect or erase wins over an in-flight provider response.
  const previous = await c.env.DB.prepare(
    "SELECT value FROM records WHERE bucket='connector' AND id=?",
  )
    .bind(provider)
    .first<string>("value");
  const stored = previous
    ? await open<RecordValue>(c.env, "connector", provider, previous)
    : null;
  const now = Date.now();
  if (stored && stored.retryAt > now)
    return c.json({ error: "Wait until the next check is available." }, 429);
  if (input.action === "connect" && stored?.token)
    return c.json(
      { error: "Disconnect the current source before replacing it." },
      409,
    );
  const token = input.action === "connect" ? input.token : stored?.token;
  let target = input.action === "connect" ? input.target : stored?.target;
  if (input.action === "read" && input.issue) {
    if (provider !== "github" || !stored?.token)
      return c.json({ error: "Select a connected GitHub repository." }, 400);
    target = stored.target.split("#")[0] + "#" + input.issue;
  }
  if (
    !token ||
    !target ||
    target.includes(token) ||
    !adapter.token.test(token) ||
    !adapter.target.test(target)
  )
    return c.json(
      { error: "Check the provider credential and resource ID format." },
      400,
    );

  const pending: RecordValue = {
    id: provider,
    target,
    token: stored?.token,
    state: "Checking access",
    checked: now,
    retryAt: now + 60000,
  };
  const ticket = await seal(c.env, "connector", provider, pending);
  const claimed = previous
    ? await c.env.DB.prepare(
        "UPDATE records SET value=?,at=? WHERE bucket='connector' AND id=? AND value=?",
      )
        .bind(ticket, now, provider, previous)
        .run()
    : await c.env.DB.prepare(
        "INSERT OR IGNORE INTO records VALUES ('connector',?,?,?)",
      )
        .bind(provider, ticket, now)
        .run();
  if (!claimed.meta.changes)
    return c.json({ error: "Connection changed. Refresh and retry." }, 409);

  let evidence: Evidence[] = [];
  let state: RecordValue["state"] = "Connected",
    wait = 0;
  const redact = (s: string, max: number) =>
    s.replaceAll(token, "[redacted]").slice(0, max);
  try {
    evidence = (await adapter.read(token, target)).map((item) => ({
      title: redact(item.title, 220),
      text: redact(item.text, 2000),
      source: item.source,
    }));
  } catch (error) {
    // Never log or propagate fetch errors. Telegram's Bot API embeds its token in the URL.
    state =
      error instanceof ProviderError ? error.state : "Provider unavailable";
    wait = error instanceof ProviderError ? error.wait : 0;
  }
  const checked = Date.now();
  const result: RecordValue = {
    id: provider,
    target,
    state,
    checked,
    retryAt: wait ? checked + wait * 1000 : 0,
    token: state === "Connected" ? token : stored?.token,
  };
  const ciphertext = await seal(c.env, "connector", provider, result);
  const finished = await c.env.DB.prepare(
    "UPDATE records SET value=?,at=? WHERE bucket='connector' AND id=? AND value=?",
  )
    .bind(ciphertext, checked, provider, ticket)
    .run();
  if (!finished.meta.changes)
    return c.json({ error: "Connection was removed or changed." }, 409);
  await audit(
    c.env,
    "External research",
    provider + " " + input.action + " · " + state,
  );
  return c.json({ connection: status(result), evidence });
});
