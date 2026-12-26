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
    sent = { id: "sent", labelIds: ["SENT"] };
  for (const [messages, expected] of [
    [[reply, sent, { id: "d", labelIds: ["DRAFT"] }], "waiting"],
    [[sent, reply], "answered"],
    [[reply], "unknown"],
  ] as const) {
    fetcher.mockResolvedValueOnce(Response.json({ messages }));
    expect(await checkReply(env, "t", "sent")).toBe(expected);
  }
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
