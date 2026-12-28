import { configuredWatch, disableFast, renew } from "./watch";
import { formattedMail } from "../formattedMail";
import { placeholder } from "../draftChecks";
import { directSender, away } from "./away";
import { notifyInbox } from "./push";
import { usage } from "./budget";
import { closeAnswered, incoming } from "./followUps";
import { googleIdentity } from "./identity";
import { digest } from "./workspaces";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import {
  get,
  put,
  del,
  open,
  seal,
  audit,
  type ContextEnv,
  type Env,
} from "./shared";
import {
  decode64,
  url64,
  header,
  readBody,
  originalLayout,
  unsubscribeAddress,
  mime,
  mailSchema,
  type Part,
} from "./googleMime";

const app = new Hono<ContextEnv>().basePath("/google");
export default app;
const scopes = {
  gmail: "gmail.modify",
  calendar: "calendar.events.owned",
  contacts: "contacts.readonly",
  drive: "drive.file",
};
const scopeUrl = (key: keyof typeof scopes) =>
  "https://www.googleapis.com/auth/" + scopes[key];
const base = "https://gmail.googleapis.com/gmail/v1/users/me/";
const callback = (env: Env) => env.ORIGIN + "/api/google/callback";
const configured = (env: Env) =>
  Boolean(
    env.GOOGLE_CLIENT_ID &&
    env.GOOGLE_CLIENT_SECRET &&
    env.OWNER_EMAIL &&
    env.ORIGIN,
  );
const id = z.string().regex(/^[\w-]{1,1024}$/);
const fail = (
  message: string,
  status: 400 | 403 | 409 | 502 | 429 = 400,
): never => {
  throw new HTTPException(status, { message });
};
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)));
type Grant = {
  email: string;
  refresh: string;
  connection?: string;
  scopes: string[];
  token: string;
  expires: number;
};
const grant = (env: Env) => get<Grant>(env, "google", "grant");
async function exchange(env: Env, params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      ...params,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
    }),
  });
  if (!res.ok) {
    if (res.status === 400)
      await put(
        env,
        "google",
        "error",
        "Google authorization expired or denied. Reconnect.",
      );
    return fail("Google authorization failed", 502);
  }
  return z
    .object({
      access_token: z.string(),
      refresh_token: z.string().optional(),
      expires_in: z.number(),
      scope: z.string().optional(),
    })
    .parse(await res.json());
}
export async function readGoogleStatus(env: Env) {
  const g = await grant(env);
  const progress = await get<Progress>(env, "google", "importProgress");
  return {
    fast: !!(await get(env, "google", "fast")),
    watch: configuredWatch(env)
      ? (await get(env, "google", "watch"))?.expiration || 0
      : 0,
    push: !!(await get(env, "google", "push")),
    importing: !!(await get(env, "google", "importEnabled")),
    checked: progress?.checked || 0,
    complete: !!progress?.done,
    restarted: !!progress?.restarted,
    policyReviewed: env.GOOGLE_POLICY_REVIEWED === "true",
    configured: configured(env),
    email: g?.email,
    // Only expose a flag. Never send OAuth challenge data to the browser.
    pending:
      !g?.refresh &&
      !!(await env.DB.prepare(
        "SELECT 1 AS pending FROM records WHERE bucket='google' AND (id='state' OR id GLOB 'state.*') AND at>? LIMIT 1",
      )
        .bind(Date.now() - 600000)
        .first()),
    // An address alone cannot authorize a mailbox or renew an expired token.
    scopes:
      g?.refresh && g.email.toLowerCase() === env.OWNER_EMAIL?.toLowerCase()
        ? g.scopes || []
        : [],
    error: await get(env, "google", "error"),
    lastSync: await get(env, "google", "lastSync"),
  };
}
app.get("/status", async (c) => c.json(await readGoogleStatus(c.env)));
app.post("/connect", async (c) => {
  if (c.env.GOOGLE_POLICY_REVIEWED !== "true")
    return fail(
      "Review Google terms and data handling before connecting. See docs/google.md",
      403,
    );
  const env = c.env;
  if (!configured(env))
    return fail("Configure Google credentials and owner email first", 409);
  const requested = z
    .object({
      reconnect: z.boolean().optional(),
      scopes: z
        .array(z.enum(["calendar", "drive", "contacts"]))
        .max(3)
        .optional(),
    })
    .parse(await c.req.json());
  const keys = [...new Set(["gmail" as const, ...(requested.scopes || [])])];
  const existing = await grant(env);
  if (
    existing?.refresh &&
    !requested.reconnect &&
    existing.email.toLowerCase() === env.OWNER_EMAIL.toLowerCase() &&
    keys.length === existing.scopes.length &&
    keys.every((k) => existing.scopes.includes(k)) &&
    !/permission|authorization|reconnect/i.test(
      (await get(env, "google", "error")) || "",
    )
  )
    return c.json({ connected: true });
  const state = random(),
    verifier = random(),
    browser = random();
  // Each tab gets its own short-lived proof. A second click must not
  // invalidate the first callback. Bound abandoned attempts per workspace.
  await env.DB.prepare(
    "DELETE FROM records WHERE bucket='google' AND (id='state' OR id GLOB 'state.*') AND (at<? OR id IN (SELECT id FROM records WHERE bucket='google' AND id GLOB 'state.*' ORDER BY at DESC LIMIT -1 OFFSET 4))",
  )
    .bind(Date.now() - 600000)
    .run();
  await put(env, "google", "state." + (await digest(state)), {
    state,
    verifier,
    browser,
    keys,
    expires: Date.now() + 600000,
  });
  setCookie(c, "mailosOAuth_" + state, browser, {
    httpOnly: true,
    secure: env.ORIGIN.startsWith("https:"),
    sameSite: "Lax",
    path: "/api/google/callback",
    maxAge: 600,
  });
  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callback(env),
    response_type: "code",
    scope:
      (env.WORKSPACE ? "openid email " : "") + keys.map(scopeUrl).join(" "),
    login_hint: env.OWNER_EMAIL,
    // An earlier grant at Google can outlive the local refresh credential.
    // Only explicit connection actions reach this exchange. Valid grants
    // return above, and ordinary sign-in uses a separate identity flow.
    prompt: "consent",
    access_type: "offline",
    state,
    code_challenge_method: "S256",
    code_challenge: url64(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    ),
  });
  return c.json({
    url: "https://accounts.google.com/o/oauth2/v2/auth?" + query,
  });
});
app.get("/callback", async (c) => {
  if (c.env.GOOGLE_POLICY_REVIEWED !== "true")
    return fail(
      "Review Google terms and data handling before connecting. See docs/google.md",
      403,
    );
  const env = c.env;
  const state = c.req.query("state") || "";
  const browserNavigation = c.req.header("Accept")?.includes("text/html");
  const reject = (reason: string, message: string) =>
    browserNavigation
      ? c.redirect("/?gmail=" + reason + "#Smart%20Inbox")
      : fail(message, 403);
  if (!/^[A-Za-z0-9_-]{43}$/.test(state))
    return reject("expired", "Invalid or expired OAuth flow");
  const name = "mailosOAuth_" + state;
  const legacy = !getCookie(c, name) && !!getCookie(c, "mailosOAuth");
  const key = legacy ? "state" : "state." + (await digest(state));
  const cookie = legacy ? "mailosOAuth" : name;
  const challenge = await get(env, "google", key);
  if (!challenge || challenge.expires < Date.now() || challenge.state !== state)
    return reject("expired", "Invalid or expired OAuth flow");
  if (challenge.browser !== getCookie(c, cookie))
    return reject("browser", "Invalid or expired OAuth flow");
  // Only one callback may consume this proof even if two reads raced.
  if (!(await del(env, "google", key)))
    return reject("expired", "Invalid or expired OAuth flow");
  deleteCookie(c, cookie, { path: "/api/google/callback" });
  // Google can return an error instead of a code. Do not echo provider text
  // or treat cancellation as evidence about a previously granted mailbox.
  const denied = c.req.query("error");
  if (denied) {
    const reason =
      denied === "admin_policy_enforced"
        ? "admin"
        : denied === "org_internal"
          ? "organization"
          : denied === "access_denied"
            ? "denied"
            : denied === "temporarily_unavailable" || denied === "server_error"
              ? "unavailable"
              : "provider";
    return c.redirect("/?gmail=" + reason + "#Smart%20Inbox");
  }
  const code = c.req.query("code");
  if (!code) return c.redirect("/?gmail=permissions#Smart%20Inbox");
  let stage = "exchange";
  try {
    const t = await exchange(env, {
      grant_type: "authorization_code",
      code,
      redirect_uri: callback(env),
      code_verifier: challenge.verifier,
    });
    // Google lets people decline individual optional permissions. Store only
    // the intersection and never infer Gmail access from an identity token.
    const returned = new Set(t.scope?.split(/\s+/));
    const granted = (challenge.keys as (keyof typeof scopes)[]).filter((key) =>
      returned.has(scopeUrl(key)),
    );
    if (!granted.includes("gmail"))
      return c.redirect("/?gmail=permissions#Smart%20Inbox");
    if (!t.refresh_token) return c.redirect("/?gmail=offline#Smart%20Inbox");
    if (env.WORKSPACE) {
      stage = "identity";
      const identity = await googleIdentity(t.access_token);
      if (
        (await digest(identity.sub)) !== env.SUBJECT_HASH ||
        identity.email !== env.OWNER_EMAIL
      )
        return reject("account", "Use the Google account you signed in with");
    }
    stage = "profile";
    const profile = await request(t.access_token, base + "profile");
    if (profile.emailAddress.toLowerCase() !== env.OWNER_EMAIL.toLowerCase())
      return reject("account", "Wrong Google account");
    stage = "save";
    await put(env, "google", "grant", {
      email: profile.emailAddress,
      refresh: t.refresh_token,
      connection: random(),
      token: t.access_token,
      expires: Date.now() + t.expires_in * 1000,
      scopes: granted,
    });
    stage = "sync";
    await del(env, "google", "error");
    await del(env, "google", "retry");
    await audit(env, "Google connected", granted.join(", "));
    // Keep authorization even if the initial bounded read fails. The existing
    // scheduler and manual sync can retry without asking for consent again.
    try {
      if ((await usage(env)).defer)
        return c.redirect("/?gmail=deferred#Integrations");
      await syncMailbox(env, false, false, true);
    } catch {
      return c.redirect("/?gmail=sync#Integrations");
    }
    return c.redirect(
      granted.length < challenge.keys.length
        ? "/?gmail=partial#Integrations"
        : "/?gmail=connected#Smart%20Inbox",
    );
  } catch (error) {
    if (!browserNavigation) throw error;
    return c.redirect(
      "/?gmail=" +
        stage +
        (stage === "sync" ? "#Integrations" : "#Smart%20Inbox"),
    );
  }
});
app.post("/disconnect", async (c) => {
  const g = await grant(c.env);
  await disableFast(c.env);
  await del(c.env, "google", "grant");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM ai_job"),
    c.env.DB.prepare("DELETE FROM records WHERE bucket IN ('google','tones')"),
    c.env.DB.prepare(
      "DELETE FROM records WHERE bucket='outbox' AND id IN (SELECT id FROM engine_jobs WHERE kind='send' AND state IN ('queued','held'))",
    ),
    c.env.DB.prepare(
      "DELETE FROM engine_jobs WHERE kind='send' AND id NOT LIKE 'send-away-%' AND state IN ('queued','held')",
    ),
    c.env.DB.prepare(
      "UPDATE engine_jobs SET state='cancelled' WHERE kind='send' AND id LIKE 'send-away-%' AND state IN ('queued','held')",
    ),
  ]);

  await audit(c.env, "Google disconnected", "Local credentials removed");
  if (g) {
    const res = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      body: new URLSearchParams({ token: g.refresh }),
    }).catch(() => null);
    if (!res?.ok)
      return fail(
        "Local credentials removed. Revoke access in Google Account settings.",
        502,
      );
  }
  return c.json({ ok: true });
});
async function auth(env: Env, key: keyof typeof scopes = "gmail") {
  if (env.GOOGLE_POLICY_REVIEWED !== "true")
    return fail("Google access is paused", 403);
  const g = await grant(env);
  if (
    !g ||
    g.email.toLowerCase() !== env.OWNER_EMAIL.toLowerCase() ||
    !g.scopes.includes(key)
  )
    return fail("Connect Google and grant " + key + " permissions", 403);
  if (g.expires > Date.now() + 60000) return g;
  if (g.connection) {
    const current = await get(env, "google", "access");
    if (
      current?.connection === g.connection &&
      current.expires > Date.now() + 60000
    )
      return { ...g, token: current.token };
  }
  const t = await exchange(env, {
    grant_type: "refresh_token",
    refresh_token: g.refresh,
  });
  // Do not write back refresh results over a concurrent revocation.
  if ((await grant(env))?.refresh !== g.refresh)
    return fail("Google account changed", 409);
  if (g.connection)
    await put(env, "google", "access", {
      connection: g.connection,
      token: t.access_token,
      expires: Date.now() + t.expires_in * 1000,
    });
  return { ...g, token: t.access_token };
}
async function request(
  token: string,
  url: string,
  payload?: unknown,
  method = payload ? "POST" : "GET",
  allow404 = false,
): Promise<any> {
  const response = await fetch(url, {
    method,
    // Bound stalled reads so a sync can release its lease and back off.
    // Delivery and other mutations keep their existing handling.
    signal: method === "GET" ? AbortSignal.timeout(15000) : undefined,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: "manual",
  });
  if (response.status === 404 && allow404) return null;
  if (response.status === 400 && allow404 && url.includes("pageToken="))
    return fail("Expired Google page token", 409);
  if (response.status === 429) return fail("Google rate limit reached", 429);
  if (response.status === 401 || response.status === 403)
    return fail("Google permission denied. Check scopes and API access.", 403);
  if (!response.ok)
    return fail("Google API request failed (" + response.status + ")", 502);
  return response.status === 204 ? {} : response.json();
}
async function outgoing(
  env: Env,
  input: unknown,
  draftId?: string,
  isDraft = false,
  automatic = false,
) {
  const m = mailSchema.parse(input);
  const g = await auth(env);
  const ref = m.threadId
    ? (
        await request(
          g.token,
          base +
            "threads/" +
            m.threadId +
            "?format=metadata&metadataHeaders=Message-ID",
        )
      ).messages.at(-1)
    : null;
  const message = mime(
    m,
    g.email,
    ref ? header(ref.payload, "message-id") : undefined,
    automatic,
  );
  if (isDraft)
    return request(
      g.token,
      base + "drafts" + (draftId ? "/" + draftId : ""),
      { message },
      draftId ? "PUT" : "POST",
    );
  if ((await get(env, "settings", "main"))?.paused)
    return fail("Delivery paused", 409);
  return request(g.token, base + "messages/send", message);
}
export async function send(
  env: Env,
  input: unknown,
  automatic = false,
): Promise<{ id: string; threadId?: string }> {
  const { id, threadId } = await outgoing(
    env,
    input,
    undefined,
    false,
    automatic,
  );
  return { id, threadId };
}
// Fetch only IDs, labels, timestamps and the Auto-Submitted header.
// Missing history cannot establish no reply.
export async function checkReply(env: Env, thread: string, source: string) {
  const g = await auth(env);
  const result = await request(
    g.token,
    base +
      "threads/" +
      id.parse(thread) +
      "?format=metadata&metadataHeaders=Auto-Submitted&fields=messages(id,labelIds,internalDate,payload(headers))",
    undefined,
    "GET",
    true,
  );
  const rows: {
    id: string;
    labelIds: string[];
    internalDate: string;
    payload?: Part;
  }[] = result?.messages || [];
  const anchor = rows.findIndex((m) => m.id === source);
  if (anchor < 0) return "unknown";
  return rows.slice(anchor + 1).some((m) =>
    incoming({
      id: m.id,
      labels: m.labelIds,
      date: Number(m.internalDate),
      threadId: thread,
      autoSubmitted: m.payload
        ? header(m.payload, "Auto-Submitted")
        : undefined,
    }),
  )
    ? "answered"
    : "waiting";
}
app.post("/draft", async (c) => {
  const body = mailSchema
    .extend({ draftId: id.optional() })
    .parse(await c.req.json());
  const draft = await outgoing(c.env, body, body.draftId, true);
  await audit(c.env, "Draft saved", draft.id);
  return c.json({ id: draft.id });
});
import { enqueueSend, enqueueSeries, seriesAction } from "./engineSend";
app.post("/series", async (c) => {
  const { key, action } = z
    .object({ key: z.uuid(), action: z.enum(["pause", "resume", "cancel"]) })
    .parse(await c.req.json());
  await seriesAction(c.env, key, action);
  return c.json({ ok: true });
});
app.post("/send", async (c) => {
  const body = mailSchema
    .extend({
      confirmPlaceholder: z.boolean().optional(),
      key: z.uuid(),
      repeat: z.object({ days: z.number(), count: z.number() }).optional(),
      due: z
        .number()
        .int()
        .nonnegative()
        .max(Date.now() + 366 * 86400000)
        .optional(),
    })
    .parse(await c.req.json());
  if (
    (placeholder.test(body.subject + " " + body.body) ||
      (!!body.html && placeholder.test(formattedMail(body.html).plain))) &&
    !body.confirmPlaceholder
  )
    return c.json(
      {
        error:
          "Replace placeholders or explicitly confirm them before sending.",
      },
      409,
    );
  await auth(c.env);
  if (body.repeat)
    return c.json(
      await enqueueSeries(
        c.env,
        body,
        body.key,
        body.due || 0,
        body.repeat.days,
        body.repeat.count,
      ),
    );
  return c.json(
    await enqueueSend(
      c.env,
      mailSchema.parse(body),
      body.key,
      body.due || Date.now(),
    ),
  );
});

async function download(
  env: Env,
  token: string,
  key: string,
  historical: boolean,
  archive = false,
) {
  const data = await request(
    token,
    base + "messages/" + id.parse(key) + "?format=full",
    undefined,
    "GET",
    true,
  );
  if (!data) {
    await del(env, "messages", key);
    return null;
  }
  const p: Part = data.payload;
  const message = {
    id: key,
    threadId: data.threadId,
    date: Number(data.internalDate),
    labels: data.labelIds || [],
    subject: header(p, "Subject"),
    from: header(p, "From"),
    to: header(p, "To"),
    cc: header(p, "Cc"),
    replyTo: header(p, "Reply-To"),
    autoSubmitted: header(p, "Auto-Submitted"),
    unsubscribe: unsubscribeAddress(p),
    direct: historical ? undefined : directSender(p, env.OWNER_EMAIL),
    ...readBody(p),
    historical,
  };
  // Negative timestamps keep older imports out of live triage and behind recent mail.
  if (archive)
    await env.DB.prepare(
      "INSERT OR IGNORE INTO records VALUES('messages',?,?,?)",
    )
      .bind(
        key,
        await seal(env, "messages", key, message),
        Math.min(
          0,
          Number.isFinite(message.date) ? message.date - 8640000000000000 : -1,
        ),
      )
      .run();
  else await put(env, "messages", key, message);
  return message;
}
// Cap in-flight requests and drain each group before advancing its history cursor.
async function fetchGroup(
  env: Env,
  token: string,
  ids: string[],
  fresh = new Set<string>(),
  archive = false,
) {
  const messages = [];
  for (let start = 0; start < ids.length; start += 3) {
    const group = await Promise.allSettled(
      ids
        .slice(start, start + 3)
        .map((key) => download(env, token, key, !fresh.has(key), archive)),
    );
    for (const item of group) {
      if (item.status === "rejected") throw item.reason;
      if (item.value) messages.push(item.value);
    }
  }
  if (fresh.size)
    await closeAnswered(
      env,
      messages.filter((m) => fresh.has(m.id)),
    );
  return messages;
}

type Progress = {
  page?: string;
  checked: number;
  done: boolean;
  restarted?: boolean;
};
app.post("/backfill", async (c) => {
  if (!(await grant(c.env))) return fail("Connect Gmail first", 409);
  const { enabled } = z
    .object({ enabled: z.boolean() })
    .parse(await c.req.json());
  await put(c.env, "google", "importEnabled", enabled);
  return c.json({ ok: true });
});

// Page independently of the live history checkpoint. Pause takes effect after
// the current group. Replaying a partial page never replaces newer records.
async function backfill(env: Env, token: string) {
  if (!(await get(env, "google", "importEnabled"))) return;
  const previous = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket='google' AND id='importProgress'",
  ).first<string>("value");
  const progress: Progress = previous
    ? await open(env, "google", "importProgress", previous)
    : { checked: 0, done: false };
  if (progress.done || (await usage(env)).defer) return;
  const query = new URLSearchParams({
    maxResults: "8",
    includeSpamTrash: "true",
  });
  if (progress.page) query.set("pageToken", progress.page);
  let next: Progress;
  try {
    const batch = await request(
      token,
      base + "messages?" + query,
      undefined,
      "GET",
      true,
    );
    if (!batch) return;
    const keys = z
      .array(z.object({ id }))
      .max(8)
      .parse(batch.messages || [])
      .map((m) => m.id);
    if (keys.length) {
      const known = await env.DB.prepare(
        "SELECT id FROM records WHERE bucket='messages' AND id IN (" +
          keys.map(() => "?").join(",") +
          ")",
      )
        .bind(...keys)
        .all<{ id: string }>();
      await fetchGroup(
        env,
        token,
        keys.filter((k) => !known.results.some((x) => x.id === k)),
        new Set(),
        true,
      );
    }
    next = {
      checked: progress.checked + keys.length,
      page: batch.nextPageToken,
      done: !batch.nextPageToken,
    };
  } catch (e) {
    if (!(
      e instanceof HTTPException && e.message === "Expired Google page token"
    ))
      throw e;
    next = { checked: 0, done: false, restarted: true };
  }
  const encrypted = await seal(env, "google", "importProgress", next);
  if (previous)
    await env.DB.prepare(
      "UPDATE records SET value=?,at=? WHERE bucket='google' AND id='importProgress' AND value=?",
    )
      .bind(encrypted, Date.now(), previous)
      .run();
  else
    await env.DB.prepare(
      "INSERT OR IGNORE INTO records SELECT 'google','importProgress',?,? WHERE EXISTS(SELECT 1 FROM records WHERE bucket='google' AND id='importEnabled')",
    )
      .bind(encrypted, Date.now())
      .run();
}

async function readHistory(
  token: string,
  cursor: { history: string; page?: string },
) {
  const query = new URLSearchParams({
    startHistoryId: cursor.history,
    maxResults: "10",
  });
  if (cursor.page) query.set("pageToken", cursor.page);
  return request(token, base + "history?" + query, undefined, "GET", true);
}
type HistorySnapshot = {
  history: string;
  data: Awaited<ReturnType<typeof readHistory>>;
};
async function pull(env: Env, token: string, snapshot?: HistorySnapshot) {
  let cursor = await get(env, "google", "cursor");
  if (cursor?.history) {
    // Reuse the preflight only when the checkpoint still matches under lease.
    const data =
      snapshot &&
      !cursor.page &&
      !cursor.offset &&
      snapshot.history === cursor.history
        ? snapshot.data
        : await readHistory(token, cursor);
    if (data) {
      const fresh = new Set<string>(),
        keys = new Set<string>();
      // Preserve the existing order for partially processed pages. Gmail
      // may describe a change only in a typed list, or in both lists.
      const removed = new Set<string>();
      for (const h of data.history || [])
        for (const m of h.messages || []) keys.add(m.id);
      for (const h of data.history || []) {
        for (const { message } of h.messagesAdded || []) {
          fresh.add(message.id);
          keys.add(message.id);
        }
        for (const { message } of h.labelsAdded || []) keys.add(message.id);
        for (const { message } of h.labelsRemoved || []) keys.add(message.id);
        for (const { message } of h.messagesDeleted || []) {
          keys.add(message.id);
          removed.add(message.id);
        }
      }
      if (
        !keys.size &&
        !data.nextPageToken &&
        !cursor.page &&
        !cursor.offset &&
        data.historyId === cursor.history
      ) {
        await backfill(env, token);
        return;
      }
      // Each bounded chunk resumes at the previous successful offset.
      const offset = cursor.offset || 0;
      const batch = [...keys].slice(offset, offset + 10);
      // messagesDeleted means permanently gone. Trash is a label change.
      for (const key of batch)
        if (removed.has(key)) await del(env, "messages", id.parse(key));
      const received = await fetchGroup(
        env,
        token,
        batch.filter((key) => !removed.has(key)),
        fresh,
      );
      if (fresh.size) await away(env, received);
      const alert = () =>
        received.some(
          (m) =>
            fresh.has(m.id) &&
            m.labels.includes("INBOX") &&
            m.labels.includes("UNREAD"),
        )
          ? notifyInbox(env).catch(() => {})
          : undefined;
      if (keys.size > offset + 10) {
        await put(env, "google", "cursor", { ...cursor, offset: offset + 10 });
        await alert();
        return;
      }
      await put(
        env,
        "google",
        "cursor",
        data.nextPageToken
          ? { history: cursor.history, page: data.nextPageToken }
          : { history: data.historyId },
      );
      await alert();
      if (!keys.size && !data.nextPageToken) await backfill(env, token);
      return;
    }
    cursor = null;
  }
  const initial =
    cursor?.initial || (await request(token, base + "profile")).historyId;
  const query = new URLSearchParams({
    maxResults: "10",
    includeSpamTrash: "true",
  });
  if (cursor?.page) query.set("pageToken", cursor.page);
  const batch = await request(
    token,
    base + "messages?" + query,
    undefined,
    "GET",
    true,
  );
  if (!batch) return fail("Expired Google page token", 409);
  await fetchGroup(
    env,
    token,
    (batch.messages || []).map((m: { id: string }) => m.id),
  );
  // Bound the historical cache. Older conversations are available via search.
  const pages = (cursor?.pages || 0) + 1;
  await put(
    env,
    "google",
    "cursor",
    batch.nextPageToken && pages < 5
      ? { initial, pages, page: batch.nextPageToken }
      : { history: initial },
  );
}
// A quick check already holds the browser rate claim. Only take the
// mailbox write lease when there is work. pull rereads the current cursor.
export async function sync(env: Env, manual = false, quick = false) {
  await syncMailbox(env, manual, quick);
}

async function syncMailbox(
  env: Env,
  manual: boolean,
  quick: boolean,
  initialInbox = false,
) {
  let held = false;
  let nonce = "";
  async function acquire() {
    if (held) return true;
    nonce = String(Date.now() + 90000) + ":" + crypto.randomUUID();
    const lease = await env.DB.prepare(
      "INSERT INTO records(bucket,id,value,at) VALUES('syncLock','gmail',?,0) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value WHERE CASE WHEN instr(records.value,':')>0 THEN CAST(records.value AS INTEGER)<? ELSE records.at<? END",
    )
      .bind(nonce, Date.now(), Date.now() - 90000)
      .run();
    held = !!lease.meta.changes;
    if (!held && manual) fail("Sync already in progress", 409);
    return held;
  }
  if (!(await grant(env))) {
    if (manual) fail("Connect Gmail first", 409);
    return;
  }
  const retry = await get(env, "google", "retry");
  if (!manual && retry?.after > Date.now()) return;
  const probe =
    !initialInbox &&
    !manual &&
    !quick &&
    !retry &&
    !configuredWatch(env) &&
    !(await get(env, "google", "importEnabled")) &&
    !(await get(env, "google", "error"));
  if (!quick && !probe && !(await acquire())) return;
  try {
    const g = await auth(env);
    let snapshot: HistorySnapshot | undefined;
    if (probe) {
      const cursor = await get(env, "google", "cursor");
      if (cursor?.history && !cursor.page && !cursor.offset) {
        const data = await readHistory(g.token, cursor);
        // No mail or cursor changes. Only update the displayed sync time.
        // Leave error and retry records alone in case another sync created them.
        if (
          data?.historyId === cursor.history &&
          !data.nextPageToken &&
          !data.history?.length
        ) {
          await put(env, "google", "lastSync", Date.now());
          return;
        }
        snapshot = { history: cursor.history, data };
      }
    }
    if (quick) {
      const cursor = await get(env, "google", "cursor");
      if (!cursor?.history) return;
      if (!cursor.page && !cursor.offset) {
        const profile = await request(g.token, base + "profile");
        if (profile.historyId === cursor.history) return "unchanged";
      }
    }
    if (!(await acquire())) return;
    if (probe || quick) {
      const current = await grant(env);
      if (
        !current ||
        current.connection !== g.connection ||
        current.refresh !== g.refresh
      )
        return;
    }
    if (initialInbox) {
      // Seed only the inbox. Leave the all-mail history checkpoint untouched
      // so this short read cannot skip messages or trigger automation.
      const batch = await request(
        g.token,
        base + "messages?labelIds=INBOX&maxResults=5",
      );
      const ids = (batch.messages || [])
        .slice(0, 5)
        .map((m: { id: string }) => m.id);
      await fetchGroup(env, g.token, ids);
    } else {
      if (!quick) await renew(env, g.token).catch(() => {});
      await pull(env, g.token, snapshot);
    }
    await put(env, "google", "lastSync", Date.now());
    await del(env, "google", "error");
    await del(env, "google", "retry");
  } catch (e) {
    if (!(await acquire())) throw e;
    if (e instanceof HTTPException && e.message === "Expired Google page token")
      await del(env, "google", "cursor");
    const delay = Math.min(3600000, (retry?.delay || 450000) * 2);
    await put(env, "google", "retry", { delay, after: Date.now() + delay });
    await put(
      env,
      "google",
      "error",
      e instanceof HTTPException ? e.message : "Synchronization failed",
    );
    throw e;
  } finally {
    if (held)
      await env.DB.prepare(
        "UPDATE records SET value='0' WHERE bucket='syncLock' AND id='gmail' AND value=?",
      )
        .bind(nonce)
        .run();
  }
}
app.post("/fast", async (c) => {
  const { enabled } = z
    .object({ enabled: z.boolean() })
    .parse(await c.req.json());
  if (!enabled) await disableFast(c.env);
  else {
    if (!(await get(c.env, "google", "push")))
      return fail("Enable browser alerts first", 409);
    const g = await auth(c.env);
    await put(c.env, "google", "fast", true);
    await renew(c.env, g.token, true);
  }
  return c.json({ ok: true });
});
app.post("/check-new", async (c) => {
  const env = c.env;
  if (
    !(await get(env, "google", "fast")) ||
    !(await get(env, "google", "push")) ||
    (await get(env, "settings", "main"))?.paused ||
    (await usage(env)).defer
  )
    return c.json({ checked: false });
  if (
    configuredWatch(env) &&
    (await get(env, "google", "watch"))?.expiration > Date.now()
  )
    return c.json({ checked: false });
  const now = Date.now();
  if (!env.claimCheck || !(await env.claimCheck(env, now)))
    return c.json({ checked: false });
  const last = await get(env, "google", "lastSync");
  const verified = await syncMailbox(env, false, true);
  const changed = last !== (await get(env, "google", "lastSync"));
  // A deferred check (backoff, lost lease, missing grant) cannot validate cache.
  // Send a duration to avoid relying on the browser and server clocks matching.
  const unchangedMs =
    verified === "unchanged" && !changed && typeof last === "number" && last > 0
      ? Math.max(0, now - last)
      : undefined;
  return c.json({ checked: true, changed, unchangedMs });
});
app.post("/sync", async (c) => {
  await sync(c.env, true);
  return c.json({ ok: true });
});
app.get("/layout/:key", async (c) => {
  const key = id.parse(c.req.param("key"));
  const g = await auth(c.env);
  const message = await request(
    g.token,
    base + "messages/" + key + "?format=full&fields=id,payload",
    undefined,
    "GET",
    true,
  );
  c.header("Cache-Control", "private, no-store");
  return c.json({
    html:
      message?.id === key && message.payload
        ? originalLayout(message.payload)
        : null,
  });
});
app.get("/cached/:key", async (c) => {
  const m = await get(c.env, "messages", id.parse(c.req.param("key")));
  return m
    ? c.json(m)
    : c.json(
        {
          error:
            "This source is no longer cached. Search Gmail for the original.",
        },
        404,
      );
});
app.get("/messages", async (c) => {
  const offset = z.coerce
    .number()
    .int()
    .min(0)
    .max(5000000)
    .parse(c.req.query("offset") || 0);
  const rows = await c.env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket='messages' ORDER BY at DESC,id LIMIT 150 OFFSET ?",
  )
    .bind(offset)
    .all<{ id: string; value: string }>();
  const data = await Promise.all(
    rows.results.map((r) => open<any>(c.env, "messages", r.id, r.value)),
  );
  return c.json(data.sort((a, b) => b.date - a.date));
});
export async function searchMail(
  env: Env,
  query: string,
  page?: string,
  assistant = false,
) {
  const g = await auth(env);
  const params = new URLSearchParams({
    q: z.string().max(500).parse(query),
    maxResults: "10",
    includeSpamTrash: assistant ? "false" : "true",
  });
  if (page) params.set("pageToken", z.string().max(2048).parse(page));
  const data = await request(g.token, base + "messages?" + params);
  const messages = await fetchGroup(
    env,
    g.token,
    (data.messages || []).slice(0, 10).map((row: { id: string }) => row.id),
  );
  return { messages, nextPageToken: data.nextPageToken };
}
app.get("/search", async (c) =>
  c.json(await searchMail(c.env, c.req.query("q") || "", c.req.query("page"))),
);
const changes = z.object({
  ids: z.array(id).min(1).max(500),
  add: z.array(id).max(50).optional(),
  remove: z.array(id).max(50).optional(),
  trash: z.boolean().optional(),
});
export async function modify(env: Env, input: unknown): Promise<void> {
  const g = await auth(env),
    m = changes.parse(input);
  if (m.trash !== undefined && m.ids.length > 10)
    return fail("Trash or restore up to 10 messages at once");
  if (m.trash === undefined)
    await request(g.token, base + "messages/batchModify", {
      ids: m.ids,
      addLabelIds: m.add || [],
      removeLabelIds: m.remove || [],
    });
  for (const key of m.ids.slice(0, 10)) {
    if (m.trash !== undefined)
      await request(
        g.token,
        base + "messages/" + key + (m.trash ? "/trash" : "/untrash"),
        {},
      );
    await download(env, g.token, key, true);
  }
  await audit(env, "Gmail labels changed", String(m.ids.length));
}
app.post("/modify", async (c) => {
  await modify(c.env, await c.req.json());
  return c.json({ ok: true });
});
app.get("/labels", async (c) =>
  c.json((await request((await auth(c.env)).token, base + "labels")).labels),
);
app.post("/labels", async (c) => {
  const data = z
    .object({ name: z.string().trim().min(1).max(128) })
    .parse(await c.req.json());
  return c.json(
    await request((await auth(c.env)).token, base + "labels", data),
  );
});
app.get("/attachment/:messageId/:attachmentId", async (c) => {
  const data = await request(
    (await auth(c.env)).token,
    base +
      "messages/" +
      id.parse(c.req.param("messageId")) +
      "/attachments/" +
      id.parse(c.req.param("attachmentId")),
  );
  return new Response(decode64(data.data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

const calendar =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const dates = z.object({
  start: z.iso.datetime({ offset: true }),
  end: z.iso.datetime({ offset: true }),
});
const validRange = (value: { start: string; end: string }) =>
  Date.parse(value.end) > Date.parse(value.start);
type Event = {
  recurringEventId?: string;
  id: string;
  summary?: string;
  description?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  attendees?: { email: string }[];
};
app.get("/calendar", async (c) => {
  const range = dates.refine(validRange).parse(c.req.query());
  const g = await auth(c.env, "calendar");
  const query = new URLSearchParams({
    timeMin: range.start,
    timeMax: range.end,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "1000",
  });
  const data = await request(g.token, calendar + "?" + query);
  return c.json(
    (data.items || []).map((item: Event) => ({
      id: item.id,
      series: item.recurringEventId,
      title: item.summary || "(Untitled)",
      description: item.description || "",
      start: item.start.dateTime || item.start.date,
      end: item.end.dateTime || item.end.date,
      guests: item.attendees?.map((a) => a.email).filter(Boolean) || [],
    })),
  );
});
app.get("/calendar/series", async (c) => {
  const key = id.parse(c.req.query("id"));
  const g = await auth(c.env, "calendar");
  const event = await request(g.token, calendar + "/" + key);
  const rule =
    event.recurrence?.length === 1 &&
    /^RRULE:FREQ=(DAILY|WEEKLY);COUNT=(\d+)$/.exec(event.recurrence[0]);
  if (
    !rule ||
    Number(rule[2]) > 12 ||
    !event.start?.dateTime ||
    !event.end?.dateTime
  )
    return fail(
      "Edit this series in Google Calendar. Mailora supports timed daily and weekly series of up to 12 events.",
    );
  return c.json({
    id: key,
    title: event.summary,
    description: event.description || "",
    start: event.start.dateTime,
    end: event.end.dateTime,
    zone: event.start.timeZone,
    guests: event.attendees?.map((a: { email: string }) => a.email) || [],
    frequency: rule[1],
    count: Number(rule[2]),
  });
});
app.post("/calendar", async (c) => {
  const v = dates
    .extend({
      title: z.string().trim().min(1).max(512),
      id: id.optional(),
      description: z.string().max(10000).optional(),
      guests: z.array(z.email()).max(50).optional(),
      repeat: z
        .object({
          frequency: z.enum(["DAILY", "WEEKLY"]),
          count: z.number().int().min(2).max(12),
          zone: z
            .string()
            .max(80)
            .refine((zone) => {
              try {
                new Intl.DateTimeFormat("en", { timeZone: zone });
                return true;
              } catch {
                return false;
              }
            }),
        })
        .optional(),
    })
    .refine(validRange)
    .parse(await c.req.json());
  const g = await auth(c.env, "calendar");
  if ((await get(c.env, "settings", "main"))?.paused)
    return fail("Actions paused", 409);
  const data = await request(
    g.token,
    calendar + (v.id ? "/" + v.id : "") + "?sendUpdates=all",
    {
      summary: v.title,
      description: v.description,
      start: { dateTime: v.start, timeZone: v.repeat?.zone },
      end: { dateTime: v.end, timeZone: v.repeat?.zone },
      recurrence: v.repeat
        ? ["RRULE:FREQ=" + v.repeat.frequency + ";COUNT=" + v.repeat.count]
        : undefined,
      attendees: v.guests?.map((email) => ({ email })),
    },
    v.id ? "PATCH" : "POST",
  );
  await audit(
    c.env,
    v.id ? "Calendar event edited" : "Calendar event created",
    data.id,
  );
  return c.json({ id: data.id });
});
app.get("/contacts", async (c) => {
  const g = await auth(c.env, "contacts");
  const data = await request(
    g.token,
    "https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=1000",
  );
  type Contact = {
    names?: { displayName: string }[];
    emailAddresses?: { value: string }[];
  };
  return c.json(
    (data.connections || []).flatMap(
      (person: Contact) =>
        person.emailAddresses?.map(({ value }) => ({
          email: value,
          name: person.names?.[0]?.displayName || value,
        })) || [],
    ),
  );
});
app.get("/drive", async (c) => {
  const g = await auth(c.env, "drive");
  const name = z
    .string()
    .max(150)
    .parse(c.req.query("q") || "")
    .replace(/[\\']/g, "\\$&");
  const params = new URLSearchParams({
    q: "trashed = false" + (name ? " and name contains '" + name + "'" : ""),
    fields: "nextPageToken,files(id,name,mimeType,modifiedTime)",
    pageSize: "100",
  });
  if (c.req.query("page"))
    params.set("pageToken", z.string().max(2048).parse(c.req.query("page")));
  return c.json(
    await request(
      g.token,
      "https://www.googleapis.com/drive/v3/files?" + params,
    ),
  );
});

app.post("/unsubscribe", async (c) => {
  const input = z.object({ id, to: z.email() }).parse(await c.req.json());
  const message = await get(c.env, "messages", input.id);
  if (!message || message.unsubscribe !== input.to)
    return fail("Refresh this message first", 409);
  await auth(c.env);
  return c.json(
    await enqueueSend(
      c.env,
      { to: input.to, subject: "Unsubscribe", body: "Unsubscribe" },
      "unsub-" + (await digest(input.id + ":" + input.to)),
      Date.now(),
    ),
  );
});
