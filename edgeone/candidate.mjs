// Separate, offline review target. The live private artifact does not import
// this entry point. This requires verified encrypted runtime bindings.
import pages from "../apps/api/pages.ts";
import { configured, secondary } from "../apps/api/routing.ts";
import { digest } from "../apps/api/workspaces.ts";
import { database } from "./database.mjs";
import { transport } from "./transport.mjs";
import { secure, refuse } from "./headers.mjs";
export async function candidate({ request, env }, open = transport) {
  const url = new URL(request.url);
  if (
    url.origin !== secondary ||
    env.ORIGIN !== secondary ||
    !url.pathname.startsWith("/api/") ||
    env.MAILORA_PUBLIC_READY !== "true" ||
    env.MAILORA_SECONDARY_ENABLED !== "true" ||
    !configured(env) ||
    env.MAILORA_PAUSED === "true" ||
    env.GOOGLE_POLICY_REVIEWED !== "true" ||
    env.SELF_SIGNUP !== "true" ||
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.KEY ||
    env.MAILORA_ROUTING_KEY ||
    env.TEST_CONFIG ||
    env.SCHEDULE_CONFIG
  )
    return refuse(404);
  // No secondary admin mailbox or additional sign-in authority.
  if (["/api/login", "/api/internal/ownership"].includes(url.pathname))
    return refuse(404);
  if (
    request.headers.has("Origin") &&
    request.headers.get("Origin") !== secondary
  )
    return refuse(403);
  if (!["GET", "POST"].includes(request.method)) return refuse(405);
  const scheduler = url.pathname === "/api/internal/sync";
  const db = database(open(env));
  if (scheduler) {
    const slot = request.headers.get("X-Mailora-Slot");
    const minute = Math.floor(Date.now() / 60000);
    if (
      env.MAILORA_SECONDARY_CRON !== "true" ||
      request.method !== "POST" ||
      !env.SCHEDULE_TOKEN ||
      env.SCHEDULE_TOKEN.length < 32 ||
      request.headers.get("Authorization") !== "Bearer " + env.SCHEDULE_TOKEN ||
      !/^[012]$/.test(slot ?? "") ||
      request.headers.get("X-Mailora-Minute") !== String(minute)
    )
      return refuse(403);
    const claim = await db
      .prepare("INSERT OR IGNORE INTO records VALUES('secondaryCron',?,'1',?)")
      .bind(await digest("internal/sync/" + minute + "-" + slot), Date.now())
      .run();
    if (!claim.meta.changes) return refuse(409);
    if (slot === "0" && minute % 60 === 0)
      await db
        .prepare("DELETE FROM records WHERE bucket='secondaryCron' AND at<?")
        .bind(Date.now() - 86400000)
        .run();
  } else if (request.method === "POST") {
    if (request.headers.get("Origin") !== secondary) return refuse(403);
    if (Number(request.headers.get("Content-Length")) > 1000000)
      return refuse(413);
    const body = await request.text();
    if (new TextEncoder().encode(body).length > 1000000) return refuse(413);
    request = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body,
    });
  }
  const pending = [];
  const response = await pages.fetch(
    request,
    { ...env, ADMIN_PASSWORD: "", AI: undefined, DB: db },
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
    return refuse(503);
  return secure(response);
}
export async function onRequest(context) {
  try {
    return await candidate(context);
  } catch {
    return refuse(503);
  }
}
