import tools from "./googleTools";
import { availability, initialHours } from "./googleSlots";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import {
  get,
  put,
  del,
  audit,
  list,
  open,
  seal,
  type ContextEnv,
  type Env,
} from "./shared";
import {
  decode64,
  url64,
  header,
  readBody,
  mime,
  mailSchema,
  type Part,
} from "./googleMime";

const app = new Hono<ContextEnv>().basePath("/google");
export default app;
app.route("/", tools);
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
app.get("/status", async (c) => {
  const g = await grant(c.env);
  return c.json({
    full: !!(await get(c.env, "google", "full")),
    backfilling: !!(await get(c.env, "google", "backfill"))?.active,
    historyPages: (await get(c.env, "google", "backfill"))?.pages || 0,
    policyReviewed: c.env.GOOGLE_POLICY_REVIEWED === "true",
    configured: configured(c.env),
    email: g?.email,
    scopes: g?.scopes || [],
    error: await get(c.env, "google", "error"),
    lastSync: await get(c.env, "google", "lastSync"),
  });
});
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
      scopes: z
        .array(z.enum(["calendar", "drive", "contacts"]))
        .max(3)
        .optional(),
    })
    .parse(await c.req.json());
  const keys = [...new Set(["gmail" as const, ...(requested.scopes || [])])];
  const state = random(),
    verifier = random(),
    browser = random();
  await put(env, "google", "state", {
    state,
    verifier,
    browser,
    keys,
    expires: Date.now() + 600000,
  });
  setCookie(c, "mailosOAuth", browser, {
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
    scope: keys.map(scopeUrl).join(" "),
    login_hint: env.OWNER_EMAIL,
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
  const env = c.env,
    challenge = await get(env, "google", "state"),
    code = c.req.query("code");
  if (
    !challenge ||
    !code ||
    challenge.expires < Date.now() ||
    challenge.state !== c.req.query("state") ||
    challenge.browser !== getCookie(c, "mailosOAuth")
  )
    return fail("Invalid or expired OAuth flow", 403);
  await del(env, "google", "state");
  deleteCookie(c, "mailosOAuth", { path: "/api/google/callback" });
  const t = await exchange(env, {
    grant_type: "authorization_code",
    code,
    redirect_uri: callback(env),
    code_verifier: challenge.verifier,
  });
  if (
    !t.refresh_token ||
    !challenge.keys.every((k: keyof typeof scopes) =>
      t.scope?.split(" ").includes(scopeUrl(k)),
    )
  )
    return fail("Missing Google permissions or offline access", 403);
  const profile = await request(t.access_token, base + "profile");
  if (profile.emailAddress.toLowerCase() !== env.OWNER_EMAIL.toLowerCase())
    return fail("Wrong Google account", 403);
  await put(env, "google", "grant", {
    email: profile.emailAddress,
    refresh: t.refresh_token,
    connection: random(),
    token: t.access_token,
    expires: Date.now() + t.expires_in * 1000,
    scopes: challenge.keys,
  });
  await del(env, "google", "error");
  await del(env, "google", "retry");
  await audit(env, "Google connected", challenge.keys.join(", "));
  return c.redirect("/");
});
app.post("/disconnect", async (c) => {
  const g = await grant(c.env);
  await del(c.env, "google", "grant");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM ai_job"),
    c.env.DB.prepare("DELETE FROM records WHERE bucket='google'"),
    c.env.DB.prepare(
      "DELETE FROM records WHERE bucket='outbox' AND id IN (SELECT id FROM engine_jobs WHERE kind='send' AND state='queued')",
    ),
    c.env.DB.prepare(
      "DELETE FROM engine_jobs WHERE kind='send' AND state='queued'",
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
export async function auth(env: Env, key: keyof typeof scopes = "gmail") {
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
export async function request(
  token: string,
  url: string,
  payload?: unknown,
  method = payload ? "POST" : "GET",
  allow404 = false,
): Promise<any> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: "error",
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
  expectedMessageId?: string,
  deliveryId?: string,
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
  if (expectedMessageId !== undefined && ref?.id !== expectedMessageId)
    return fail(
      "Conversation changed. Review the latest reply before sending.",
      409,
    );
  const message = mime(
    m,
    g.email,
    ref ? header(ref.payload, "message-id") : undefined,
    deliveryId ? await deliveryHeader(deliveryId) : undefined,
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
async function deliveryHeader(job: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(job),
  );
  return "<mailos." + url64(new Uint8Array(digest)) + "@mailos.invalid>";
}
export async function reconcileSent(env: Env, job: string) {
  const g = await auth(env);
  const expected = await deliveryHeader(job);
  const params = new URLSearchParams({
    q: "in:sent rfc822msgid:" + expected.slice(1, -1),
    maxResults: "2",
  });
  const data = await request(g.token, base + "messages?" + params);
  if (data.messages?.length !== 1) return false;
  const item = await request(
    g.token,
    base +
      "messages/" +
      id.parse(data.messages[0].id) +
      "?format=metadata&metadataHeaders=Message-ID",
  );
  return (
    item.labelIds?.includes("SENT") === true &&
    header(item.payload, "message-id") === expected
  );
}
export async function send(
  env: Env,
  input: unknown,
  expectedMessageId?: string,
  deliveryId?: string,
): Promise<{ id: string }> {
  const { id } = await outgoing(
    env,
    input,
    undefined,
    false,
    expectedMessageId,
    deliveryId,
  );
  return { id };
}
app.post("/draft", async (c) => {
  const body = mailSchema
    .extend({ draftId: id.optional() })
    .parse(await c.req.json());
  const draft = await outgoing(c.env, body, body.draftId, true);
  await audit(c.env, "Draft saved", draft.id);
  return c.json({ id: draft.id });
});
import { enqueueSend } from "./engineSend";
app.post("/send", async (c) => {
  const body = mailSchema
    .extend({
      key: z.uuid(),
      due: z
        .number()
        .int()
        .nonnegative()
        .max(Date.now() + 366 * 86400000)
        .optional(),
    })
    .parse(await c.req.json());
  await auth(c.env);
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
  reuse?: { refreshTimestamp: boolean },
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
  // Search and owner label edits must not mark unprocessed mail historical.
  const previous = reuse
    ? (
        await env.DB.prepare(
          "SELECT value,at FROM records WHERE bucket='messages' AND id=?",
        )
          .bind(key)
          .all<{ value: string; at: number }>()
      ).results[0]
    : undefined;
  const cached = previous
    ? await open(env, "messages", key, previous.value)
    : undefined;
  const message = extractMessage(data, cached?.historical ?? historical);
  const now = Date.now();
  const at = Math.min(now, message.date || now);
  if (previous && previous.at === at) {
    const same = JSON.stringify(cached) === JSON.stringify(message);
    if (same && !reuse?.refreshTimestamp) return message;
    // Updating only the ciphertext keeps the chronological index stable.
    // Never restore a row deleted or replaced by a concurrent operation.
    const value = same
      ? previous.value
      : await seal(env, "messages", key, message);
    const batch = [];
    if (!same)
      batch.push(
        env.DB.prepare(
          "UPDATE records SET value=? WHERE bucket='messages' AND id=? AND value=?",
        ).bind(value, key, previous.value),
      );
    batch.push(
      env.DB.prepare(
        "UPDATE google_cache SET fetched_at=? WHERE id=? AND EXISTS (SELECT 1 FROM records WHERE bucket='messages' AND id=? AND value=?)",
      ).bind(now, key, key, value),
    );
    const results = await env.DB.batch(batch);
    if (results.some((result) => !result.meta.changes))
      return fail("Message changed during refresh. Sync and check Gmail.", 409);
    return message;
  }
  const encrypted = await seal(env, "messages", key, message);
  await env.DB.batch([
    // The insert trigger records wall time before the chronological sort key is set.
    env.DB.prepare(
      "INSERT OR REPLACE INTO records(bucket,id,value,at) VALUES('messages',?,?,?)",
    ).bind(key, encrypted, now),
    env.DB.prepare(
      "UPDATE records SET at=? WHERE bucket='messages' AND id=?",
    ).bind(at, key),
  ]);
  return message;
}
type GmailMessage = {
  id: string;
  threadId: string;
  internalDate: string;
  labelIds?: string[];
  payload: Part;
};
function extractMessage(data: GmailMessage, historical: boolean) {
  const key = id.parse(data.id);
  const p: Part = data.payload;
  const message = {
    id: key,
    threadId: data.threadId,
    date: Number(data.internalDate),
    labels: data.labelIds || [],
    subject: header(p, "Subject"),
    messageId: header(p, "Message-ID").trim().slice(0, 512),
    from: header(p, "From"),
    to: header(p, "To"),
    cc: header(p, "Cc"),
    bcc: header(p, "Bcc"),
    replyTo: header(p, "Reply-To"),
    unsubscribe: header(p, "List-Unsubscribe").slice(0, 1000),
    ...readBody(p),
    historical,
  };
  return message;
}

export async function journeyThread(env: Env, threadId: string) {
  const params = new URLSearchParams({ format: "metadata" });
  for (const name of [
    "From",
    "To",
    "Subject",
    "Cc",
    "Bcc",
    "Reply-To",
    "Auto-Submitted",
    "List-Id",
    "Message-ID",
  ])
    params.append("metadataHeaders", name);
  return request(
    (await auth(env)).token,
    base + "threads/" + id.parse(threadId) + "?" + params,
  );
}
app.get("/thread/:threadId", async (c) => {
  const thread = await request(
    (await auth(c.env)).token,
    base + "threads/" + id.parse(c.req.param("threadId")) + "?format=full",
  );
  const messages = (thread.messages as GmailMessage[]).map((item) =>
    extractMessage(item, true),
  );
  return c.json(messages.sort((a, b) => a.date - b.date));
});
app.get("/cached/:id", async (c) => {
  const row = await get(c.env, "messages", id.parse(c.req.param("id")));
  if (!row)
    throw new HTTPException(404, {
      message: "Message unavailable in local cache",
    });
  return c.json(row);
});
app.get("/drafts", async (c) => {
  const params = new URLSearchParams({
    maxResults: "50",
    fields: "nextPageToken,drafts(id,message(id,threadId))",
  });
  if (c.req.query("page"))
    params.set("pageToken", z.string().max(2048).parse(c.req.query("page")));
  const data = await request(
    (await auth(c.env)).token,
    base + "drafts?" + params,
  );
  return c.json({
    drafts: data.drafts || [],
    nextPageToken: data.nextPageToken,
  });
});
app.get("/cache", async (c) => {
  const page = z.coerce
    .number()
    .int()
    .min(0)
    .max(100000)
    .parse(c.req.query("page") || 0);
  const rows = await c.env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket='messages' ORDER BY at DESC,id LIMIT 51 OFFSET ?",
  )
    .bind(50 * page)
    .all<{ id: string; value: string }>();
  const messages = await Promise.all(
    rows.results
      .slice(0, 50)
      .map((row) => open(c.env, "messages", row.id, row.value)),
  );
  return c.json({ messages, more: rows.results.length > 50 });
});
async function exclusive(env: Env, work: () => Promise<void>) {
  const now = Date.now();
  const value = await seal(env, "google", "lease", crypto.randomUUID());
  const lock = await env.DB.prepare(
    "INSERT INTO records(bucket,id,value,at) VALUES('google','lease',?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value,at=excluded.at WHERE records.at<?",
  )
    .bind(value, now, now - 300000)
    .run();
  if (!lock.meta.changes) return fail("Synchronization already running", 409);
  try {
    await work();
  } finally {
    await env.DB.prepare(
      "DELETE FROM records WHERE bucket='google' AND id='lease' AND value=?",
    )
      .bind(value)
      .run();
  }
}
app.post("/history", async (c) => {
  const { full } = z.object({ full: z.boolean() }).parse(await c.req.json());
  await exclusive(c.env, async () => {
    if (!(await grant(c.env))) return fail("Connect Gmail first", 409);
    await put(c.env, "google", "full", full);
    await put(c.env, "google", "backfill", {
      active: true,
      pages: 0,
      started: Date.now(),
    });
    await audit(
      c.env,
      "Historical sync",
      full ? "All pages requested" : "Recent messages only",
    );
  });
  return c.json({ ok: true });
});
async function pull(env: Env, token: string) {
  let cursor = await get(env, "google", "cursor");
  if (cursor?.history) {
    const query = new URLSearchParams({
      startHistoryId: cursor.history,
      maxResults: "10",
    });
    if (cursor.page) query.set("pageToken", cursor.page);
    const data = await request(
      token,
      base + "history?" + query,
      undefined,
      "GET",
      true,
    );
    if (data) {
      const fresh = new Set<string>(),
        keys = new Set<string>();
      for (const h of data.history || []) {
        for (const m of h.messagesAdded || []) fresh.add(m.message.id);
        for (const m of h.messages || []) keys.add(m.id);
        for (const entry of [
          ...(h.messagesAdded || []),
          ...(h.messagesDeleted || []),
          ...(h.labelsAdded || []),
          ...(h.labelsRemoved || []),
        ])
          keys.add(entry.message.id);
      }
      // Each bounded chunk resumes at the previous successful offset.
      let count = 0;
      for (const key of [...keys].slice(cursor.offset || 0)) {
        if (count === 10) {
          await put(env, "google", "cursor", {
            ...cursor,
            offset: (cursor.offset || 0) + count,
          });
          return;
        }
        await download(env, token, key, !fresh.has(key));
        count++;
      }
      await put(
        env,
        "google",
        "cursor",
        data.nextPageToken
          ? { history: cursor.history, page: data.nextPageToken }
          : { history: data.historyId },
      );
      if (count <= 3) await backfill(env, token);
      return;
    }
    cursor = null;
  }
  // Establish history immediately. Incremental changes take priority during long imports.
  const initial =
    cursor?.initial || (await request(token, base + "profile")).historyId;
  await put(env, "google", "backfill", {
    active: true,
    started: Date.now(),
    pages: 0,
  });
  await put(env, "google", "cursor", { history: initial });
  await backfill(env, token);
}
async function backfill(env: Env, token: string) {
  const state = await get(env, "google", "backfill");
  if (!state?.active) return;
  const full = await get(env, "google", "full");
  const query = new URLSearchParams({
    maxResults: "10",
    includeSpamTrash: "true",
  });
  if (state.page) query.set("pageToken", state.page);
  const batch = await request(
    token,
    base + "messages?" + query,
    undefined,
    "GET",
    true,
  );
  if (!batch) return fail("Expired Google page token", 409);
  for (const m of batch.messages || []) await download(env, token, m.id, true);
  const pages = state.pages + 1;
  const active = !!batch.nextPageToken && (full || pages < 5);
  await put(env, "google", "backfill", {
    started: state.started,
    pages,
    active,
    page: active ? batch.nextPageToken : undefined,
    pruning: full && !active,
  });
}
async function prune(env: Env) {
  if (!(await get(env, "google", "full"))) {
    await env.DB.prepare(
      "DELETE FROM records WHERE bucket='messages' AND id IN (SELECT id FROM records WHERE bucket='messages' ORDER BY at DESC,id LIMIT 100 OFFSET 250)",
    ).run();
    return;
  }
  const state = await get(env, "google", "backfill");
  if (state?.pruning) {
    const result = await env.DB.prepare(
      "DELETE FROM records WHERE bucket='messages' AND id IN (SELECT id FROM google_cache WHERE fetched_at<? ORDER BY fetched_at LIMIT 100)",
    )
      .bind(state.started)
      .run();
    if (result.meta.changes < 100)
      await put(env, "google", "backfill", { ...state, pruning: false });
  }
}
export async function sync(env: Env, manual = false): Promise<void> {
  if (!(await grant(env))) {
    if (manual) fail("Connect Gmail first", 409);
    return;
  }
  await exclusive(env, async () => {
    const retry = await get(env, "google", "retry");
    if (!manual && retry?.after > Date.now()) return;
    try {
      const g = await auth(env);
      await pull(env, g.token);
      await prune(env);
      await put(env, "google", "lastSync", Date.now());
      await del(env, "google", "error");
      await del(env, "google", "retry");
    } catch (e) {
      if (
        e instanceof HTTPException &&
        e.message === "Expired Google page token"
      )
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
    }
  });
}
app.post("/sync", async (c) => {
  await sync(c.env, true);
  return c.json({ ok: true });
});
app.get("/messages", async (c) => {
  const data = await list(c.env, "messages", 150);
  return c.json(data.sort((a, b) => b.date - a.date));
});
app.get("/search", async (c) => {
  const g = await auth(c.env);
  const params = new URLSearchParams({
    q: z
      .string()
      .max(500)
      .parse(c.req.query("q") || ""),
    maxResults: "10",
    includeSpamTrash: "true",
  });
  if (c.req.query("page"))
    params.set("pageToken", z.string().max(2048).parse(c.req.query("page")));
  const data = await request(g.token, base + "messages?" + params);
  const messages = [];
  const state = await get(c.env, "google", "backfill");
  const refreshTimestamp = !!(state?.active || state?.pruning);
  for (const row of data.messages || []) {
    const m = await download(c.env, g.token, row.id, true, {
      refreshTimestamp,
    });
    if (m) messages.push(m);
  }
  return c.json({ messages, nextPageToken: data.nextPageToken });
});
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
  const scan = await get(env, "google", "backfill");
  const refreshTimestamp = !!(scan?.active || scan?.pruning);
  for (const key of m.ids.slice(0, 10)) {
    if (m.trash !== undefined)
      await request(
        g.token,
        base + "messages/" + key + (m.trash ? "/trash" : "/untrash"),
        {},
      );
    await download(env, g.token, key, true, { refreshTimestamp });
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

app.get("/availability", async (c) =>
  c.json((await get(c.env, "preferences", "hours")) || initialHours),
);
app.post("/availability", async (c) => {
  const schedule = availability.parse(await c.req.json());
  await put(c.env, "preferences", "hours", schedule);
  await audit(c.env, "Calendar availability updated", "Working hours");
  return c.json(schedule);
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
  id: string;
  summary?: string;
  description?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  attendees?: { email: string }[];
  transparency?: string;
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
  if (data.nextPageToken)
    return fail("Too many events in this range. Choose a shorter view.", 409);
  return c.json(
    (data.items || []).map((item: Event) => ({
      id: item.id,
      busy: item.transparency !== "transparent",
      title: item.summary || "(Untitled)",
      description: item.description || "",
      start: item.start.dateTime || item.start.date,
      end: item.end.dateTime || item.end.date,
      guests: item.attendees?.map((a) => a.email).filter(Boolean) || [],
    })),
  );
});
app.post("/calendar", async (c) => {
  const v = dates
    .extend({
      title: z.string().trim().min(1).max(512),
      id: id.optional(),
      description: z.string().max(10000).optional(),
      guests: z.array(z.email()).max(50).optional(),
      reminder: z.number().int().min(0).max(40320).nullable().optional(),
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
      start: { dateTime: v.start },
      end: { dateTime: v.end },
      reminders:
        v.reminder === undefined
          ? undefined
          : {
              useDefault: false,
              overrides:
                v.reminder === null
                  ? []
                  : [{ method: "popup", minutes: v.reminder }],
            },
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
