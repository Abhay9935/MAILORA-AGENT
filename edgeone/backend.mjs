import pages from "../apps/api/pages.ts";
import { digest } from "../apps/api/workspaces.ts";
import { database } from "./database.mjs";

import { secure, refuse } from "./headers.mjs";
const empty = (status) => new Response(null, { status });
const reads = new Set([
  "health",
  "session",
  "engine",
  "settings",
  "reads",
  "google/status",
  "google/messages",
  "snooze",
  "priority",
]);
const writes = new Set([
  "login",
  "logout",
  "settings",
  "engine",
  "internal/sync",
]);

async function matches(actual, expected) {
  if (!actual || !expected || expected.length < 32) return false;
  const nonce = crypto.randomUUID();
  return (await digest(nonce + actual)) === (await digest(nonce + expected));
}

async function bounded(request) {
  const max = 1_000_000;
  if (Number(request.headers.get("content-length")) > max) return null;
  const headers = new Headers(request.headers);
  headers.delete("CF-Connecting-IP");
  headers.delete("X-Mailora-Test");
  headers.delete("Transfer-Encoding");
  if (request.method === "GET") return new Request(request.url, { headers });
  // EdgeOne caps the incoming request at 1 MB. Its Request constructor
  // accepts a UTF-8 string consistently for JSON, including Hono body reads.
  const body = await request.text();
  const size = new TextEncoder().encode(body).length;
  if (size > max) return null;
  headers.set("Content-Length", String(size));
  return new Request(request.url, { method: request.method, headers, body });
}

// Test deployment only. Permit no external grants or public enrollment, even
// if someone accidentally copies production settings into this project.
async function dispatch(request, env, open) {
  const url = new URL(request.url);
  if (
    env.MAILORA_SECONDARY_ENABLED !== "true" ||
    url.protocol !== "https:" ||
    env.ORIGIN !== url.origin ||
    !url.pathname.startsWith("/api/")
  )
    return empty(404);
  const path = url.pathname.slice(5);
  const post = request.method === "POST";
  if (!(post ? writes.has(path) : request.method === "GET" && reads.has(path)))
    return empty(404);
  const scheduler = path === "internal/sync";
  const origin = request.headers.get("Origin");
  if (
    (origin !== null && origin !== env.ORIGIN) ||
    (!scheduler && post && origin !== env.ORIGIN)
  )
    return empty(403);
  if (scheduler) {
    if (
      !env.SCHEDULE_TOKEN ||
      env.SCHEDULE_TOKEN.length < 32 ||
      !(await matches(
        request.headers.get("Authorization"),
        "Bearer " + env.SCHEDULE_TOKEN,
      ))
    )
      return empty(403);
    if (!/^[0-2]$/.test(request.headers.get("X-Mailora-Slot") ?? "0"))
      return empty(400);
  } else if (
    !(await matches(
      request.headers.get("X-Mailora-Test"),
      env.TEST_ACCESS_TOKEN,
    ))
  )
    return empty(403);
  if (
    env.SELF_SIGNUP !== "false" ||
    env.GOOGLE_POLICY_REVIEWED !== "false" ||
    env.GOOGLE_CLIENT_ID ||
    env.GOOGLE_CLIENT_SECRET ||
    atob(env.KEY).length !== 32 ||
    (!scheduler &&
      (!env.ADMIN_PASSWORD ||
        env.ADMIN_PASSWORD.length < 32 ||
        env.TEST_ACCESS_TOKEN === env.ADMIN_PASSWORD))
  )
    return empty(503);
  if (
    post &&
    !scheduler &&
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("Content-Type") ?? "",
    )
  )
    return empty(415);
  const req = await bounded(request);
  if (!req) return empty(413);
  const client = open(env);
  const DB = database(client);
  const pending = [];
  try {
    if (scheduler || (post && path === "engine")) {
      const minute = Math.floor(Date.now() / 60000);
      const scheduled = Number(req.headers.get("X-Mailora-Minute") ?? minute);
      if (
        scheduler &&
        (!Number.isSafeInteger(scheduled) || scheduled !== minute)
      )
        return empty(400);
      const key = scheduler
        ? scheduled + "-" + (req.headers.get("X-Mailora-Slot") ?? "0")
        : req.headers.get("Idempotency-Key");
      if (!scheduler && !/^[a-f0-9-]{36}$/i.test(key ?? "")) return empty(400);
      // Retain uncertain claims. No automatic replay after a lost response.
      const id = await digest(path + "/" + key);
      const bucket = scheduler ? "secondaryCron" : "secondaryClaim";
      const claim = await DB.prepare(
        "INSERT OR IGNORE INTO records VALUES(?,?,'1',?)",
      )
        .bind(bucket, id, Date.now())
        .run();
      if (!claim.meta.changes) return empty(409);
      if (
        scheduler &&
        minute % 60 === 0 &&
        req.headers.get("X-Mailora-Slot") === "0"
      )
        await DB.prepare(
          "DELETE FROM records WHERE bucket='secondaryCron' AND at<?",
        )
          .bind(Date.now() - 86400000)
          .run();
    }
    const response = await pages.fetch(
      req,
      {
        DB,
        ORIGIN: env.ORIGIN,
        KEY: env.KEY,
        ADMIN_PASSWORD: env.ADMIN_PASSWORD,
        SCHEDULE_TOKEN: env.SCHEDULE_TOKEN,
        SELF_SIGNUP: "false",
        GOOGLE_POLICY_REVIEWED: "false",
      },
      {
        waitUntil(p) {
          pending.push(
            Promise.resolve(p).then(
              () => true,
              () => false,
            ),
          );
        },
      },
    );
    if ((await Promise.all(pending)).includes(false) || response.status >= 500)
      return empty(503);
    return response;
  } finally {
    client.close();
  }
}

export async function backend({ request, env }, open) {
  try {
    return secure(await dispatch(request, env, open));
  } catch {
    return refuse(503);
  }
}
