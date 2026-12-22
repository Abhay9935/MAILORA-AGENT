import { clientProtocol } from "../protocol";
import { usage } from "./budget";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  audit,
  del,
  get,
  list,
  put,
  seal,
  open,
  type ContextEnv,
} from "./shared";
const app = new Hono<ContextEnv>();
const digest = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
const defaults = {
  paused: false,
  mode: "Assisted",
  cloudAI: false,
  hourlySends: 20,
  dailyAI: 20,
  reviewCategories: [],
};
const preferences = z
  .object({
    paused: z.boolean(),
    mode: z.enum(["Manual", "Shadow", "Assisted", "Autonomous"]),
    cloudAI: z.boolean(),
    hourlySends: z.number().int().min(1).max(20),
    dailyAI: z.number().int().min(0).max(20),
    reviewCategories: z.array(z.enum(["task", "subscription", "other"])).max(3),
  })
  .partial()
  .strict();
app.onError((e, c) => {
  if (e instanceof HTTPException)
    return c.json({ error: e.message || "Request refused" }, e.status);
  if (e instanceof SyntaxError || e instanceof z.ZodError)
    return c.json({ error: "Invalid request" }, 400);
  return c.json(
    {
      error: "Operation failed. Check configuration and service availability.",
    },
    500,
  );
});
app.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  if (
    c.req.method !== "GET" &&
    !c.req.path.startsWith("/api/companion/") &&
    (c.req.header("Origin") !== c.env.ORIGIN ||
      !c.req.header("Content-Type")?.startsWith("application/json"))
  )
    return c.json({ error: "Invalid origin or request format" }, 403);
  const version = c.req.header("X-MailOS-Protocol");
  if (version && version !== clientProtocol)
    return c.json({ error: "Update MailOS before continuing." }, 426);
  await next();
});
app.use(
  "*",
  bodyLimit({
    maxSize: 12 * 1024 * 1024,
    onError: (c) => c.json({ error: "Request too large" }, 413),
  }),
);
app.get("/api/health", async (c) => {
  await c.env.DB.prepare("SELECT count(*) FROM attempts").first();
  return c.json({ ok: true });
});
app.post("/api/login", async (c) => {
  const env = c.env;
  if (
    !env.ADMIN_PASSWORD ||
    env.ADMIN_PASSWORD.length < 16 ||
    !env.KEY ||
    atob(env.KEY).length !== 32
  )
    return c.json(
      { error: "Configure ADMIN_PASSWORD and KEY before login" },
      503,
    );
  const source = await digest(c.req.header("CF-Connecting-IP") || "local");
  const now = Date.now();
  const tries = await env.DB.prepare(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(source) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count",
  )
    .bind(source, now + 300000, now, now)
    .first<number>("count");
  if (!tries || tries > 10)
    return c.json({ error: "Too many attempts. Retry in five minutes." }, 429);
  const { password } = z
    .object({ password: z.string().max(512) })
    .parse(await c.req.json());
  const nonce = crypto.randomUUID();
  if (
    (await digest(nonce + password)) !==
    (await digest(nonce + env.ADMIN_PASSWORD))
  )
    return c.json({ error: "Incorrect password" }, 401);
  const token = crypto.randomUUID() + crypto.randomUUID();
  await put(env, "session", await digest(token), { expires: now + 43200000 });
  await env.DB.prepare("DELETE FROM attempts WHERE source=?")
    .bind(source)
    .run();
  setCookie(c, "mailos", token, {
    secure: env.ORIGIN.startsWith("https:"),
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: 43200,
  });
  await audit(env, "Login", "Owner session started");
  return c.json({ ok: true });
});
app.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/companion/")) return next();
  const token = getCookie(c, "mailos");
  const session = token && (await get(c.env, "session", await digest(token)));
  if (
    !session ||
    !Number.isFinite(session.expires) ||
    session.expires <= Date.now()
  )
    return c.req.path === "/api/session"
      ? c.json({ authenticated: false })
      : c.json({ error: "Sign in required" }, 401);
  if (c.req.path === "/api/session") {
    // Indexed metadata only. Never fetch message bodies for a quiet poll.
    const versions = await c.env.DB.prepare(
      `
      SELECT (SELECT at FROM records WHERE bucket='settings' AND id='main') AS settings,
             (SELECT at FROM records WHERE bucket='google' AND id='grant') AS grantAt,
             (SELECT at FROM records WHERE bucket='google' AND id='lastSync') AS synced,
             (SELECT at FROM records WHERE bucket='messages' ORDER BY at DESC LIMIT 1) AS mail,
             (SELECT at FROM records WHERE bucket='events' ORDER BY at DESC LIMIT 1) AS activity,
             (SELECT at FROM records WHERE bucket='items' ORDER BY at DESC LIMIT 1) AS work
    `,
    ).first();
    return c.json({
      authenticated: true,
      expires: session.expires,
      serverTime: Date.now(),
      revision: JSON.stringify(versions),
    });
  }
  await next();
});
app.post("/api/logout", async (c) => {
  await del(c.env, "session", await digest(getCookie(c, "mailos")!));
  deleteCookie(c, "mailos", { path: "/" });
  return c.json({ ok: true });
});
app.get("/api/settings", async (c) =>
  c.json({ ...defaults, ...(await get(c.env, "settings", "main")) }),
);
app.post("/api/settings", async (c) => {
  const change = preferences.parse(await c.req.json());
  // Compare encrypted versions to avoid overwriting a concurrent emergency pause.
  for (let attempt = 0; attempt < 4; attempt++) {
    const prev = await c.env.DB.prepare(
      "SELECT value FROM records WHERE bucket='settings' AND id='main'",
    ).first<string>("value");
    const settings = {
      ...defaults,
      ...(prev ? await open(c.env, "settings", "main", prev) : {}),
      ...change,
    };
    const value = await seal(c.env, "settings", "main", settings);
    const result = await c.env.DB.prepare(
      "INSERT INTO records VALUES('settings','main',?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value,at=excluded.at WHERE records.value=?",
    )
      .bind(value, Date.now(), prev)
      .run();
    if (result.meta.changes) {
      await audit(c.env, "Preferences", JSON.stringify(change));
      return c.json(settings);
    }
  }
  return c.json({ error: "Simultaneous change. Retry." }, 409);
});
app.get("/api/audit", async (c) => c.json(await list(c.env, "audit")));
app.get("/api/status", async (c) =>
  c.json({
    scheduler: await get(c.env, "system", "cron"),
    database: true,
    services: await list(c.env, "service", 10),
    budget: await usage(c.env),
    pending: await c.env.DB.prepare(
      "SELECT count(*) AS count FROM engine_jobs WHERE state='queued'",
    ).first("count"),
  }),
);
app.post("/api/erase", async (c) => {
  const { confirm } = z
    .object({ confirm: z.literal("ERASE") })
    .parse(await c.req.json());
  if (
    confirm !== "ERASE" ||
    !(await get(c.env, "settings", "main"))?.paused ||
    (await get(c.env, "google", "grant"))
  )
    return c.json({ error: "Pause and disconnect Google first." }, 409);
  await c.env.DB.batch(
    ["engine_jobs", "ai_device", "ai_job", "records"].map((table) =>
      c.env.DB.prepare("DELETE FROM " + table),
    ),
  );
  deleteCookie(c, "mailos", { path: "/" });
  return c.json({ ok: true });
});
export default app;
