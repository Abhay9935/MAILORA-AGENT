import { routeLogin, secondary } from "./routing";
import { Hono } from "hono";
import { setCookie, getCookie, deleteCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { signIn, digest, resolveMember, type Parent } from "./workspaces";
import { get, open, seal, type ContextEnv, type Env } from "./shared";
const app = new Hono<ContextEnv>();
const path = "/api/google/callback";
const options = (env: Env) => ({
  path,
  httpOnly: true,
  secure: env.ORIGIN.startsWith("https:"),
  sameSite: "Lax" as const,
});
const random = () =>
  crypto.randomUUID().replaceAll("-", "") +
  crypto.randomUUID().replaceAll("-", "");
export const ready = (env: Env) =>
  !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.KEY && env.ORIGIN);
app.post("/api/signin", async (c) => {
  const env = c.env;
  if (!ready(env))
    return c.json({ error: "Google login is not configured" }, 503);
  let parent: Parent | undefined;
  const choice = z
    .object({
      ticket: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
      add: z.boolean().optional(),
      choose: z.boolean().optional(),
    })
    .parse(await c.req.json());
  if (
    (env.ORIGIN === secondary) !== !!choice.ticket ||
    (choice.ticket && choice.add)
  )
    return c.json({ error: "Start at the main Mailora site." }, 403);
  if (choice.add) {
    const token = getCookie(c, "mailos");
    const current =
      token?.startsWith("m.") && (await resolveMember(env, token));
    if (
      !token ||
      !current ||
      !current.WORKSPACE ||
      current.WORKSPACE !== c.req.header("X-Workspace")
    )
      return c.json({ error: "Sign in again to add an account." }, 401);
    parent = { digest: await digest(token), workspace: current.WORKSPACE };
  }
  const state = "login." + random(),
    verifier = random();
  const challenge = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    ),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const cookie = await seal(env, "signin", state, {
    verifier,
    ticket: choice.ticket,
    parent,
    expires: Date.now() + 600000,
  });
  setCookie(c, "mailoraSignIn", cookie, { ...options(env), maxAge: 600 });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.ORIGIN + path,
    response_type: "code",
    scope: "openid email",
    ...(parent || choice.choose ? { prompt: "select_account" } : {}),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return c.json({
    url: "https://accounts.google.com/o/oauth2/v2/auth?" + params,
  });
});
export async function googleIdentity(access: string) {
  const result = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: { Authorization: "Bearer " + access } },
  );
  if (!result.ok)
    throw new HTTPException(403, {
      message: "Google could not verify your account",
    });
  return z
    .object({
      email: z.email().toLowerCase(),
      email_verified: z.literal(true),
      sub: z.string().min(1),
    })
    .parse(await result.json());
}
app.get(path, async (c, next) => {
  const state = c.req.query("state") || "";
  if (!state.startsWith("login.")) return next();
  const code = c.req.query("code"),
    cookie = getCookie(c, "mailoraSignIn"),
    env = c.env;
  deleteCookie(c, "mailoraSignIn", { path });
  if (!cookie || !code || !ready(env)) return c.redirect("/?signin=cancelled");
  const proof = await open<{
    verifier: string;
    ticket?: string;
    expires: number;
    parent?: Parent;
  }>(env, "signin", state, cookie).catch(() => null);
  if (!proof || proof.expires < Date.now())
    return c.redirect("/?signin=expired");
  if (proof.parent) {
    const token = getCookie(c, "mailos");
    if (
      !token ||
      (await digest(token)) !== proof.parent.digest ||
      (await resolveMember(env, token))?.WORKSPACE !== proof.parent.workspace
    )
      return c.redirect("/?signin=expired");
  }
  const result = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.ORIGIN + path,
      grant_type: "authorization_code",
      code,
      code_verifier: proof.verifier,
    }),
  });
  if (!result.ok) return c.redirect("/?signin=expired");
  const { access_token } = z
    .object({ access_token: z.string().min(1) })
    .parse(await result.json());
  const user = await googleIdentity(access_token);
  try {
    const target = await routeLogin(env, user, !!proof.parent, proof.ticket);
    if (target) return c.redirect(target, 303);
  } catch {
    return c.redirect("/?signin=unavailable");
  }
  try {
    const token = await signIn(env, user.email, user.sub, proof.parent);
    setCookie(c, "mailos", token, {
      ...options(env),
      path: "/",
      maxAge: 43200,
    });
    const member = await resolveMember(env, token);
    if (member && !proof.parent) {
      const grant = await get(member, "google", "grant");
      if (
        grant?.email?.toLowerCase() === user.email &&
        grant.scopes?.includes("gmail") &&
        !/permission|authorization|reconnect/i.test(
          (await get(member, "google", "error")) || "",
        )
      )
        return c.redirect("/#Smart%20Inbox");
    }
    return c.redirect("/#Integrations");
  } catch (e) {
    if (e instanceof HTTPException && e.status === 409)
      return c.redirect("/?signin=retry");
    if (e instanceof HTTPException && e.status === 403)
      return c.redirect("/?signin=invite");
    throw e;
  }
});
export default app;
