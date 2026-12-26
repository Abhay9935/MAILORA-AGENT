import identity, { ready } from "./identity";
import {
  digest,
  resolveMember,
  mailboxes,
  switchMailbox,
  invite,
  members,
  changeAccess,
  removeWorkspace,
} from "./workspaces";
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
  type Env,
} from "./shared";
const app = new Hono<ContextEnv>();
const defaults = { paused: false, mode: "Manual", cloudAI: false };
const preferences = z
  .object({
    paused: z.boolean(),
    mode: z.enum(["Manual", "Shadow", "Assisted", "Autonomous"]),
    cloudAI: z.boolean(),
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
app.route("/", identity);
app.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/companion/")) return next();
  const token = getCookie(c, "mailos");
  const member = token?.startsWith("m.")
    ? await resolveMember(c.env, token)
    : null;
  const admin =
    !!token &&
    !token.startsWith("m.") &&
    (await get(c.env, "session", await digest(token)))?.expires > Date.now();
  const authenticated = !!member || !!admin;
  const workspace = member?.WORKSPACE || (admin ? "admin" : null);
  if (c.req.path === "/api/session")
    return c.json({
      authenticated,
      batchReads: authenticated,
      admin: !!admin,
      workspace,
      email: member?.OWNER_EMAIL,
      google: ready(c.env),
      selfSignup:
        c.env.SELF_SIGNUP === "true" && c.env.GOOGLE_POLICY_REVIEWED === "true",
    });
  if (!authenticated) return c.json({ error: "Sign in required" }, 401);
  const expected = c.req.header("X-Workspace");
  if (expected && expected !== workspace)
    return c.json({ error: "Account changed. Reload this page." }, 401);
  if (member) {
    if (c.req.path === "/api/mailboxes" && c.req.method === "GET") {
      const accounts = await mailboxes(c.env, await digest(token!));
      return c.json(accounts.filter((a) => a.id !== workspace));
    }
    if (c.req.path === "/api/mailboxes/switch" && c.req.method === "POST") {
      const { id } = z
        .object({ id: z.string().regex(/^[a-f0-9]{32}$/) })
        .parse(await c.req.json());
      if (
        expected !== workspace ||
        !(await switchMailbox(
          c.env,
          await digest(token!),
          member.WORKSPACE!,
          id,
        ))
      )
        return c.json({ error: "Sign in to that account again." }, 403);
      return c.json({ ok: true });
    }
    c.env = member;
    if (c.req.path === "/api/ai/pair")
      return c.json(
        { error: "Local pairing is available only to the administrator." },
        403,
      );
  }
  await next();
});
app.get("/api/members", async (c) => {
  if (c.env.WORKSPACE) return c.json({ error: "Admin only" }, 403);
  return c.json(await members(c.env));
});
app.post("/api/members", async (c) => {
  if (c.env.WORKSPACE) return c.json({ error: "Admin only" }, 403);
  const data = z
    .union([
      z.object({ email: z.email().toLowerCase() }),
      z.object({
        id: z.string().regex(/^[a-f0-9]{32}$/),
        enabled: z.boolean(),
      }),
    ])
    .parse(await c.req.json());
  if ("email" in data) await invite(c.env, data.email);
  else await changeAccess(c.env, data.id, data.enabled);
  return c.json({ ok: true });
});
app.post("/api/logout", async (c) => {
  const id = await digest(getCookie(c, "mailos")!);
  if (c.env.CONTROL)
    await c.env.CONTROL.prepare("DELETE FROM member_sessions WHERE digest=?")
      .bind(id)
      .run();
  else await del(c.env, "session", id);
  deleteCookie(c, "mailos", { path: "/" });
  return c.json({ ok: true });
});
export async function readSettings(env: Env) {
  return { ...defaults, ...(await get(env, "settings", "main")) };
}
app.get("/api/settings", async (c) => c.json(await readSettings(c.env)));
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
      if (change.paused)
        await c.env.DB.batch([
          c.env.DB.prepare(
            "DELETE FROM records WHERE bucket='outbox' AND id IN (SELECT id FROM engine_jobs WHERE id LIKE 'send-away-%' AND state='queued')",
          ),
          c.env.DB.prepare(
            "UPDATE engine_jobs SET state='cancelled',updated=? WHERE id LIKE 'send-away-%' AND state='queued'",
          ).bind(Date.now()),
        ]);
      await audit(c.env, "Preferences", JSON.stringify(change));
      return c.json(settings);
    }
  }
  return c.json({ error: "Simultaneous change. Retry." }, 409);
});
app.get("/api/memory", async (c) => c.json(await list(c.env, "memory")));
app.post("/api/memory", async (c) => {
  const body = z
    .object({
      id: z.uuid().optional(),
      text: z.string().trim().min(1).max(500).optional(),
    })
    .refine((b) => b.id || b.text)
    .parse(await c.req.json());
  if (!body.text) await del(c.env, "memory", body.id!);
  else {
    const id = body.id || crypto.randomUUID();
    await put(c.env, "memory", id, { id, text: body.text, at: Date.now() });
  }
  if (body.id) await c.env.DB.prepare("DELETE FROM ai_job").run();
  await audit(
    c.env,
    "Memory",
    !body.text ? "Removed preference" : "Saved preference",
  );
  return c.json({ ok: true });
});
app.get("/api/audit", async (c) => c.json(await list(c.env, "audit")));
app.get("/api/status", async (c) =>
  c.json({
    scheduler: await get(c.env, "system", "cron"),
    database: true,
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
  if (c.env.WORKSPACE) await removeWorkspace(c.env);
  else
    await c.env.DB.batch(
      ["engine_jobs", "ai_device", "ai_job", "records"].map((table) =>
        c.env.DB.prepare("DELETE FROM " + table),
      ),
    );
  deleteCookie(c, "mailos", { path: "/" });
  return c.json({ ok: true });
});
export default app;
