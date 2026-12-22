import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { notificationWorkspace } from "./workspaces";
import { get, put, del, type Env } from "./shared";
import { usage } from "./budget";
const endpoint = "https://gmail.googleapis.com/gmail/v1/users/me/";
export const hook = "/api/internal/gmail";
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
export function configuredWatch(env: Env) {
  return !!(
    env.GMAIL_TOPIC?.match(/^projects\/[a-z0-9-]+\/topics\/[\w.-]+$/) &&
    env.GMAIL_SUBSCRIPTION?.match(
      /^projects\/[a-z0-9-]+\/subscriptions\/[\w.-]+$/,
    ) &&
    env.GMAIL_PUSH_IDENTITY?.endsWith(".iam.gserviceaccount.com")
  );
}
const authHeaders = (token: string) => ({
  Authorization: "Bearer " + token,
  "Content-Type": "application/json",
});
export async function renew(env: Env, token: string, force = false) {
  if (
    !configuredWatch(env) ||
    !(await get(env, "google", "fast")) ||
    !(await get(env, "google", "push"))
  )
    return;
  const next = await get(env, "google", "watch");
  if (
    !force &&
    next?.retry > Date.now() &&
    (!next.expiration || next.expiration > Date.now())
  )
    return;
  try {
    const r = await fetch(endpoint + "watch", {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({
        topicName: env.GMAIL_TOPIC,
        labelIds: ["INBOX"],
        labelFilterBehavior: "INCLUDE",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw Error();
    const { expiration } = z
      .object({ expiration: z.coerce.number().int().gt(Date.now()) })
      .parse(await r.json());
    // Never move the history cursor to the watch response. Unread changes may be pending.
    await put(env, "google", "watch", {
      expiration,
      retry: Math.min(Date.now() + 86400000, expiration - 3600000),
    });
  } catch {
    await put(env, "google", "watch", {
      expiration: next?.expiration > Date.now() ? next.expiration : 0,
      retry: Date.now() + 3600000,
    });
  }
}
export async function disableFast(env: Env) {
  if (!(await get(env, "google", "fast"))) return;
  await del(env, "google", "fast");
  const watch = await get(env, "google", "watch");
  await del(env, "google", "watch");
  if (!watch?.expiration) return;
  const access = await get(env, "google", "access");
  const grant = await get(env, "google", "grant");
  const token =
    access?.connection && access.connection === grant?.connection
      ? access.token
      : grant?.token;
  if (token)
    await fetch(endpoint + "stop", {
      method: "POST",
      headers: authHeaders(token),
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
}
export async function verifyDelivery(env: Env, bearer: string) {
  const { payload } = await jwtVerify(bearer, keys, {
    algorithms: ["RS256"],
    issuer: "https://accounts.google.com",
    audience: env.ORIGIN + hook,
    requiredClaims: ["exp", "iat", "sub"],
  });
  return (
    payload.email_verified === true && payload.email === env.GMAIL_PUSH_IDENTITY
  );
}
export async function deliver(
  env: Env,
  request: Request,
  run: (env: Env) => Promise<void>,
  verify = verifyDelivery,
) {
  const reply = (status: number) => new Response(null, { status });
  if (!configuredWatch(env) || request.method !== "POST") return reply(404);
  const auth = request.headers.get("Authorization");
  if (
    !auth?.startsWith("Bearer ") ||
    !(await verify(env, auth.slice(7)).catch(() => false))
  )
    return reply(403);
  let email: string, history: string;
  try {
    const body = await request.text();
    if (body.length > 8192) return reply(400);
    const data = JSON.parse(body);
    if (data.subscription !== env.GMAIL_SUBSCRIPTION) return reply(403);
    const event = JSON.parse(
      atob(data.message.data.replaceAll("-", "+").replaceAll("_", "/")),
    );
    email = z.email().parse(event.emailAddress).toLowerCase();
    history = z
      .string()
      .regex(/^\d{1,24}$/)
      .parse(String(event.historyId));
  } catch {
    return reply(400);
  }
  if (env.GOOGLE_POLICY_REVIEWED !== "true" || (await usage(env)).defer)
    return reply(204);
  const member = await notificationWorkspace(env, email);
  if (
    !member ||
    !(await get(member, "google", "fast")) ||
    !(await get(member, "google", "push")) ||
    (await get(member, "settings", "main"))?.paused
  )
    return reply(204);
  const cursor = await get(member, "google", "cursor");
  if (!cursor?.history || BigInt(cursor.history) >= BigInt(history))
    return reply(204);
  // Scheduled sync recovers dropped events and applies retry backoff.
  await run(member);
  return reply(204);
}
