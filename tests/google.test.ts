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
  seal: async (_: unknown, _b: string, _k: string, value: unknown) =>
    JSON.stringify(value),
}));
const env = {
  DB: {
    batch: ([insert]: any[]) =>
      records.set("messages/" + insert.args[0], JSON.parse(insert.args[1])),
    prepare: () => ({
      args: [] as unknown[],
      bind(...args: unknown[]) {
        this.args = args;
        return this;
      },
      run: () => ({ meta: { changes: 1 } }),
    }),
  },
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
    .mockResolvedValueOnce(Response.json({ emailAddress: env.OWNER_EMAIL }));
  expect((await google.request(path, { headers }, env)).status).toBe(302);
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
it("retrieves the complete thread in chronological order without scheduling old mail", async () => {
  grant();
  const row = {
    id: "one",
    threadId: "abc",
    internalDate: "1",
    payload: { mimeType: "text/plain", body: { data: encode("old") } },
  };
  fetcher.mockResolvedValueOnce(
    Response.json({
      messages: [{ ...row, id: "two", internalDate: "2" }, row],
    }),
  );
  const r = await google.request("/google/thread/abc", {}, env);
  expect(await r.json()).toMatchObject([
    { id: "one", historical: true },
    { id: "two", historical: true },
  ]);
  expect(fetcher.mock.calls[0][0]).toContain("threads/abc?format=full");
  expect(records.has("messages/one")).toBe(false);
});
it("supports a resumable full scan while advancing the incremental checkpoint", async () => {
  grant();
  expect((await post("history", { full: true })).status).toBe(200);
  fetcher.mockResolvedValueOnce(Response.json({ historyId: "1" }));
  for (let i = 1; i <= 7; i++) {
    if (i > 1)
      fetcher.mockResolvedValueOnce(Response.json({ historyId: String(i) }));
    fetcher.mockResolvedValueOnce(
      Response.json({ nextPageToken: i === 7 ? undefined : "page" + i }),
    );
    await sync(env);
    expect(records.get("google/cursor")).toEqual({ history: String(i) });
    expect(records.get("google/backfill")).toMatchObject({
      pages: i,
      active: i < 7,
    });
  }
  expect(fetcher.mock.calls.at(-1)?.[0]).toContain("pageToken=page6");
  expect((await post("history", { full: false })).status).toBe(200);
  expect(records.get("google/full")).toBe(false);
});
it("refuses automated dispatch when new replies appear", async () => {
  grant();
  const { send } = await import("../apps/api/google");
  fetcher.mockResolvedValueOnce(Response.json({ messages: [{ id: "new" }] }));
  await expect(
    send(
      env,
      {
        to: "a@example.org",
        subject: "subject",
        body: "body",
        threadId: "thread",
      },
      "old",
      "chase-1",
    ),
  ).rejects.toThrow("Conversation changed");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("settles uncertain delivery only against an exact Message-ID in Gmail Sent", async () => {
  grant();
  const { send, reconcileSent } = await import("../apps/api/google");
  fetcher.mockResolvedValueOnce(Response.json({ id: "sent" }));
  await send(
    env,
    { to: "a@example.org", subject: "subject", body: "body" },
    undefined,
    "send-one",
  );
  const content = new TextDecoder().decode(
    decode64(JSON.parse(fetcher.mock.calls[0][1].body).raw),
  );
  const value = content.match(/Message-ID: (<mailos\.[^>]+>)/)![1];
  for (const [label, matched, expectation] of [
    ["SENT", false, false],
    ["INBOX", true, false],
    ["SENT", true, true],
  ]) {
    fetcher.mockResolvedValueOnce(
      Response.json({ messages: [{ id: "sent" }] }),
    );
    fetcher.mockResolvedValueOnce(
      Response.json({
        labelIds: [label],
        payload: {
          headers: [{ name: "Message-ID", value: matched ? value : "<other>" }],
        },
      }),
    );
    expect(await reconcileSent(env, "send-one")).toBe(expectation);
  }
  expect(
    fetcher.mock.calls
      .slice(1)
      .every(([, options]) => options.method === "GET"),
  ).toBe(true);
});
it("resolves individual cached messages and pages draft identifiers", async () => {
  grant();
  records.set("messages/found", { id: "found" });
  expect((await google.request("/google/cached/missing", {}, env)).status).toBe(
    404,
  );
  expect(
    await (await google.request("/google/cached/found", {}, env)).json(),
  ).toEqual({ id: "found" });
  fetcher.mockResolvedValueOnce(Response.json({ nextPageToken: "two" }));
  expect(
    await (await google.request("/google/drafts?page=one", {}, env)).json(),
  ).toEqual({ drafts: [], nextPageToken: "two" });
  expect(fetcher.mock.calls[0][0]).toContain("pageToken=one");
});
