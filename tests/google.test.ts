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
  ORIGIN: "https://mail.example",
  GOOGLE_CLIENT_ID: "client",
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
