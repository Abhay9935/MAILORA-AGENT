import { disableFast } from "./watch";
import { Hono } from "hono";
import { z } from "zod";
import { get, put, del, type ContextEnv, type Env } from "./shared";
import { url64 } from "./googleMime";
import { prioritize, preset, type Profile } from "./modes";
const app = new Hono<ContextEnv>();
export default app;
type Keys = { publicKey: string; privateKey: JsonWebKey };
const algorithm = { name: "ECDSA", namedCurve: "P-256" };
const services = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);
export function supportedEndpoint(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      services.has(u.hostname) &&
      u.pathname.length > 1
    );
  } catch {
    return false;
  }
}
app.post("/push/key", async (c) => {
  if (!(await get(c.env, "google", "grant")))
    return c.json({ error: "Connect Gmail first" }, 409);
  let keys = await get<Keys>(c.env, "google", "pushKeys");
  if (!keys) {
    const pair = (await crypto.subtle.generateKey(algorithm, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    keys = {
      publicKey: url64(
        new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
      ),
      privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
    };
    await put(c.env, "google", "pushKeys", keys);
  }
  return c.json({ publicKey: keys.publicKey });
});
app.post("/push", async (c) => {
  const input = z
    .object({
      endpoint: z.string().max(3000).refine(supportedEndpoint).nullable(),
      publicKey: z.string().optional(),
    })
    .parse(await c.req.json());
  if (input.endpoint) {
    const keys = await get<Keys>(c.env, "google", "pushKeys");
    if (
      !keys ||
      keys.publicKey !== input.publicKey ||
      !(await get(c.env, "google", "grant"))
    )
      return c.json({ error: "Reconnect notifications." }, 409);
    await put(c.env, "google", "push", input.endpoint);
  } else {
    await disableFast(c.env);
    await del(c.env, "google", "push");
  }
  return c.json({ ok: true });
});
// RFC 8292. Empty push only. No sender, message, address or message ID leaves Mailora.
export async function notifyInbox(env: Env) {
  const endpoint = await get<string>(env, "google", "push");
  if (!endpoint || !supportedEndpoint(endpoint)) return;
  const active =
    (await get<Profile["name"]>(env, "modes", "active")) || "Personal";
  if (
    prioritize((await get<Profile>(env, "modes", active)) || preset(active), [])
      .quiet
  )
    return;
  const keys = await get<Keys>(env, "google", "pushKeys");
  if (!keys) return;
  const encode = (v: object) =>
    url64(new TextEncoder().encode(JSON.stringify(v)));
  const data =
    encode({ typ: "JWT", alg: "ES256" }) +
    "." +
    encode({
      aud: new URL(endpoint).origin,
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: env.ORIGIN + "/about",
    });
  const key = await crypto.subtle.importKey(
    "jwk",
    keys.privateKey,
    algorithm,
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(data),
  );
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${data}.${url64(new Uint8Array(signature))}, k=${keys.publicKey}`,
      TTL: "600",
      Topic: "new-mail",
    },
    body: new Uint8Array(0),
    redirect: "manual",
    signal: AbortSignal.timeout(3500),
  });
  if (
    [404, 410].includes(response.status) &&
    (await get(env, "google", "push")) === endpoint
  ) {
    await disableFast(env);
    await del(env, "google", "push");
  }
}
