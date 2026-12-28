import { afterEach, beforeEach, expect, it, vi } from "vitest";
import google, { sync } from "../apps/api/google";
import { mime, readBody, decode64, encode } from "../apps/api/googleMime";
import type { Env } from "../apps/api/shared";

const records = new Map<string, any>();
vi.mock("../apps/api/shared", () => ({
  get: async (_: unknown, b: string, k: string) => records.get(b + "/" + k),
  put: async (_: unknown, b: string, k: string, v: unknown) =>
    records.set(b + "/" + k, v),
  del: async (_: unknown, b: string, k: string) => records.delete(b + "/" + k),
  audit: vi.fn(),
}));
const env = {
  DB: {
    prepare: () => ({
      bind: () => ({
        all: async () => ({ results: [] }),
        first: async () => null,
        run: async () => ({ meta: { changes: 1 } }),
      }),
    }),
  } as unknown as D1Database,
  ORIGIN: "https://mail.example",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_POLICY_REVIEWED: "true",
  GOOGLE_CLIENT_SECRET: "test",
  OWNER_EMAIL: "me@example.org",
} as Env;
const post = (path: string, body: unknown) =>
  google.request(
    "/google/" + path,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    },
    env,
  );
const fetcher = vi.fn();
beforeEach(() => {
  records.clear();
  fetcher.mockReset();
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
const grant = () =>
  records.set("google/grant", {
    email: env.OWNER_EMAIL,
    scopes: ["gmail"],
    token: "token",
    expires: Date.now() + 600000,
  });
it("binds authorization to a one-use, browser-specific PKCE challenge", async () => {
  const response = await post("connect", {});
  expect(response.status).toEqual(200);
  const url = new URL(((await response.json()) as any).url);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const path =
    "/google/callback?code=example&state=" + url.searchParams.get("state");
  expect((await google.request(path, {}, env)).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  const headers = { cookie: response.headers.get("set-cookie")!.split(";")[0] };
  fetcher
    .mockResolvedValueOnce(
      Response.json({
        access_token: "test",
        refresh_token: "test",
        expires_in: 3600,
        scope: url.searchParams.get("scope"),
      }),
    )
    .mockResolvedValueOnce(Response.json({ emailAddress: env.OWNER_EMAIL }))
    .mockResolvedValueOnce(Response.json({ messages: [] }));
  const result = await google.request(path, { headers }, env);
  expect(result.status).toBe(302);
  expect(result.headers.get("location")).toBe(
    "/?gmail=connected#Smart%20Inbox",
  );
  expect((await google.request(path, { headers }, env)).status).toBe(403);
  expect(records.get("google/grant").email).toBe(env.OWNER_EMAIL);
});
it("requires explicit scope for calendar and does not use Gmail privileges", async () => {
  grant();
  const r = await google.request(
    "/google/calendar?start=2026-01-01T00:00:00Z&end=2026-01-02T00:00:00Z",
    {},
    env,
  );
  expect(r.status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});
it("renews access on expiry and resumes Gmail history without treating old mail as new", async () => {
  grant();
  records.get("google/grant").expires = 0;
  const data = {
    id: "abc",
    threadId: "a",
    internalDate: "1",
    payload: { mimeType: "text/plain", body: { data: encode("hello") } },
  };
  for (const value of [
    { access_token: "updated", expires_in: 3600 },
    { historyId: "7" },
    { messages: [{ id: "abc" }] },
    data,
  ])
    fetcher.mockResolvedValueOnce(Response.json(value));
  await sync(env);
  expect(fetcher.mock.calls[1][1].headers.Authorization).toBe("Bearer updated");
  expect(records.get("messages/abc")).toMatchObject({
    historical: true,
    body: "hello",
  });
  grant();
  fetcher
    .mockResolvedValueOnce(
      Response.json({
        historyId: "10",
        history: [
          {
            messages: [{ id: "def" }],
            messagesAdded: [{ message: { id: "def" } }],
          },
        ],
      }),
    )
    .mockResolvedValueOnce(Response.json({ ...data, id: "def" }));
  await sync(env);
  expect(records.get("messages/def").historical).toBe(false);
  expect(records.get("google/cursor")).toEqual({ history: "10" });
});
it("handles expired Gmail history and rate-limited retries", async () => {
  grant();
  records.set("google/cursor", { history: "3" });
  fetcher
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ historyId: "4" }))
    .mockResolvedValueOnce(Response.json({}));
  await sync(env);
  expect(records.get("google/cursor")).toEqual({ history: "4" });
  fetcher.mockResolvedValueOnce(new Response(null, { status: 429 }));
  await expect(sync(env)).rejects.toThrow("rate limit");
  await sync(env);
  expect(fetcher).toHaveBeenCalledTimes(4);
});
it("rejects header injection and never loads external content", () => {
  const mail = { to: "me@example.org", subject: "Hey", body: "Hello" };
  expect(() =>
    mime({ ...mail, subject: "ok\r\nBcc: bad@example.org" }, mail.to),
  ).toThrow();
  expect(() =>
    mime({ ...mail, to: "a@example.org\nBcc: bad@example.org" }, mail.to),
  ).toThrow();
  expect(new TextDecoder().decode(decode64(mime(mail, mail.to).raw))).toContain(
    encode(mail.body),
  );
  expect(
    readBody({
      mimeType: "text/html",
      body: { data: encode('<img src="https://example.org">Hello') },
    }).body,
  ).toBe("Hello");
  expect(fetcher).not.toHaveBeenCalled();
});
it("refuses authorization before owner review", async () => {
  const response = await google.request(
    "/google/connect",
    { method: "POST", body: "{}" },
    { ...env, GOOGLE_POLICY_REVIEWED: undefined },
  );
  expect(response.status).toBe(403);
  expect(records.has("google/state")).toBe(false);
});
it.each([200, 503])(
  "removes local credentials and reports revocation status %i",
  async (status) => {
    grant();
    records.get("google/grant").refresh = "example";
    const db = { prepare: vi.fn(), batch: vi.fn() };
    fetcher.mockResolvedValueOnce(new Response(null, { status }));
    const response = await google.request(
      "/google/disconnect",
      { method: "POST", body: "{}" },
      { ...env, DB: db },
    );
    expect(response.status).toBe(status === 200 ? 200 : 502);
    expect(records.has("google/grant")).toBe(false);
    expect(fetcher.mock.calls[0][0]).toBe(
      "https://oauth2.googleapis.com/revoke",
    );
    expect(fetcher.mock.calls[0][1].body.get("token")).toBe("example");
    expect(db.batch).toHaveBeenCalledOnce();
  },
);
it("limits Drive searches to app-shared files and quotes names", async () => {
  grant();
  records.get("google/grant").scopes.push("drive");
  fetcher.mockResolvedValueOnce(Response.json({ files: [] }));
  const response = await google.request("/google/drive?q=O%27Brien", {}, env);
  expect(response.status).toBe(200);
  expect(new URL(fetcher.mock.calls[0][0]).searchParams.get("q")).toBe(
    "trashed = false and name contains 'O\\'Brien'",
  );
});
it("downloads at most three messages at once and keeps the cursor on failure", async () => {
  grant();
  records.set("google/cursor", { history: "7" });
  let active = 0,
    peak = 0;
  fetcher.mockImplementation(async (url: string) => {
    if (url.includes("history?"))
      return Response.json({
        historyId: "8",
        history: [{ messages: ["a", "b", "c", "d"].map((id) => ({ id })) }],
      });
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 10));
    active--;
    if (url.includes("/b?")) return new Response(null, { status: 429 });
    return Response.json({
      internalDate: "1",
      payload: { mimeType: "text/plain", body: { data: encode("hello") } },
    });
  });
  await expect(sync(env)).rejects.toThrow();
  expect(peak).toBe(3);
  expect(active).toBe(0);
  expect(records.get("google/cursor")).toEqual({ history: "7" });
});

it("checks only messages after the original sent message for a reply", async () => {
  const { checkReply } = await import("../apps/api/google");
  grant();
  const reply = { id: "reply", labelIds: ["INBOX"] },
    sent = { id: "sent", labelIds: ["SENT"] },
    autoReply = {
      ...reply,
      payload: { headers: [{ name: "auto-submitted", value: "auto-replied" }] },
    },
    manualReply = {
      ...reply,
      payload: { headers: [{ name: "Auto-Submitted", value: "no" }] },
    };
  for (const [messages, expected] of [
    [[reply, sent, { id: "d", labelIds: ["DRAFT"] }], "waiting"],
    [[sent, autoReply], "waiting"],
    [[sent, autoReply, manualReply], "answered"],
    [[sent, reply], "answered"],
    [[reply], "unknown"],
  ] as const) {
    fetcher.mockResolvedValueOnce(Response.json({ messages }));
    expect(await checkReply(env, "t", "sent")).toBe(expected);
  }
  const lookup = new URL(fetcher.mock.calls[0][0]);
  expect(lookup.searchParams.get("format")).toBe("metadata");
  expect(lookup.searchParams.getAll("metadataHeaders")).toEqual([
    "Auto-Submitted",
  ]);
  expect(lookup.searchParams.get("fields")).toBe(
    "messages(id,labelIds,internalDate,payload(headers))",
  );
});

it("syncs typed Gmail changes once and skips downloads for permanent deletions", async () => {
  grant();
  records.set("google/cursor", { history: "5" });
  records.set("messages/old", { id: "old" });
  fetcher.mockImplementation(async (url: string) => {
    if (url.includes("history?"))
      return Response.json({
        historyId: "6",
        history: [
          {
            messages: [{ id: "old" }, { id: "a" }],
            messagesDeleted: [{ message: { id: "old" } }],
            labelsRemoved: [{ message: { id: "a" } }],
          },
          { labelsAdded: [{ message: { id: "a" } }, { message: { id: "b" } }] },
        ],
      });
    return Response.json({
      internalDate: "1",
      labelIds: ["TRASH"],
      payload: { mimeType: "text/plain", body: { data: encode("hello") } },
    });
  });
  await sync(env);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(records.has("messages/old")).toBe(false);
  for (const key of ["a", "b"])
    expect(records.get("messages/" + key).labels).toEqual(["TRASH"]);
  expect(records.get("google/cursor")).toEqual({ history: "6" });
});

async function authorize(scopes: string[] = [], reconnect = false) {
  const start = await post("connect", { scopes, reconnect });
  const url = new URL((await start.json()).url);
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  const path = "/google/callback?state=" + url.searchParams.get("state");
  return {
    url,
    finish: (suffix = "&code=synthetic") =>
      google.request(path + suffix, { headers: { cookie } }, env),
  };
}
const approved = {
  access_token: "fixture",
  refresh_token: "fixture-refresh",
  expires_in: 3600,
  scope: "https://www.googleapis.com/auth/gmail.modify",
};
it("discards a cancelled callback and keeps the previous mailbox intact", async () => {
  grant();
  const previous = records.get("google/grant");
  const flow = await authorize([], true);
  expect(
    (await flow.finish("&error=access_denied")).headers.get("location"),
  ).toContain("gmail=denied");
  expect(records.has("google/state")).toBe(false);
  expect(records.get("google/grant")).toBe(previous);
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([
  [{ ...approved, scope: "openid email" }, "permissions"],
  [{ ...approved, refresh_token: undefined }, "offline"],
] as const)(
  "requires Gmail permission and offline access before saving a new account",
  async (token, reason) => {
    const flow = await authorize();
    fetcher.mockResolvedValueOnce(Response.json(token));
    expect((await flow.finish()).headers.get("location")).toContain(
      "gmail=" + reason,
    );
    expect(records.has("google/grant")).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("repairs a missing refresh credential and seeds inbox despite denied Calendar access", async () => {
  grant();
  records.set("google/cursor", { history: "prior" });
  expect(
    (await (await google.request("/google/status", {}, env)).json()).scopes,
  ).toEqual([]);
  const flow = await authorize(["calendar"]);
  expect(flow.url.searchParams.get("prompt")).toBe("consent");
  for (const data of [
    approved,
    { emailAddress: env.OWNER_EMAIL },
    { messages: [{ id: "older" }] },
    {
      internalDate: "2",
      labelIds: ["INBOX"],
      payload: { mimeType: "text/plain", body: { data: encode("Sample") } },
    },
  ])
    fetcher.mockResolvedValueOnce(Response.json(data));
  expect((await flow.finish()).headers.get("location")).toContain(
    "gmail=partial",
  );
  expect(records.get("google/grant").scopes).toEqual(["gmail"]);
  expect(records.get("google/grant").refresh).toBe(approved.refresh_token);
  expect(records.get("messages/older").historical).toBe(true);
  expect(records.get("google/cursor")).toEqual({ history: "prior" });
  expect(fetcher.mock.calls[2][0]).toContain("labelIds=INBOX&maxResults=5");
});
it("keeps a valid grant if the first sync is rate-limited", async () => {
  const flow = await authorize();
  fetcher
    .mockResolvedValueOnce(Response.json(approved))
    .mockResolvedValueOnce(Response.json({ emailAddress: env.OWNER_EMAIL }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  expect((await flow.finish()).headers.get("location")).toContain("gmail=sync");
  expect(records.get("google/grant").scopes).toEqual(["gmail"]);
  expect(records.get("google/error")).toContain("rate limit");
  expect(records.has("google/retry")).toBe(true);
});

it("recovers from a rejected refresh without losing cached mail or reconnecting healthy grants", async () => {
  grant();
  Object.assign(records.get("google/grant"), {
    expires: 0,
    refresh: "old-refresh",
  });
  records.set("messages/prior", { id: "prior" });
  fetcher.mockResolvedValueOnce(
    Response.json({ error: "invalid_grant" }, { status: 400 }),
  );
  await expect(sync(env, true)).rejects.toThrow("authorization failed");
  expect(records.get("google/error")).toMatch(/authorization/i);
  const flow = await authorize();
  expect(flow.url.searchParams.get("prompt")).toBe("consent");
  fetcher
    .mockResolvedValueOnce(Response.json(approved))
    .mockResolvedValueOnce(Response.json({ emailAddress: env.OWNER_EMAIL }))
    .mockResolvedValueOnce(Response.json({ messages: [] }));
  expect((await flow.finish()).headers.get("location")).toContain(
    "gmail=connected",
  );
  expect(records.get("messages/prior")).toEqual({ id: "prior" });
  expect(records.has("google/error")).toBe(false);
  expect(records.has("google/retry")).toBe(false);
  expect(await (await post("connect", {})).json()).toEqual({ connected: true });
});

it("keeps two Gmail connection tabs independent, including when both cookies are sent", async () => {
  const first = await post("connect", {}),
    second = await post("connect", {});
  const cookie = [first, second]
    .map((r) => r.headers.get("set-cookie")!.split(";")[0])
    .join("; ");
  const state = new URL((await first.json()).url).searchParams.get("state");
  const path = "/google/callback?state=" + state + "&code=synthetic";
  const missing = await google.request(
    path,
    { headers: { accept: "text/html" } },
    env,
  );
  expect(missing.headers.get("location")).toBe("/?gmail=browser#Smart%20Inbox");
  expect(fetcher).not.toHaveBeenCalled();
  fetcher
    .mockResolvedValueOnce(Response.json(approved))
    .mockResolvedValueOnce(Response.json({ emailAddress: env.OWNER_EMAIL }))
    .mockResolvedValueOnce(Response.json({ messages: [] }));
  const done = await google.request(
    path,
    { headers: { cookie, accept: "text/html" } },
    env,
  );
  expect(done.headers.get("location")).toBe("/?gmail=connected#Smart%20Inbox");
  expect(
    (await google.request(path, { headers: { cookie } }, env)).status,
  ).toBe(403);
  expect(records.get("google/grant").refresh).toBe(approved.refresh_token);
});
it("redirects a browser out of a failed exchange without leaking callback data", async () => {
  const start = await post("connect", {});
  const state = new URL((await start.json()).url).searchParams.get("state");
  fetcher.mockResolvedValueOnce(new Response(null, { status: 502 }));
  const result = await google.request(
    "/google/callback?state=" + state + "&code=synthetic",
    {
      headers: {
        cookie: start.headers.get("set-cookie")!.split(";")[0],
        accept: "text/html",
      },
    },
    env,
  );
  expect(result.headers.get("location")).toBe("/?gmail=exchange#Smart%20Inbox");
  expect(records.has("google/grant")).toBe(false);
});

it.each([
  ["admin_policy_enforced", "admin"],
  ["org_internal", "organization"],
  ["access_denied", "denied"],
  ["invalid_client", "provider"],
  ["server_error", "unavailable"],
])("keeps %s separate from missing Gmail scope", async (error, reason) => {
  grant();
  const saved = records.get("google/grant");
  const flow = await authorize([], true);
  const callback = await flow.finish(
    "&error=" + error + "&error_description=private&code=ignore",
  );
  expect(callback.headers.get("location")).toBe(
    "/?gmail=" + reason + "#Smart%20Inbox",
  );
  expect(records.get("google/grant")).toBe(saved);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await flow.finish()).status).toBe(403);
});

it("requires Gmail access and returns only the requested message's display alternative", async () => {
  const read = () => google.request("/google/layout/m1", {}, env);
  expect((await read()).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  grant();
  const html = "<p><strong>Review</strong><br>today</p>";
  fetcher.mockResolvedValueOnce(
    Response.json({
      id: "m1",
      payload: {
        mimeType: "multipart/alternative",
        parts: [
          { mimeType: "text/plain", body: { data: encode("Review today") } },
          {
            mimeType: "text/html",
            filename: "file.html",
            body: { data: encode("attachment") },
          },
          { mimeType: "text/html", body: { data: encode(html) } },
        ],
      },
    }),
  );
  const response = await read();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ html });
});
