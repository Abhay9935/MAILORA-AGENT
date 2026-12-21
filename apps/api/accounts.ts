import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { setCookie, getCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import {
  audit,
  del,
  get,
  list,
  open,
  put,
  seal,
  type Env,
  type ContextEnv,
} from "./shared";
import { url64, header, readBody } from "./googleMime";
import { addressKey } from "./people";
const app = new Hono<ContextEnv>().basePath("/accounts");
export default app;
const provider = z.enum(["gmail", "outlook"]);
type Provider = z.infer<typeof provider>;
type Challenge = {
  provider: Provider;
  email: string;
  state: string;
  verifier: string;
  until: number;
};
type Account = {
  id: string;
  email: string;
  provider: Provider;
  access: string;
  refresh: string;
  expires: number;
};
export type Letter = {
  account: string;
  id: string;
  subject: string;
  from: string;
  date: number;
  body: string;
  unread: boolean;
};
const ms = "https://login.microsoftonline.com/common/oauth2/v2.0/";
const graph = "https://graph.microsoft.com/v1.0/me";
const google = "https://gmail.googleapis.com/gmail/v1/users/me/";
const path = "/api/accounts/callback";
function config(env: Env, p: Provider) {
  const googleAccount = p === "gmail";
  const client_id = googleAccount ? env.GOOGLE_CLIENT_ID : env.MS_CLIENT_ID;
  const client_secret = googleAccount
    ? env.GOOGLE_CLIENT_SECRET
    : env.MS_CLIENT_SECRET;
  return {
    enabled: !!(
      client_id &&
      client_secret &&
      (googleAccount
        ? env.GOOGLE_POLICY_REVIEWED === "true"
        : env.MS_POLICY_REVIEWED === "true")
    ),
    client_id: client_id || "",
    client_secret: client_secret || "",
    scope: googleAccount
      ? "https://www.googleapis.com/auth/gmail.readonly"
      : "offline_access User.Read Mail.Read",
    authorize: googleAccount
      ? "https://accounts.google.com/o/oauth2/v2/auth"
      : ms + "authorize",
    token: googleAccount ? "https://oauth2.googleapis.com/token" : ms + "token",
  };
}
const fail = (
  message: string,
  status: 400 | 403 | 409 | 429 | 502 = 400,
): never => {
  throw new HTTPException(status, { message });
};
const nonce = () => url64(crypto.getRandomValues(new Uint8Array(32)));
async function remote(url: string, init: RequestInit) {
  const res = await fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    if (res.status === 429)
      fail("Mailbox rate limit reached. Retry later.", 429);
    if ([400, 401, 403].includes(res.status))
      fail("Mailbox access denied. Check scopes and reconnect.", 403);
    fail("Provider unavailable.", 502);
  }
  return (await res.json()) as any;
}
async function exchange(env: Env, p: Provider, params: Record<string, string>) {
  const { token, client_id, client_secret, enabled, scope } = config(env, p);
  if (!enabled) return fail("Mailbox provider disabled.", 403);
  const data = await remote(token, {
    method: "POST",
    body: new URLSearchParams({ client_id, client_secret, ...params }),
  });
  const response = z
    .object({
      access_token: z.string().min(1),
      refresh_token: z.string().optional(),
      expires_in: z.number().positive(),
      scope: z.string().optional(),
    })
    .parse(data);
  if (response.scope) {
    const granted = response.scope
      .split(" ")
      .map((v) => v.replace("https://graph.microsoft.com/", "").toLowerCase());
    if (
      !scope
        .split(" ")
        .filter((s) => s !== "offline_access")
        .every((s) => granted.includes(s.toLowerCase()))
    )
      fail("Missing mailbox permission.", 403);
  }
  return {
    access: response.access_token,
    refresh: response.refresh_token,
    expires: Date.now() + response.expires_in * 1000,
  };
}
const read = (url: string, access: string) =>
  remote(url, {
    headers: {
      Authorization: "Bearer " + access,
      Prefer: 'outlook.body-content-type="text"',
    },
  });
app.get("/", async (c) => {
  const accounts = (await list<Account>(c.env, "accounts", 8)).map(
    ({ provider, email, id }) => ({ provider, email, id }),
  );
  return c.json({
    accounts,
    gmail: config(c.env, "gmail").enabled,
    outlook: config(c.env, "outlook").enabled,
  });
});
app.post("/connect", async (c) => {
  const { email, provider: p } = z
    .strictObject({ email: z.email().max(254).toLowerCase(), provider })
    .parse(await c.req.json());
  const cfg = config(c.env, p);
  if (!cfg.enabled)
    return fail("Review provider policies and configure OAuth first.", 403);
  if (p === "gmail" && email === c.env.OWNER_EMAIL?.toLowerCase())
    return fail("Use the primary Google connection for this address.");
  const state = nonce(),
    verifier = nonce(),
    cookie = nonce();
  const challenge = url64(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  await put(c.env, "accountAuth", await addressKey(cookie), {
    provider: p,
    email,
    state,
    verifier,
    until: Date.now() + 600000,
  });
  setCookie(c, "account_auth", cookie, {
    secure: c.env.ORIGIN.startsWith("https:"),
    path,
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 600,
  });
  const query = new URLSearchParams({
    client_id: cfg.client_id,
    redirect_uri: c.env.ORIGIN + path,
    response_type: "code",
    scope: cfg.scope,
    login_hint: email,
    prompt: "consent",
    state,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  if (p === "gmail") query.set("access_type", "offline");
  return c.json({ url: cfg.authorize + "?" + query });
});
app.get("/callback", async (c) => {
  const cookie = getCookie(c, "account_auth");
  const code = c.req.query("code");
  if (!cookie || !code) return fail("Authorization cancelled or expired.");
  const id = await addressKey(cookie);
  const raw = await c.env.DB.prepare(
    "DELETE FROM records WHERE bucket='accountAuth' AND id=? RETURNING value",
  )
    .bind(id)
    .first<string>("value");
  deleteCookie(c, "account_auth", { path });
  if (!raw) return fail("Authorization expired.", 403);
  const flow = await open<Challenge>(c.env, "accountAuth", id, raw);
  if (flow.until < Date.now() || flow.state !== c.req.query("state"))
    return fail("Invalid authorization state.", 403);
  const p = flow.provider;
  const tokens = await exchange(c.env, p, {
    code,
    code_verifier: flow.verifier,
    redirect_uri: c.env.ORIGIN + path,
    grant_type: "authorization_code",
  });
  if (!tokens.refresh)
    return fail("Offline access required. Reconnect the account.", 403);
  const me = await read(
    p === "gmail"
      ? google + "profile"
      : graph + "?$select=id,mail,userPrincipalName",
    tokens.access,
  );
  const email = z
    .email()
    .toLowerCase()
    .parse(p === "gmail" ? me.emailAddress : me.mail || me.userPrincipalName);
  if (email !== flow.email)
    return fail("Selected mailbox did not match the requested address.", 403);
  const key = await addressKey(p + ":" + email);
  if (
    !(await get(c.env, "accounts", key)) &&
    (await list(c.env, "accounts", 8)).length >= 8
  )
    return fail("Disconnect another mailbox first.", 409);
  await put(c.env, "accounts", key, { id: key, email, provider: p, ...tokens });
  await audit(c.env, "Secondary mailbox connected", p);
  return c.redirect("/#Unified%20Inbox");
});
const identifier = z.string().regex(/^[a-f0-9]{64}$/);
app.post("/disconnect", async (c) => {
  const { id } = z.object({ id: identifier }).parse(await c.req.json());
  const account = await get<Account>(c.env, "accounts", id);
  await del(c.env, "accounts", id);
  await audit(
    c.env,
    "Secondary mailbox disconnected",
    account?.provider || "Removed",
  );
  let revoked = false;
  if (account?.provider === "gmail") {
    try {
      revoked = (
        await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          redirect: "error",
          body: new URLSearchParams({ token: account.refresh }),
        })
      ).ok;
    } catch {}
  }
  return c.json({ revoked });
});
async function active(env: Env, id: string) {
  const raw = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='accounts' AND id=?",
  )
    .bind(id)
    .first<string>("value");
  if (!raw) return fail("Mailbox is disconnected.", 403);
  const a = await open<Account>(env, "accounts", id, raw);
  if (!config(env, a.provider).enabled) return fail("Provider disabled.", 403);
  if (a.expires > Date.now() + 90000) return a;
  const tokens = await exchange(env, a.provider, {
    grant_type: "refresh_token",
    refresh_token: a.refresh,
  });
  const updated = { ...a, ...tokens, refresh: tokens.refresh || a.refresh };
  const result = await env.DB.prepare(
    "UPDATE records SET value=?,at=? WHERE bucket='accounts' AND id=? AND value=?",
  )
    .bind(await seal(env, "accounts", id, updated), Date.now(), id, raw)
    .run();
  if (!result.meta.changes)
    return fail("Mailbox changed. Refresh and retry.", 409);
  return updated;
}
app.get("/:id/inbox", async (c) => {
  const a = await active(c.env, identifier.parse(c.req.param("id")));
  const page = z.string().max(2048).optional().parse(c.req.query("page"));
  if (a.provider === "gmail") {
    const query = new URLSearchParams({ maxResults: "8", labelIds: "INBOX" });
    if (page) query.set("pageToken", page);
    const data = await read(google + "messages?" + query, a.access);
    const letters: Letter[] = [];
    for (const m of (data.messages || []).slice(0, 8)) {
      const id = z
        .string()
        .regex(/^[a-zA-Z0-9_-]+$/)
        .parse(m.id);
      const item = await read(
        google + "messages/" + id + "?format=full",
        a.access,
      );
      letters.push({
        account: a.id,
        id,
        subject: header(item.payload, "Subject"),
        from: header(item.payload, "From"),
        date: Number(item.internalDate),
        unread: !!item.labelIds?.includes("UNREAD"),
        body: readBody(item.payload).body,
      });
    }
    return c.json({ letters, next: data.nextPageToken });
  }
  const skip = z.coerce
    .number()
    .int()
    .min(0)
    .max(1000000)
    .parse(page || 0);
  const data = await read(
    graph +
      "/mailFolders/inbox/messages?$select=id,subject,from,body,isRead,receivedDateTime&$orderby=receivedDateTime%20desc&$top=8&$skip=" +
      skip,
    a.access,
  );
  const letters: Letter[] = data.value
    .slice(0, 8)
    .map((m: any) => ({
      account: a.id,
      id: m.id,
      subject: m.subject || "",
      from: m.from?.emailAddress?.address || "",
      date: Date.parse(m.receivedDateTime),
      body: String(m.body?.content || "").slice(0, 50000),
      unread: !m.isRead,
    }));
  // Never forward credentials to a URL returned by a remote mailbox.
  const next = data["@odata.nextLink"]
    ? new URL(data["@odata.nextLink"]).searchParams.get("$skip")
    : null;
  return c.json({ letters, next });
});
