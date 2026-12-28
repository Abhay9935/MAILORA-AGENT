import { afterEach, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { meter, usage, limits } from "../apps/api/budget";
import api from "../apps/api/index";
import {
  invite,
  signIn,
  resolveMember,
  changeAccess,
} from "../apps/api/workspaces";
import { get, put, type Env } from "../apps/api/shared";
const origin = "https://test.example";
function database() {
  const sql = new DatabaseSync(":memory:");
  for (const f of readdirSync("database/migrations").sort())
    sql.exec(readFileSync("database/migrations/" + f, "utf8"));
  function prepare(query: string) {
    const q = () => sql.prepare(query);
    let args: any[] = [];
    return {
      bind(...a: any[]) {
        args = a;
        return this;
      },
      async first(k?: string) {
        const r = q().get(...args);
        return k ? r?.[k] : r;
      },
      async all() {
        const results = q().all(...args);
        return { results, meta: { rows_read: results.length } };
      },
      async run() {
        const result = q().run(...args);
        return { meta: { ...result, rows_written: result.changes } };
      },
    };
  }
  const DB = {
    prepare,
    batch: async (items: any[]) => Promise.all(items.map((s) => s.run())),
  };
  return {
    DB,
    KEY: btoa("k".repeat(32)),
    ADMIN_PASSWORD: "example-test-password",
    ORIGIN: origin,
    GOOGLE_CLIENT_ID: "test",
    GOOGLE_CLIENT_SECRET: "test",
    GOOGLE_POLICY_REVIEWED: "true",
  } as unknown as Env;
}
async function call(
  env: Env,
  path: string,
  token = "",
  body?: any,
  workspace = "",
) {
  const pending: Promise<unknown>[] = [];
  const r = await api.fetch(
    new Request(origin + "/api/" + path, {
      headers: {
        Cookie: token,
        "X-Workspace": workspace,
        Origin: origin,
        "Content-Type": "application/json",
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
    {
      waitUntil(p: Promise<unknown>) {
        pending.push(p);
      },
    } as ExecutionContext,
  );
  await Promise.all(pending);
  return r;
}
afterEach(() => vi.unstubAllGlobals());
it("keeps mail, settings, memory, jobs and erase separate from admin and other users", async () => {
  const env = database();
  const admin = (
    await call(env, "login", "", { password: env.ADMIN_PASSWORD })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
  const users = [];
  for (const who of ["alice", "bob"]) {
    const email = who + "@example.org";
    expect((await call(env, "members", admin, { email })).status).toBe(200);
    const token = await signIn(env, email, who);
    const member = (await resolveMember(env, token))!;
    const cookie = "mailos=" + token;
    users.push({ cookie, member });
    await put(member, "messages", "same", {
      subject: who,
      date: 10,
      body: "text",
      from: email,
      id: "same",
      labels: ["INBOX"],
    });
    expect((await call(env, "memory", cookie, { text: who })).status).toBe(200);
    expect(
      (await call(env, "ai/ask", cookie, { question: who, mode: "rules" }))
        .status,
    ).toBe(200);
    expect((await call(env, "members", cookie)).status).toBe(403);
    expect((await call(env, "engine/tick", cookie, {})).status).toBe(200);
  }
  const [a, b] = users;
  expect(await get(env, "messages", "same")).toBeNull();
  for (const endpoint of ["memory", "google/messages", "ai"]) {
    const result = await (await call(env, endpoint, b.cookie)).text();
    expect(result).toContain("bob");
    expect(result).not.toContain("alice");
  }
  await call(env, "settings", a.cookie, { paused: true });
  expect((await (await call(env, "settings", b.cookie)).json()).paused).toBe(
    false,
  );
  expect(
    (await call(env, "erase", a.cookie, { confirm: "ERASE" })).status,
  ).toBe(200);
  expect((await call(env, "memory", a.cookie)).status).toBe(401);
  expect((await call(env, "memory", b.cookie)).status).toBe(200);
  await changeAccess(env, b.member.WORKSPACE!, false);
  expect((await call(env, "settings", b.cookie)).status).toBe(401);
  await changeAccess(env, b.member.WORKSPACE!, true);
  expect((await call(env, "settings", b.cookie)).status).toBe(401);
  expect((await call(env, "members", admin)).status).toBe(200);
});
it("signs in with identity only, then connects an explicitly approved mailbox", async () => {
  const env = database();
  const email = "first@example.org";
  await invite(env, email);
  const start = await call(env, "signin", "", {});
  const query = new URL((await start.json()).url).searchParams;
  expect(query.get("scope")).toBe("openid email");
  expect(query.has("prompt")).toBe(false);
  expect(query.get("code_challenge_method")).toBe("S256");
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  const callback = "google/callback?state=" + query.get("state") + "&code=test";
  let sub = "123";
  const mock = vi.fn(async (input: string) =>
    Response.json(
      input.endsWith("userinfo")
        ? { email, email_verified: true, sub }
        : input.endsWith("profile")
          ? { emailAddress: email }
          : {
              access_token: "token",
              refresh_token: "refresh",
              expires_in: 3600,
              scope: "https://www.googleapis.com/auth/gmail.modify",
            },
    ),
  );
  vi.stubGlobal("fetch", mock);
  expect((await call(env, callback)).headers.get("location")).toContain(
    "cancelled",
  );
  const result = await call(env, callback, cookie);
  expect(result.headers.get("location")).toBe("/#Integrations");
  const session = result.headers
    .getSetCookie()
    .find((k) => k.startsWith("mailos="))!
    .split(";")[0];
  const mismatch = await call(env, "google/connect", session, { scopes: [] });
  const wrongState = new URL((await mismatch.json()).url).searchParams.get(
    "state",
  );
  const wrongCookie = mismatch.headers.get("set-cookie")!.split(";")[0];
  sub = "changed";
  expect(
    (
      await call(
        env,
        "google/callback?state=" + wrongState + "&code=mismatch",
        session + "; " + wrongCookie,
      )
    ).status,
  ).toBe(403);
  sub = "123";
  const connect = await call(env, "google/connect", session, { scopes: [] });
  const pending = await (await call(env, "google/status", session)).json();
  expect(pending.pending).toBe(true);
  expect(pending.scopes).toEqual([]);
  expect(pending).not.toHaveProperty("state");
  const params = new URL((await connect.json()).url).searchParams;
  expect(params.get("prompt")).toBe("consent");
  expect(params.get("access_type")).toBe("offline");
  const state = params.get("state");
  const oauth = connect.headers.get("set-cookie")!.split(";")[0];
  const done = await call(
    env,
    "google/callback?state=" + state + "&code=second",
    session + "; " + oauth,
  );
  expect(done.status).toBe(302);
  expect(
    (await (await call(env, "google/status", session)).json()).pending,
  ).toBe(false);
  expect((await (await call(env, "google/status", session)).json()).email).toBe(
    email,
  );
  expect(
    await (await call(env, "google/connect", session, { scopes: [] })).json(),
  ).toEqual({ connected: true });
  const again = await call(env, "signin", "", {});
  const signState = new URL((await again.json()).url).searchParams.get("state");
  const signCookie = again.headers.get("set-cookie")!.split(";")[0];
  const back = await call(
    env,
    "google/callback?state=" + signState + "&code=return",
    signCookie,
  );
  expect(back.headers.get("location")).toBe("/#Smart%20Inbox");
  const chooser = await call(env, "signin", "", { choose: true });
  expect(new URL((await chooser.json()).url).searchParams.get("prompt")).toBe(
    "select_account",
  );
  expect((await call(env, "logout", session, {})).status).toBe(200);
  expect((await call(env, "memory", session)).status).toBe(401);
});
it("runs scheduled work for an enabled tester and skips suspended testers", async () => {
  const { default: pages } = await import("../apps/api/pages");
  const env = Object.assign(database(), {
    SCHEDULE_TOKEN: "test-schedule",
    ASSETS: {} as Fetcher,
  });
  const since = Date.now();
  const accounts = [];
  for (const name of ["one", "two"]) {
    const email = name + "@example.org";
    await invite(env, email);
    accounts.push((await resolveMember(env, await signIn(env, email, name)))!);
  }
  await changeAccess(env, accounts[1].WORKSPACE!, false);
  const ctx = { waitUntil: () => {} } as ExecutionContext;
  const res = await pages.fetch(
    new Request(origin + "/api/internal/sync", {
      method: "POST",
      headers: { Authorization: "Bearer test-schedule" },
    }),
    env,
    ctx,
  );
  expect(res.status).toBe(204);
  const cron = await get(accounts[0], "system", "cron");
  expect(cron.at).toBeGreaterThanOrEqual(since);
  expect(cron.failed).toEqual([]);
  expect(await get(accounts[1], "system", "cron")).toBeNull();
});

it("requires an invitation and keeps the first verified identity bound to the address", async () => {
  const env = database();
  const email = "invited@example.org";
  await expect(signIn(env, email, "first")).rejects.toThrow();
  await invite(env, email);
  await signIn(env, email, "first");
  await expect(signIn(env, email, "someone-else")).rejects.toThrow();
  await expect(signIn(env, email, "first")).resolves.toMatch(/^m[.]/);
});
it("activates a reserved workspace after Google verifies the invited email", async () => {
  const env = database();
  const email = "reserved@example.org";
  await invite(env, email);
  await env.DB.prepare("UPDATE workspaces SET profile=''").run();
  const token = await signIn(env, email, "google-user");
  expect((await resolveMember(env, token))?.OWNER_EMAIL).toBe(email);
});
it("requires both release flags for new signups and respects paused accounts", async () => {
  const env = database();
  env.SELF_SIGNUP = "true";
  env.GOOGLE_POLICY_REVIEWED = "false";
  const email = "new@example.org";
  await expect(signIn(env, email, "new")).rejects.toThrow();
  env.GOOGLE_POLICY_REVIEWED = "true";
  const token = await signIn(env, email, "new");
  const member = await resolveMember(env, token);
  expect(member?.OWNER_EMAIL).toBe(email);
  await changeAccess(env, member!.WORKSPACE!, false);
  await expect(signIn(env, email, "new")).rejects.toThrow();
});
it("allows direct signups beyond ten and preserves existing access", async () => {
  const env = database();
  env.SELF_SIGNUP = "true";
  env.GOOGLE_POLICY_REVIEWED = "true";
  const first = await signIn(env, "first@example.org", "first");
  for (let i = 1; i <= 15; i++) {
    const email = `member${i}@example.org`;
    const token = await signIn(env, email, `google-${i}`);
    expect((await resolveMember(env, token))?.OWNER_EMAIL).toBe(email);
  }
  expect((await resolveMember(env, first))?.OWNER_EMAIL).toBe(
    "first@example.org",
  );
  await expect(signIn(env, "first@example.org", "first")).resolves.toMatch(
    /^m[.]/,
  );
});
it("limits a scheduled minute to three independent calls and stops early on idle", async () => {
  const scheduler = (await import("../apps/api/scheduler")).default;
  const more = () =>
    new Response(null, { status: 204, headers: { "X-Mailora-More": "1" } });
  const fetcher = vi.fn(async () => more());
  vi.stubGlobal("fetch", fetcher);
  await scheduler.scheduled({} as ScheduledController, {
    SCHEDULE_TOKEN: "sample",
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  fetcher
    .mockClear()
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await scheduler.scheduled({} as ScheduledController, {
    SCHEDULE_TOKEN: "sample",
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rotates due users and waits four minutes before repeating a mailbox", async () => {
  const { nextWorkspace, moreDue } = await import("../apps/api/workspaces");
  const env = database();
  env.SELF_SIGNUP = "true";
  for (const n of ["one", "two", "three"])
    await signIn(env, n + "@example.org", n);
  const now = Date.now();
  const first = await nextWorkspace(env, now);
  expect(await moreDue(env, now)).toBe(true);
  const second = await nextWorkspace(env, now + 1);
  const third = await nextWorkspace(env, now + 2);
  expect(
    new Set([first?.OWNER_EMAIL, second?.OWNER_EMAIL, third?.OWNER_EMAIL]).size,
  ).toBe(3);
  expect(await moreDue(env, now + 239999)).toBe(false);
  expect((await nextWorkspace(env, now + 240000))?.OWNER_EMAIL).toBe(
    first?.OWNER_EMAIL,
  );
});
it("sends only the optional filter to Gmail and uses older results in the user's assistant", async () => {
  const env = database();
  env.SELF_SIGNUP = "true";
  const email = "member@example.org";
  const token = await signIn(env, email, "member");
  const member = (await resolveMember(env, token))!;
  await put(member, "google", "grant", {
    email,
    scopes: ["gmail"],
    token: "test",
    expires: Date.now() + 3600000,
  });
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ messages: [{ id: "old" }] }))
    .mockResolvedValueOnce(
      Response.json({
        threadId: "thread",
        internalDate: "1700000000000",
        labelIds: ["INBOX"],
        payload: {
          headers: [{ name: "Subject", value: "Report" }],
          mimeType: "text/plain",
          body: { data: btoa("Slides are due Friday.") },
        },
      }),
    );
  vi.stubGlobal("fetch", mock);
  const res = await call(env, "ai/context", "mailos=" + token, {
    question: "Show deadlines",
    gmailQuery: "subject:Report before:2025/01/01",
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    evidence: [{ subject: "Report", excerpt: "Slides are due Friday." }],
  });
  expect(mock).toHaveBeenCalledTimes(2);
  const params = new URL(mock.mock.calls[0][0]).searchParams;
  expect(params.get("q")).toBe("subject:Report before:2025/01/01");
  expect(params.get("includeSpamTrash")).toBe("false");
  expect(await get(env, "messages", "old")).toBeNull();
  expect(await get(member, "google", "cursor")).toBeNull();
});
it("isolates reply preferences, infers only from the active user's sent mail, and waits for save", async () => {
  const env = database();
  env.SELF_SIGNUP = "true";
  const a = await signIn(env, "alice@example.org", "A");
  const b = await signIn(env, "bob@example.org", "B");
  const member = (await resolveMember(env, a))!;
  for (let i = 0; i < 4; i++) {
    await put(member, "messages", "sent" + i, {
      date: i,
      labels: [i === 3 ? "INBOX" : "SENT"],
      body: "Hello Team,\nPrivate agenda\nCheers,\nAlice",
    });
  }
  const hint = await (
    await call(env, "reply-style/suggest", "mailos=" + a, {})
  ).json();
  expect(hint).toEqual({
    count: 3,
    greeting: "Hello",
    closing: "Cheers",
    tone: "Brief",
  });
  expect(await get(member, "settings", "reply-style")).toBeNull();
  const style = {
    tone: "Formal",
    greeting: "Dear",
    closing: "Sincerely",
    name: "Alice",
    days: 5,
  };
  expect((await call(env, "reply-style", "mailos=" + a, style)).status).toBe(
    200,
  );
  expect(await (await call(env, "reply-style", "mailos=" + a)).json()).toEqual(
    style,
  );
  expect(
    await (await call(env, "reply-style", "mailos=" + b)).json(),
  ).toMatchObject({ name: "", days: 0 });
  expect(
    await (await call(env, "reply-style/suggest", "mailos=" + b, {})).json(),
  ).toMatchObject({ count: 0 });
});

it("requires Google verification for each account and keeps its mailbox private", async () => {
  const env = Object.assign(database(), { SELF_SIGNUP: "true" });
  const old = await signIn(env, "first@example.org", "first");
  const a = (await resolveMember(env, old))!;
  const original = "mailos=" + old;
  const first = a.WORKSPACE!;
  for (const bucket of ["messages", "drafts", "outbox", "google"])
    await put(a, bucket, "sample", { owner: "first" });
  const start = await call(env, "signin", original, { add: true }, first);
  const state = new URL((await start.json()).url).searchParams.get("state");
  const proof = start.headers.get("set-cookie")!.split(";")[0];
  const callback = "google/callback?state=" + state + "&code=test";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) =>
      Response.json(
        input.endsWith("userinfo")
          ? { email: "other@example.org", sub: "other", email_verified: true }
          : { access_token: "test" },
      ),
    ),
  );
  expect((await call(env, callback, proof)).headers.get("location")).toContain(
    "expired",
  );
  const done = await call(env, callback, original + "; " + proof);
  const cookie = done.headers
    .getSetCookie()
    .find((k) => k.startsWith("mailos="))!
    .split(";")[0];
  expect(await resolveMember(env, old)).toBeNull();
  const b = (await resolveMember(env, cookie.slice(7)))!;
  const second = b.WORKSPACE!;
  expect(b.OWNER_EMAIL).toBe("other@example.org");
  for (const bucket of ["messages", "drafts", "outbox", "google"])
    expect(await get(b, bucket, "sample")).toBeNull();
  expect(await (await call(env, "mailboxes", cookie)).json()).toEqual([
    { id: first, email: "first@example.org" },
  ]);
  const change = (id: string, active: string) =>
    call(env, "mailboxes/switch", cookie, { id }, active);
  expect((await change("a".repeat(32), second)).status).toBe(403);
  expect((await change(first, second)).status).toBe(200);
  expect(
    (await call(env, "memory", cookie, { text: "stale" }, second)).status,
  ).toBe(401);
  expect(
    (
      await get(
        (await resolveMember(env, cookie.slice(7)))!,
        "outbox",
        "sample",
      )
    ).owner,
  ).toBe("first");
  await changeAccess(env, second, false);
  await changeAccess(env, second, true);
  expect((await change(second, first)).status).toBe(403);
  await call(env, "logout", cookie, {});
  expect((await call(env, "mailboxes", cookie)).status).toBe(401);
  expect(
    await env.DB.prepare("SELECT count(*) AS n FROM mailbox_access").first("n"),
  ).toBe(0);
});

it("resumes older mail after interruption without replacing recent messages or running rules", async () => {
  const env = Object.assign(database(), { SELF_SIGNUP: "true" });
  const email = "archive@example.org",
    token = await signIn(env, email, "archive"),
    cookie = "mailos=" + token;
  const member = (await resolveMember(env, token))!;
  await put(member, "google", "grant", {
    email,
    scopes: ["gmail"],
    token: "test",
    expires: Date.now() + 3600000,
  });
  await put(member, "google", "cursor", { history: "1" });
  await put(member, "messages", "current", { date: 100, subject: "new" });
  const run = () => call(env, "google/sync", cookie, {});
  const toggle = (enabled: boolean) =>
    call(env, "google/backfill", cookie, { enabled });
  let broken = true;
  const pages: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/history"))
        return Response.json({ historyId: "2" });
      if (url.pathname.endsWith("/messages")) {
        const page = url.searchParams.get("pageToken") || "first";
        pages.push(page);
        return Response.json(
          page === "first"
            ? {
                messages: [{ id: "current" }, { id: "old" }],
                nextPageToken: "two",
              }
            : { messages: [{ id: "older" }] },
        );
      }
      if (input.includes("/older?") && broken)
        return new Response(null, { status: 429 });
      return Response.json({
        internalDate: "50",
        threadId: "t",
        labelIds: ["INBOX"],
        payload: {
          mimeType: "text/plain",
          headers: [],
          body: { data: btoa("example") },
        },
      });
    }),
  );
  await run();
  expect(pages).toEqual([]);
  await toggle(true);
  expect((await run()).status).toBe(200);
  await toggle(false);
  await run();
  expect(pages).toEqual(["first"]);
  await toggle(true);
  expect((await run()).status).toBe(429);
  broken = false;
  await run();
  await run();
  expect(pages).toEqual(["first", "two", "two"]);
  expect((await get(member, "messages", "current")).subject).toBe("new");
  expect((await get(member, "messages", "older")).historical).toBe(true);
  expect(await (await call(env, "google/status", cookie)).json()).toMatchObject(
    { complete: true, checked: 3 },
  );
  expect(
    await member.DB.prepare(
      "SELECT count(*) AS n FROM records WHERE bucket='messages' AND at>0",
    ).first("n"),
  ).toBe(1);
  expect(
    (await (await call(env, "google/messages?offset=1", cookie)).json()).length,
  ).toBe(2);
});

it("pushes no mailbox content, respects quiet mode and removes expired endpoints", async () => {
  const { notifyInbox } = await import("../apps/api/push");
  const env = Object.assign(database(), { SELF_SIGNUP: "true" });
  const token = await signIn(env, "push@example.org", "push");
  const member = (await resolveMember(env, token))!,
    cookie = "mailos=" + token;
  await put(member, "google", "grant", { email: member.OWNER_EMAIL });
  const { publicKey } = await (await call(env, "push/key", cookie, {})).json();
  expect(
    (
      await call(env, "push", cookie, {
        publicKey,
        endpoint: "https://example.org/device",
      })
    ).status,
  ).toBe(400);
  const endpoint = "https://fcm.googleapis.com/fcm/send/fixture";
  expect(
    (await call(env, "push", cookie, { publicKey, endpoint })).status,
  ).toBe(200);
  const send = vi.fn(
    async (_url: string, _options: RequestInit) =>
      new Response(null, { status: 410 }),
  );
  vi.stubGlobal("fetch", send);
  await put(member, "modes", "active", "Do Not Disturb");
  await notifyInbox(member);
  expect(send).not.toHaveBeenCalled();
  await put(member, "modes", "active", "Personal");
  await notifyInbox(member);
  expect(send).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    expect.objectContaining({
      method: "POST",
      redirect: "manual",
      body: new Uint8Array(0),
    }),
  );
  expect(await get(member, "google", "push")).toBeNull();
});

async function connected() {
  const env = Object.assign(database(), { SELF_SIGNUP: "true" });
  const email = "sample@example.org",
    token = await signIn(env, email, "sample"),
    cookie = "mailos=" + token;
  const member = (await resolveMember(env, token))!;
  await put(member, "google", "grant", {
    email,
    scopes: ["gmail"],
    token: "test",
    expires: Date.now() + 3600000,
  });
  return { env, member, cookie };
}
it("requires a recent cleanup preview, rechecks labels and restores the last batch", async () => {
  const { env, member, cookie } = await connected();
  let starred = false;
  const changes: any[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname;
      if (path.endsWith("/batchModify")) {
        changes.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/messages"))
        return Response.json({
          messages: [{ id: "promo" }, { id: "protected" }],
        });
      return Response.json({
        internalDate: "100",
        threadId: "t",
        labelIds: [
          "INBOX",
          "CATEGORY_PROMOTIONS",
          ...(starred && path.endsWith("/protected") ? ["STARRED"] : []),
        ],
        payload: {
          headers: [],
          mimeType: "text/plain",
          body: { data: btoa("sale") },
        },
      });
    }),
  );
  expect((await call(env, "cleanup", cookie)).status).toBe(200);
  const preview = await (await call(env, "cleanup/preview", cookie, {})).json();
  expect(preview.rows).toHaveLength(2);
  expect(changes).toEqual([]);
  starred = true;
  const apply = () =>
    call(env, "cleanup/apply", cookie, { key: preview.key, daily: true });
  expect((await apply()).status).toBe(200);
  expect((await apply()).status).toBe(409);
  expect(changes[0]).toMatchObject({
    ids: ["promo"],
    removeLabelIds: ["INBOX"],
  });
  expect(await get(member, "google", "cleanupDue")).toBeGreaterThan(Date.now());
  const { at } = await (await call(env, "cleanup", cookie)).json();
  expect((await call(env, "cleanup/undo", cookie, { at })).status).toBe(200);
  expect(changes[1]).toMatchObject({ ids: ["promo"], addLabelIds: ["INBOX"] });
  expect(await get(member, "google", "cleanupDue")).toBeNull();
});
it("only offers supported list addresses and deduplicates approved unsubscribe mail", async () => {
  const { unsubscribeAddress } = await import("../apps/api/googleMime");
  const parse = (value: string) =>
    unsubscribeAddress({
      mimeType: "text/plain",
      headers: [{ name: "List-Unsubscribe", value }],
    });
  expect(
    parse("<mailto:list@example.org?cc=outside@example.org>"),
  ).toBeUndefined();
  expect(parse("<https://example.org/>")).toBeUndefined();
  const to = parse("<mailto:list@example.org?subject=unsubscribe>");
  expect(to).toBe("list@example.org");
  const { env, member, cookie } = await connected();
  await put(member, "messages", "list", { unsubscribe: to });
  const mock = vi.fn(async () =>
    Response.json({ id: "message", threadId: "thread" }),
  );
  vi.stubGlobal("fetch", mock);
  expect(
    (
      await call(env, "google/unsubscribe", cookie, {
        id: "list",
        to: "other@example.org",
      })
    ).status,
  ).toBe(409);
  for (let i = 0; i < 2; i++)
    expect(
      await (
        await call(env, "google/unsubscribe", cookie, { id: "list", to })
      ).json(),
    ).toMatchObject({ state: "sent" });
  expect(mock).toHaveBeenCalledTimes(1);
});
it("queues a series once and skips paused dates on resume", async () => {
  const { env, member, cookie } = await connected();
  const key = crypto.randomUUID(),
    due = Date.now() + 600000;
  const queue = () =>
    call(env, "google/send", cookie, {
      to: "test@example.org",
      subject: "check",
      body: "Hello",
      key,
      due,
      repeat: { days: 7, count: 3 },
    });
  const act = (action: string) =>
    call(env, "google/series", cookie, { key, action });
  const pending = async () => await (await call(env, "outbox", cookie)).json();
  expect((await queue()).status).toBe(200);
  expect((await queue()).status).toBe(409);
  expect((await pending()).map((j: any) => j.due)).toEqual([
    due,
    due + 604800000,
    due + 1209600000,
  ]);
  await act("pause");
  expect((await pending()).every((j: any) => j.state === "held")).toBe(true);
  await member.DB.prepare("UPDATE engine_jobs SET due=1 WHERE due=?")
    .bind(due)
    .run();
  await act("resume");
  expect(await pending()).toHaveLength(2);
  await act("cancel");
  expect(await pending()).toHaveLength(0);
  expect(
    await member.DB.prepare(
      "SELECT count(*) AS n FROM records WHERE bucket='outbox'",
    ).first("n"),
  ).toBe(0);
});
it("ranks distinct opens only with permission and resets", async () => {
  const { env, member, cookie } = await connected();
  await put(member, "messages", "m", {
    from: "a@example.org",
    labels: ["INBOX"],
  });
  const act = (action: string) =>
    call(env, "priority", cookie, { action, id: "m" });
  const status = async () => await (await call(env, "priority", cookie)).json();
  await act("open");
  expect((await status()).enabled).toBe(false);
  await act("enable");
  await act("open");
  await act("open");
  expect((await status()).senders).toEqual([
    { sender: "a@example.org", count: 1 },
  ]);
  for (const preference of ["higher", "lower", "auto"]) {
    await call(env, "priority", cookie, {
      action: "correct",
      id: "m",
      preference,
    });
    await act("open");
    expect((await status()).senders[0].preference).toBe(
      preference === "auto" ? undefined : preference,
    );
  }
  await act("reset");
  expect((await status()).senders).toEqual([]);
  await act("disable");
  expect(await get(member, "google", "priority")).toBeNull();
});
it("creates only one scheduled briefing per local day", async () => {
  const { briefing } = await import("../apps/api/routine");
  const { env, member, cookie } = await connected();
  await call(env, "briefing", cookie, {
    schedule: { zone: "Asia/Kolkata", time: "09:00" },
  });
  const t = Date.parse("2026-02-01T03:30:00Z");
  await briefing(member, t - 1);
  expect(await get(member, "google", "digest")).toBeNull();
  await briefing(member, t);
  await briefing(member, t + 1);
  expect((await get(member, "google", "digest")).at).toBe(t);
  await briefing(member, t + 86400000);
  expect((await get(member, "google", "digest")).day).toBe("2026-02-02");
});
it("sends a single approved away reply and excludes automatic and bulk messages", async () => {
  const { directSender, away } = await import("../apps/api/away");
  const { env, member, cookie } = await connected();
  const from = "trusted@example.org",
    owner = member.OWNER_EMAIL;
  const headers = [
    { name: "From", value: from },
    { name: "To", value: owner },
    {
      name: "Authentication-Results",
      value: "mx.google.com; dmarc=pass header.from=example.org",
    },
  ];
  const part = { headers, mimeType: "text/plain" };
  expect(directSender(part, owner)).toBe(from);
  for (const name of ["List-Id", "Auto-Submitted", "Reply-To", "In-Reply-To"])
    expect(
      directSender(
        { ...part, headers: [...headers, { name, value: "x" }] },
        owner,
      ),
    ).toBeUndefined();
  const mock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ id: "sent", threadId: "123" }),
  );
  vi.stubGlobal("fetch", mock);
  const rule = { addresses: [from], text: "On leave", days: 1 };
  expect((await call(env, "away", cookie, { rule })).status).toBe(409);
  const preview = await (await call(env, "away/preview", cookie, rule)).json();
  expect(preview.rows[0].reason).toBe("Would queue");
  expect(preview.rows[1].reason).toMatch(/Stopped/);
  expect(
    (
      await call(env, "away", cookie, {
        rule: { ...rule, text: "Other" },
        token: preview.token,
      })
    ).status,
  ).toBe(409);
  expect(
    (await call(env, "away", cookie, { rule, token: preview.token })).status,
  ).toBe(200);
  const m = {
    id: "one",
    from,
    date: Date.now(),
    historical: false,
    direct: from,
    labels: ["UNREAD", "INBOX"],
    body: "Hello",
    subject: "Hi",
  };
  await away(member, [
    { ...m, historical: true },
    { ...m, direct: "other@example.org" },
  ]);
  expect(mock).not.toHaveBeenCalled();
  await away(member, [
    { ...m, body: "Password reset" },
    m,
    m,
    { ...m, id: "two" },
  ]);
  const { flushOutbox } = await import("../apps/api/engineSend");
  await flushOutbox(member);
  expect(mock).not.toHaveBeenCalled();
  const log = (await (await call(env, "away", cookie)).json()).log;
  expect(log.filter((l: any) => l.state === "queued")).toHaveLength(1);
  expect(log.some((l: any) => l.reason.includes("Cap hit"))).toBe(true);
  expect(log.some((l: any) => l.reason.includes("Stopped"))).toBe(true);
  await member.DB.prepare("UPDATE engine_jobs SET due=0").run();
  await flushOutbox(member);
  await flushOutbox(member);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(
    Buffer.from(
      JSON.parse(String(mock.mock.calls[0][1].body)).raw,
      "base64url",
    ).toString(),
  ).toContain("Auto-Submitted: auto-replied");
});
it("uses a local time zone for recurring events and patches only the chosen occurrence", async () => {
  const { env, member, cookie } = await connected();
  await put(member, "google", "grant", {
    ...(await get(member, "google", "grant")),
    scopes: ["gmail", "calendar"],
  });
  const mock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ id: "one" }),
  );
  vi.stubGlobal("fetch", mock);
  const event = {
    title: "Meeting",
    start: "2027-03-01T12:00:00Z",
    end: "2027-03-01T13:00:00Z",
  };
  expect(
    (
      await call(env, "google/calendar", cookie, {
        ...event,
        repeat: { frequency: "WEEKLY", count: 4, zone: "America/New_York" },
      })
    ).status,
  ).toBe(200);
  expect(JSON.parse(String(mock.mock.calls[0][1].body))).toMatchObject({
    recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"],
    start: { timeZone: "America/New_York" },
  });
  await call(env, "google/calendar", cookie, { ...event, id: "one_instance" });
  expect(mock.mock.calls[1][0]).toContain("/one_instance?");
  expect(mock.mock.calls[1][1].method).toBe("PATCH");
  expect(JSON.parse(String(mock.mock.calls[1][1].body))).not.toHaveProperty(
    "recurrence",
  );
});
it("shares only confirmed public search terms with Crossref", async () => {
  const { env, cookie } = await connected();
  const mock = vi.fn(async (_url: string) =>
    Response.json({
      message: { items: [{ title: ["Solar"], DOI: "10.1000/test" }] },
    }),
  );
  vi.stubGlobal("fetch", mock);
  expect((await call(env, "research", cookie, { query: "solar" })).status).toBe(
    400,
  );
  expect(mock).not.toHaveBeenCalled();
  const response = await call(env, "research", cookie, {
    query: "solar",
    approved: true,
    body: "private",
  });
  expect(await response.json()).toEqual([
    {
      title: "Solar",
      url: "https://doi.org/10.1000/test",
      publisher: "Unknown publisher",
    },
  ]);
  expect(mock.mock.calls[0][0]).not.toContain("private");
});
it("learns only when enabled, leaves saved style alone and clears suggestions", async () => {
  const { env, cookie, member } = await connected();
  const { learnStyle } = await import("../apps/api/ai");
  for (let i = 0; i < 4; i++)
    await put(member, "messages", String(i), {
      labels: ["SENT"],
      body: "Dear team,\nI wanted to say thank you for your helpful guidance.\nRegards,\nAlex",
      date: i,
    });
  await learnStyle(member);
  expect(await get(member, "google", "styleLearning")).toBeNull();
  await call(env, "style-learning", cookie, { enabled: true });
  await learnStyle(member);
  expect((await get(member, "google", "styleLearning")).suggestion.count).toBe(
    4,
  );
  expect(await get(member, "settings", "reply-style")).toBeNull();
  await call(env, "style-learning", cookie, { enabled: false });
  expect(await get(member, "google", "styleLearning")).toBeNull();
});
it("encrypts and separates contact notes, checks revisions, and removes saved records", async () => {
  const { env, member, cookie } = await connected();
  const other =
    "mailos=" + (await signIn(env, "another@example.org", "another"));
  const email = "case@example.org",
    profile = {
      name: "Case",
      organization: "Acme",
      notes: "Personal reminder",
    };
  const change = (action: string, version?: string) =>
    call(env, "relationships", cookie, { email, profile, action, version });
  const rows = async (token = cookie) =>
    await (await call(env, "relationships", token)).json();
  expect((await call(env, "relationships")).status).toBe(401);
  expect((await change("save")).status).toBe(200);
  const [row] = await rows();
  expect(row.profile).toEqual(profile);
  expect(await rows(other)).toEqual([]);
  const raw = await member.DB.prepare(
    "SELECT value FROM records WHERE bucket='relationships'",
  ).first<string>("value");
  expect(raw).not.toContain(profile.notes);
  expect((await change("dismiss", row.version)).status).toBe(200);
  expect((await change("remove", row.version)).status).toBe(409);
  const [hidden] = await rows();
  expect(hidden.dismissed).toBe(true);
  expect(hidden.profile).toEqual(profile);
  await change("restore", hidden.version);
  await change("remove", (await rows())[0].version);
  expect(await rows()).toEqual([]);
});
it("keeps file corrections in one mailbox and provider previews owner-only", async () => {
  const { env, cookie } = await connected();
  const other =
    "mailos=" + (await signIn(env, "another@example.org", "another"));
  const path = "file-category/" + "a".repeat(64),
    file = "b".repeat(64);
  expect((await call(env, path, cookie, { file, value: "Legal" })).status).toBe(
    200,
  );
  expect(await (await call(env, path, other)).json()).toEqual({});
  expect(await (await call(env, path, cookie)).json()).toEqual({
    [file]: "Legal",
  });
  expect(
    await (await call(env, path, cookie, { file, value: "" })).json(),
  ).toEqual({});
  env.MAILORA_READ_ONLY = JSON.stringify({ GitHub: { token: "synthetic" } });
  const admin = (
    await call(env, "login", "", { password: env.ADMIN_PASSWORD })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json([{ full_name: "demo" }]));
  vi.stubGlobal("fetch", mock);
  const action = (action: string, auth = admin) =>
    call(env, "connectors", auth, { name: "GitHub", action });
  expect((await action("connect", cookie)).status).toBe(403);
  expect((await action("read")).status).toBe(409);
  expect(await (await action("connect")).json()).toEqual({ rows: ["demo"] });
  expect((await action("disconnect")).status).toBe(200);
  expect((await action("read")).status).toBe(409);
  expect(mock).toHaveBeenCalledTimes(1);
});
it("checks Gmail changes only with consent, serializes tabs and stops on opt out", async () => {
  const { env, member, cookie } = await connected();
  const check = async () =>
    await (await call(env, "google/check-new", cookie, {})).json();
  expect((await check()).checked).toBe(false);
  expect(
    (await call(env, "google/fast", cookie, { enabled: true })).status,
  ).toBe(409);
  await put(
    member,
    "google",
    "push",
    "https://fcm.googleapis.com/fcm/send/sample",
  );
  await put(member, "google", "cursor", { history: "123" });
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ historyId: "124" }))
    .mockResolvedValueOnce(Response.json({ historyId: "124", history: [] }));
  vi.stubGlobal("fetch", request);
  expect(
    (await call(env, "google/fast", cookie, { enabled: true })).status,
  ).toBe(200);
  await put(member, "settings", "main", { paused: true });
  expect((await check()).checked).toBe(false);
  await put(member, "settings", "main", { paused: false });
  expect(await check()).toEqual({ checked: true, changed: true });
  expect((await check()).checked).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(await get(member, "google", "cursor")).toEqual({ history: "124" });
  await call(env, "push", cookie, { endpoint: null });
  expect(await get(member, "google", "fast")).toBeNull();
});
it("routes approved Gmail events only to the matching opted-in workspace and ignores old history", async () => {
  const { env, member, cookie } = await connected();
  const { deliver } = await import("../apps/api/watch");
  const topic = "projects/sample/topics/mail";
  const subscription = "projects/sample/subscriptions/alerts";
  Object.assign(env, {
    GMAIL_TOPIC: topic,
    GMAIL_SUBSCRIPTION: subscription,
    GMAIL_PUSH_IDENTITY: "demo@sample.iam.gserviceaccount.com",
  });
  await put(
    member,
    "google",
    "push",
    "https://fcm.googleapis.com/fcm/send/sample",
  );
  await put(member, "google", "cursor", { history: "123" });
  const expiration = Date.now() + 6 * 86400000;
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ historyId: "300", expiration: String(expiration) }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const run = vi.fn();
  const event = async (
    historyId: number,
    emailAddress = "sample@example.org",
    verified = true,
  ) =>
    await deliver(
      env,
      new Request(origin + "/api/internal/gmail", {
        method: "POST",
        headers: { Authorization: "Bearer fake" },
        body: JSON.stringify({
          subscription,
          message: { data: btoa(JSON.stringify({ historyId, emailAddress })) },
        }),
      }),
      run,
      async () => verified,
    );
  await event(124);
  expect(run).not.toHaveBeenCalled();
  expect(
    (await call(env, "google/fast", cookie, { enabled: true })).status,
  ).toBe(200);
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
    topicName: topic,
    labelIds: ["INBOX"],
  });
  expect((await get(member, "google", "cursor")).history).toBe("123");
  expect((await get(member, "google", "watch")).expiration).toBe(expiration);
  expect((await event(124, "sample@example.org", false)).status).toBe(403);
  await event(123);
  await event(124, "other@example.org");
  expect(run).not.toHaveBeenCalled();
  await event(124);
  expect(run.mock.calls[0][0].WORKSPACE).toBe(member.WORKSPACE);
  await call(env, "google/fast", cookie, { enabled: false });
  expect(request.mock.calls[1][0]).toMatch(/\/stop$/);
  await event(125);
  expect(run).toHaveBeenCalledTimes(1);
});
it("shows provider setup states only to the owner and never returns credentials", async () => {
  const { env, cookie } = await connected();
  env.MAILORA_READ_ONLY = JSON.stringify({
    WhatsApp: { token: "missingphone" },
    Slack: { token: "synthetic" },
  });
  const admin = (
    await call(env, "login", "", { password: env.ADMIN_PASSWORD })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
  expect((await call(env, "connectors", cookie)).status).toBe(403);
  const rows = await (await call(env, "connectors", admin)).json();
  expect(rows).toHaveLength(7);
  expect(rows.filter((r: { ready: boolean }) => r.ready)).toEqual([
    { name: "Slack", ready: true, connected: false },
  ]);
  expect(JSON.stringify(rows)).not.toContain("synthetic");
});
for (const name of ["GitHub", "Outlook", "Zoom", "Slack", "Notion"])
  it(
    "isolates the " + name + " authorization and disconnects locally",
    async () => {
      const { env, cookie, member } = await connected();
      const other =
        "mailos=" + (await signIn(env, "another@example.org", "another"));
      const action = (action: string, token = cookie) =>
        call(env, "services", token, { name, action });
      expect((await action("connect")).status).toBe(409);
      env.MAILORA_OAUTH_CLIENTS = JSON.stringify({
        [name]: {
          clientId: "example",
          clientSecret: "fixture-secret",
          enabled: true,
        },
      });
      const start = await (await action("connect")).json();
      const params = new URL(start.url).searchParams;
      expect(start.url).not.toContain("fixture-secret");
      expect(params.get("redirect_uri")).toBe(
        origin + "/api/services/callback/" + name,
      );
      const callback =
        "services/callback/" +
        name +
        "?state=" +
        params.get("state") +
        "&code=fixture";
      const grant = { access_token: "provider-test-only", expires_in: 3600 };
      const mock = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json(name === "Slack" ? { authed_user: grant } : grant),
        )
        .mockResolvedValueOnce(
          Response.json(
            name === "GitHub"
              ? [{ full_name: "repo" }]
              : {
                  channels: [{ name: "Demo" }],
                  value: [{ subject: "Demo" }],
                  results: [],
                  meetings: [{ topic: "Demo" }],
                },
          ),
        );
      vi.stubGlobal("fetch", mock);
      expect(
        (await call(env, callback, other)).headers.get("location"),
      ).toContain("expired");
      expect(mock).not.toHaveBeenCalled();
      expect(
        (await call(env, callback, cookie)).headers.get("location"),
      ).toContain("connected");
      expect(
        (await call(env, callback, cookie)).headers.get("location"),
      ).toContain("expired");
      expect((await action("read", other)).status).toBe(409);
      expect((await action("read")).status).toBe(200);
      expect(mock.mock.calls[1][1].headers.Authorization).toBe(
        "Bearer provider-test-only",
      );
      expect(
        await member.DB.prepare(
          "SELECT value FROM records WHERE bucket='providerGrants'",
        ).first("value"),
      ).not.toContain("provider-test-only");
      expect((await call(env, "services", cookie)).status).toBe(200);
      expect((await action("disconnect")).status).toBe(200);
      expect((await action("read")).status).toBe(409);
    },
  );

it("checks an unchanged mailbox without creating a Gmail write lease", async () => {
  const { env, member, cookie } = await connected();
  await put(member, "google", "push", "https://invalid.example");
  await put(member, "google", "fast", true);
  await put(member, "google", "cursor", { history: "123" });
  const request = vi.fn(async () => Response.json({ historyId: "123" }));
  vi.stubGlobal("fetch", request);
  const check = async () =>
    (await call(env, "google/check-new", cookie, {})).json();
  const checks = await Promise.all([check(), check()]);
  expect(checks).toContainEqual({ checked: true, changed: false });
  expect(checks).toContainEqual({ checked: false });
  expect(request).toHaveBeenCalledTimes(1);
  expect(
    await member.DB.prepare(
      "SELECT id FROM records WHERE bucket='syncLock' AND id='gmail'",
    ).first(),
  ).toBeFalsy();
});

it("keeps an active sync lease and reclaims an expired lease", async () => {
  const { member } = await connected();
  const { sync } = await import("../apps/api/google");
  await put(member, "google", "cursor", { history: "123" });
  const request = vi.fn(async () =>
    Response.json({ historyId: "123", history: [] }),
  );
  vi.stubGlobal("fetch", request);
  await member.DB.prepare("INSERT INTO records VALUES('syncLock','gmail',?,0)")
    .bind(String(Date.now() + 90000) + ":other")
    .run();
  await expect(sync(member, true)).rejects.toThrow("Sync already in progress");
  expect(request).not.toHaveBeenCalled();
  await member.DB.prepare(
    "UPDATE records SET value='1:other' WHERE bucket='syncLock' AND id='gmail'",
  ).run();
  await sync(member, true);
  expect(request).toHaveBeenCalledTimes(1);
  expect(
    await member.DB.prepare(
      "SELECT value FROM records WHERE bucket='syncLock' AND id='gmail'",
    ).first("value"),
  ).toBe("0");
});

it("skips idle scheduled lease writes and rechecks a cursor changed during the read", async () => {
  const { member } = await connected();
  const { sync } = await import("../apps/api/google");
  await put(member, "google", "cursor", { history: "1" });
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ historyId: "1", history: [] }))
    .mockImplementationOnce(async () => {
      await put(member, "google", "cursor", { history: "3" });
      return Response.json({ historyId: "2", history: [] });
    })
    .mockResolvedValueOnce(Response.json({ historyId: "3", history: [] }));
  vi.stubGlobal("fetch", request);
  await sync(member);
  expect(
    await member.DB.prepare(
      "SELECT id FROM records WHERE bucket='syncLock' AND id='gmail'",
    ).first(),
  ).toBeFalsy();
  expect(await get(member, "google", "lastSync")).toBeTruthy();
  await sync(member);
  expect(request.mock.calls[2][0]).toContain("startHistoryId=3");
  expect(await get(member, "google", "cursor")).toEqual({ history: "3" });
});

it("enforces automatic reply caps, undo, pause, rule stop and quiet hours", async () => {
  const { env, cookie, member } = await connected();
  const { away } = await import("../apps/api/away");
  const { flushOutbox } = await import("../apps/api/engineSend");
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  const rule = {
    addresses: ["a", "b", "c", "d", "e"].map((k) => k + "@example.org"),
    text: "Out today",
    days: 1,
  };
  const preview = await (await call(env, "away/preview", cookie, rule)).json();
  await call(env, "away", cookie, { rule, token: preview.token });
  const mail = (i: number) => ({
    id: "msg" + i,
    from: rule.addresses[i],
    direct: rule.addresses[i],
    date: Date.now(),
    labels: ["UNREAD", "INBOX"],
    body: "Hello",
    subject: "Test",
    historical: false,
  });
  const log = async () =>
    (await (await call(env, "away", cookie)).json()).log as any[];
  await put(member, "modes", "active", "Do Not Disturb");
  await away(member, [mail(4)]);
  expect((await log())[0].reason).toContain("quiet");
  await put(member, "modes", "active", "Personal");
  await away(member, [0, 1, 2, 3].map(mail));
  const queued = (await log()).filter((x) => x.state === "queued");
  expect(queued.length).toBe(3);
  expect(queued[0].due - queued[0].at).toBe(120000);
  expect((await call(env, "outbox", cookie, { id: queued[0].id })).ok).toBe(
    true,
  );
  expect((await log()).filter((x) => x.state === "cancelled")).toHaveLength(1);
  await call(env, "settings", cookie, { paused: true });
  await away(member, [mail(4)]);
  expect((await log()).filter((x) => x.state === "cancelled")).toHaveLength(3);
  await call(env, "settings", cookie, { paused: false });
  await call(env, "away", cookie, { rule: null });
  await away(member, [mail(4)]);
  await member.DB.prepare("UPDATE engine_jobs SET due=0").run();
  await flushOutbox(member);
  expect(mock).not.toHaveBeenCalled();
});

it("keeps source-linked notes editable, isolated and deletable", async () => {
  const { env, cookie } = await connected();
  const profile = {
    name: "Sample",
    notes: "Requested a quote",
    organization: "Demo",
    source: "m1",
  };
  const email = "contact@example.org";
  const read = async () =>
    await (await call(env, "relationships", cookie)).json();
  expect(
    (
      await call(env, "relationships", cookie, {
        action: "save",
        email,
        profile,
      })
    ).ok,
  ).toBe(true);
  const [first] = await read();
  expect(first.profile.source).toBe("m1");
  await call(env, "relationships", cookie, {
    action: "save",
    email,
    version: first.version,
    profile: { ...profile, notes: "Edited" },
  });
  const [next] = await read();
  expect(next.profile.notes).toBe("Edited");
  await call(env, "relationships", cookie, {
    action: "remove",
    email,
    version: next.version,
  });
  expect(await read()).toEqual([]);
});

it("requires explicit placeholder approval for immediate and scheduled replies including HTML", async () => {
  const { env, cookie } = await connected();
  const mock = vi.fn(async () => Response.json({ id: "sent", threadId: "t" }));
  vi.stubGlobal("fetch", mock);
  const send = (fields: object) =>
    call(env, "google/send", cookie, {
      to: "demo@example.invalid",
      key: crypto.randomUUID(),
      subject: "Demo",
      body: "[confirm date]",
      ...fields,
    });
  expect((await send({})).status).toBe(409);
  expect((await send({ due: Date.now() + 360000 })).status).toBe(409);
  expect(
    (await send({ body: "Hi", html: "<strong>[answer]</strong>" })).status,
  ).toBe(409);
  expect(mock).not.toHaveBeenCalled();
  expect((await send({ confirmPlaceholder: true })).ok).toBe(true);
  expect(mock).toHaveBeenCalledTimes(1);
});
it("learns only on request and clears styles on disconnect while erase removes the decision log", async () => {
  const { env, cookie, member } = await connected();
  const email = "sample@example.invalid";
  for (let i = 0; i < 3; i++)
    await put(member, "messages", "style" + i, {
      to: email,
      labels: ["SENT"],
      body: "Dear colleague,\n\nThank you.\nRegards,",
    });
  const suggestion = await (
    await call(env, "contact-tones/suggest", cookie, { email })
  ).json();
  expect(suggestion.count).toBe(3);
  const read = async () =>
    await (await call(env, "contact-tones", cookie)).json();
  expect(await read()).toEqual([]);
  const save = async (greeting: string) =>
    call(env, "contact-tones", cookie, { ...suggestion, email, greeting });
  await save("Dear");
  expect((await read())[0].tone).toBe("Formal");
  await save("Hi");
  expect((await read())[0].greeting).toBe("Hi");
  await call(env, "contact-tones", cookie, { email, remove: true });
  expect(await read()).toEqual([]);
  await save("Hello");
  await put(member, "awayLog", "test", { reason: "test" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({})),
  );
  await call(env, "settings", cookie, { paused: true });
  expect((await call(env, "google/disconnect", cookie, {})).ok).toBe(true);
  expect(await read()).toEqual([]);
  expect(await get(member, "awayLog", "test")).toBeTruthy();
  expect((await call(env, "erase", cookie, { confirm: "ERASE" })).ok).toBe(
    true,
  );
  expect(await resolveMember(env, cookie.slice(7))).toBeFalsy();
});

it("counts a quiet check once and bills rejected duplicates normally", async () => {
  const env = database();
  const now = Date.now();
  const first = meter(env);
  expect(await first.env.claimCheck(first.env, now)).toBe(true);
  await first.record(false);
  expect(await env.DB.prepare("SELECT * FROM usage_daily").first()).toBeFalsy();
  const second = meter(env);
  expect(await second.env.claimCheck(second.env, now + 29000)).toBe(false);
  await second.record(false);
  const { counters } = await usage(env);
  expect(counters).toEqual({
    requests: 2,
    runs: 0,
    writes: 0,
    reads: 16,
    bytes: 0,
  });
});

it("keeps the check lock across midnight and separates workspaces and days", async () => {
  const env = database();
  const at = Date.UTC(2026, 1, 2, 0, 0, 0);
  const attempt = async (time: number, id: string) => {
    const m = meter(env);
    const ok = await m.env.claimCheck({ ...m.env, WORKSPACE: id }, time);
    if (ok) await m.record(false);
    return ok;
  };
  const a = "a".repeat(32),
    b = "b".repeat(32);
  expect(await attempt(at - 1000, a)).toBe(true);
  expect(await attempt(at, b)).toBe(true);
  expect(await attempt(at, a)).toBe(false);
  expect(await attempt(at + 29000, a)).toBe(true);
  expect(await attempt(at + 60000, b)).toBe(true);
  const current = await env.DB.prepare(
    "SELECT checks,requests FROM check_usage WHERE day='2026-02-02'",
  ).first<{ checks: string; requests: number }>();
  expect(current?.requests).toBe(3);
  expect(JSON.parse(current!.checks)).toEqual({ [b]: at + 60000 });
  expect(await attempt(at + 86400000, b)).toBe(true);
  expect(
    await env.DB.prepare(
      "SELECT day FROM check_usage WHERE day='2026-02-01'",
    ).first(),
  ).toBeFalsy();
});

it("charges overflow and keeps the write safeguard on combined usage", async () => {
  const env = database();
  const m = meter(env);
  expect(await m.env.claimCheck(m.env, Date.now())).toBe(true);
  await m.env.DB.prepare(
    "INSERT INTO records VALUES('test','id','value',0)",
  ).run();
  await m.env.DB.prepare("SELECT 1 FROM records LIMIT 1").all();
  for (let i = 0; i < 16; i++) await m.env.DB.prepare("SELECT 1").first();
  await m.record(false);
  const { counters } = await usage(env);
  expect(counters).toEqual({
    requests: 1,
    runs: 0,
    writes: 2,
    reads: 17,
    bytes: 0,
  });
  await env.DB.prepare("UPDATE usage_daily SET writes=?")
    .bind(limits.writes - 1)
    .run();
  expect((await usage(env)).defer).toBe(true);
});

it("honors an existing fast check during rollout", async () => {
  const env = database();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO records VALUES('syncLock','fastCheck',?,0)")
    .bind(String(now))
    .run();
  const m = meter(env);
  expect(await m.env.claimCheck(m.env, now + 1000)).toBe(false);
  expect(await m.env.claimCheck(m.env, now + 30000)).toBe(true);
});

it("connects two member inboxes independently and persists only their own messages", async () => {
  const env = database();
  const users = ["first", "second"];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const subject = url.endsWith("/token")
      ? new URLSearchParams(String(init.body)).get("code")
      : new Headers(init.headers).get("Authorization")?.split(" ")[1];
    if (!subject || !users.includes(subject))
      throw Error("Unexpected test identity");
    const email = subject + "@example.org";
    if (url.endsWith("/token"))
      return Response.json({
        access_token: subject,
        refresh_token: "test-" + subject,
        expires_in: 3600,
        scope: "https://www.googleapis.com/auth/gmail.modify",
      });
    if (url.endsWith("userinfo"))
      return Response.json({ email, email_verified: true, sub: subject });
    if (url.endsWith("profile")) return Response.json({ emailAddress: email });
    if (url.includes("messages?labelIds=INBOX"))
      return Response.json({ messages: [{ id: subject }] });
    if (url.includes("/messages/" + subject + "?"))
      return Response.json({
        internalDate: "1",
        labelIds: ["INBOX"],
        payload: { mimeType: "text/plain", body: { data: "SGk" } },
      });
    throw Error("Unexpected request");
  });
  const sessions = await Promise.all(
    users.map(async (user) => {
      const email = user + "@example.org";
      await invite(env, email);
      const session = "mailos=" + (await signIn(env, email, user));
      const start = await call(env, "google/connect", session, { scopes: [] });
      const state = new URL((await start.json()).url).searchParams.get("state");
      const cookie = start.headers.get("set-cookie")!.split(";")[0];
      const done = await call(
        env,
        "google/callback?state=" + state + "&code=" + user,
        session + "; " + cookie,
      );
      expect(done.headers.get("location")).toBe(
        "/?gmail=connected#Smart%20Inbox",
      );
      return session;
    }),
  );
  for (const [index, session] of sessions.entries()) {
    const messages = await (await call(env, "google/messages", session)).json();
    expect(messages.map((m: { id: string }) => m.id)).toEqual([users[index]]);
    const status = await (await call(env, "google/status", session)).json();
    expect(status.scopes).toEqual(["gmail"]);
    expect(status.email).toBe(users[index] + "@example.org");
    expect(status.lastSync).toBeGreaterThan(0);
    expect(status).not.toHaveProperty("refresh");
  }
});

it("consumes a Gmail callback once even with racing returns and a newer pending tab", async () => {
  const env = database();
  const address = "callback@example.org";
  await invite(env, address);
  const session = "mailos=" + (await signIn(env, address, "callback"));
  const first = await call(env, "google/connect", session, {});
  const second = await call(env, "google/connect", session, {});
  const state = new URL((await first.json()).url).searchParams.get("state");
  const cookies = [
    session,
    first.headers.get("set-cookie")!.split(";")[0],
    second.headers.get("set-cookie")!.split(";")[0],
  ].join("; ");
  const exchange = vi.fn(async () =>
    Response.json({
      access_token: "fixture",
      expires_in: 3600,
      scope: "openid email",
    }),
  );
  vi.stubGlobal("fetch", exchange);
  const finish = () =>
    call(env, "google/callback?state=" + state + "&code=fixture", cookies);
  const responses = await Promise.all([finish(), finish()]);
  expect(responses.map((r) => r.status).sort()).toEqual([302, 403]);
  expect(exchange).toHaveBeenCalledTimes(1);
  expect(responses.find((r) => r.status === 302)?.headers.get("location")).toBe(
    "/?gmail=permissions#Smart%20Inbox",
  );
  const status = await (await call(env, "google/status", session)).json();
  expect(status.pending).toBe(true);
  expect(status.scopes).toEqual([]);
});
