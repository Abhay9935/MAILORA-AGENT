import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { del, get, put, open, type Env, type ContextEnv } from "../shared";
import { digest } from "../workspaces";
import { url64 } from "../googleMime";
import { preview } from "./index";

const names = z.enum(["GitHub", "Slack", "Notion", "Outlook", "Zoom"]);
type Name = z.infer<typeof names>;
const endpoints: Record<Name, [string, string, string]> = {
  GitHub: [
    "https://github.com/login/oauth/authorize",
    "https://github.com/login/oauth/access_token",
    "",
  ],
  Slack: [
    "https://slack.com/oauth/v2/authorize",
    "https://slack.com/api/oauth.v2.access",
    "channels:read",
  ],
  Notion: [
    "https://api.notion.com/v1/oauth/authorize",
    "https://api.notion.com/v1/oauth/token",
    "",
  ],
  Outlook: [
    "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    "https://graph.microsoft.com/Mail.ReadBasic",
  ],
  Zoom: [
    "https://zoom.us/oauth/authorize",
    "https://zoom.us/oauth/token",
    "meeting:read:list_meetings",
  ],
};
const settings = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  enabled: z.literal(true),
});
function config(env: Env, name: Name) {
  try {
    return settings.parse(JSON.parse(env.MAILORA_OAUTH_CLIENTS || "{}")[name]);
  } catch {
    return null;
  }
}
type Pending = {
  state: string;
  verifier: string;
  session: string;
  expires: number;
};
type Grant = { token: string; expires: number; clientId: string };
const pending = "providerPending",
  grants = "providerGrants";
const path = (env: Env, name: Name) =>
  env.ORIGIN + "/api/services/callback/" + name;
const app = new Hono<ContextEnv>();
export default app;
app.get("/services", async (c) => {
  if (
    !c.env.MAILORA_OAUTH_CLIENTS &&
    !(await c.env.DB.prepare("SELECT 1 FROM records WHERE bucket=? LIMIT 1")
      .bind(grants)
      .first())
  )
    return c.json([]);
  const list = await Promise.all(
    names.options.map(async (name) => {
      const client = config(c.env, name);
      const grant = await get<Grant>(c.env, grants, name);
      if (!client && !grant) return null;
      return {
        name,
        ready: !!client,
        linked: !!grant,
        active:
          !!grant &&
          grant.clientId === client?.clientId &&
          grant.expires > Date.now(),
      };
    }),
  );
  return c.json(list.filter(Boolean));
});
app.post("/services", async (c) => {
  const { name, action } = z
    .object({ name: names, action: z.enum(["connect", "read", "disconnect"]) })
    .parse(await c.req.json());
  const env = c.env;
  if (action === "disconnect") {
    await del(env, pending, name);
    await del(env, grants, name);
    return c.json({ ok: true });
  }
  const client = config(env, name);
  if (!client)
    return c.json({ error: "This provider is not configured." }, 409);
  if (action === "read") {
    const record = await get<Grant>(env, grants, name);
    if (
      !record ||
      record.expires <= Date.now() ||
      record.clientId !== client.clientId
    )
      return c.json({ error: "Reconnect this service." }, 409);
    try {
      return c.json({ rows: await preview(name, { token: record.token }) });
    } catch {
      return c.json({ error: "Read failed. Try again or reconnect." }, 502);
    }
  }
  const state = crypto.randomUUID();
  const verifier = url64(crypto.getRandomValues(new Uint8Array(32)));
  const session = await digest(getCookie(c, "mailos")!);
  const [authorize, , scope] = endpoints[name];
  const params = new URLSearchParams({
    client_id: client.clientId,
    state,
    redirect_uri: path(env, name),
    response_type: "code",
  });
  if (scope) params.set(name === "Slack" ? "user_scope" : "scope", scope);
  if (name === "Notion") params.set("owner", "user");
  if (name === "Outlook" || name === "GitHub") {
    params.set(
      "code_challenge",
      url64(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(verifier),
          ),
        ),
      ),
    );
    params.set("code_challenge_method", "S256");
  }
  await put(env, pending, name, {
    state,
    session,
    verifier,
    expires: Date.now() + 600000,
  });
  return c.json({ url: authorize + "?" + params });
});
app.get("/services/callback/:provider", async (c) => {
  const name = names.parse(c.req.param("provider"));
  const env = c.env;
  const client = config(env, name);
  const back = (result: string) =>
    c.redirect("/?service=" + result + "#Integrations");
  if (!client) return back("disabled");
  const raw = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket=? AND id=?",
  )
    .bind(pending, name)
    .first<string>("value");
  if (!raw) return back("expired");
  const flow = await open<Pending>(env, pending, name, raw);
  if (
    flow.state !== c.req.query("state") ||
    flow.session !== (await digest(getCookie(c, "mailos")!)) ||
    flow.expires < Date.now()
  )
    return back("expired");
  const consumed = await env.DB.prepare(
    "DELETE FROM records WHERE bucket=? AND id=? AND value=?",
  )
    .bind(pending, name, raw)
    .run();
  if (!consumed.meta.changes) return back("expired");
  const code = c.req.query("code");
  if (!code || c.req.query("error")) return back("cancelled");
  try {
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: path(env, name),
    });
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (name === "Notion" || name === "Zoom" || name === "Slack")
      headers.Authorization =
        "Basic " + btoa(client.clientId + ":" + client.clientSecret);
    else {
      params.set("client_id", client.clientId);
      params.set("client_secret", client.clientSecret);
    }
    if (name === "GitHub" || name === "Outlook")
      params.set("code_verifier", flow.verifier);
    if (name === "Notion") {
      headers["Content-Type"] = "application/json";
      headers["Notion-Version"] = "2025-09-03";
    }
    const r = await fetch(endpoints[name][1], {
      method: "POST",
      headers,
      body:
        name === "Notion" ? JSON.stringify(Object.fromEntries(params)) : params,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return back("failed");
    const response: any = await r.json();
    if (response.error || response.ok === false) return back("failed");
    const grant = z
      .object({
        access_token: z.string().regex(/^[!-~]{1,8192}$/),
        expires_in: z.coerce.number().positive().optional(),
      })
      .parse(name === "Slack" ? response.authed_user : response);
    const expires =
      Date.now() + Math.min(43200, grant.expires_in ?? 43200) * 1000;
    await put(env, grants, name, {
      token: grant.access_token,
      expires,
      clientId: client.clientId,
    });
    return back("connected");
  } catch {
    return back("failed");
  }
});
