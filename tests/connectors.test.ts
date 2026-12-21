import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { it, expect, vi, afterEach } from "vitest";
import { Hono } from "hono";
import connectors from "../apps/api/connectors";
import { put, get, list, type ContextEnv, type Env } from "../apps/api/shared";
const app = new Hono<ContextEnv>().route("/api", connectors);
const token = "xoxb-" + "X".repeat(30);
const connect = { action: "connect", target: "C01234567", token };
const ok = () =>
  Response.json({
    ok: true,
    messages: [
      { user: "user", text: token + " hello", ts: "1735689600.123456" },
    ],
  });
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("database/migrations/0001_core.sql", "utf8"));
  const env = {
    KEY: btoa("a".repeat(32)),
    DB: {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        let args: any[] = [];
        return {
          bind(...values: any[]) {
            args = values;
            return this;
          },
          first(key: string) {
            return stmt.get(...args)?.[key];
          },
          all() {
            return { results: stmt.all(...args) };
          },
          run() {
            return { meta: stmt.run(...args) };
          },
        };
      },
    },
  } as unknown as Env;
  const f = vi.fn();
  vi.stubGlobal("fetch", f);
  const post = (data: unknown, provider = "slack") =>
    app.request(
      "/api/connectors/" + provider,
      { method: "POST", body: JSON.stringify(data) },
      env,
    );
  const status = () => app.request("/api/connectors", {}, env);
  return { env, db, f, post, status };
}
afterEach(() => {
  vi.unstubAllGlobals();
});
it("stores only encrypted access after a successful target check, redacts token echoes and disconnects locally", async () => {
  const { env, db, f, post, status } = setup();
  expect(await (await status()).json()).toEqual([]);
  f.mockResolvedValueOnce(ok());
  const result = await (await post(connect)).json();
  expect(result).toMatchObject({
    connection: { state: "Connected", saved: true },
    evidence: [{ text: "[redacted] hello" }],
  });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(
    JSON.stringify(db.prepare("select * from records").all()),
  ).not.toContain(token);
  expect((await get(env, "connector", "slack")).token).toBe(token);
  expect(await (await status()).text()).not.toContain(token);
  expect(JSON.stringify(await list(env, "audit"))).not.toContain(token);
  expect((await post(connect)).status).toBe(409);
  f.mockResolvedValueOnce(Response.json({ ok: false, error: "token_revoked" }));
  expect(await (await post({ action: "read" })).json()).toMatchObject({
    connection: { state: "Reauthorization required" },
    evidence: [],
  });
  expect((await post({ action: "disconnect" })).status).toBe(200);
  expect(await (await status()).json()).toEqual([]);
  expect((await post({ action: "read" })).status).toBe(400);
  expect(f).toHaveBeenCalledTimes(2);
});
it("refuses unknown adapters, arbitrary URLs, incorrect credentials and checks while paused", async () => {
  const { env, f, post } = setup();
  expect((await post(connect, "constructor")).status).toBe(400);
  expect(
    (await post({ ...connect, target: "https://untrusted.example" })).status,
  ).toBe(400);
  expect((await post({ ...connect, token: "bad" })).status).toBe(400);
  await put(env, "settings", "main", { paused: true });
  expect((await post(connect)).status).toBe(409);
  expect(f).not.toHaveBeenCalled();
});
it("honors rate limits, never persisting rejected credentials", async () => {
  const { env, f, post } = setup();
  f.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "retry-after": "120" } }),
  );
  const before = Date.now();
  expect(await (await post(connect)).json()).toMatchObject({
    connection: { state: "Rate limited", saved: false },
  });
  const record = await get(env, "connector", "slack");
  expect(record.retryAt).toBeGreaterThanOrEqual(before + 120000);
  expect(record.token).toBeUndefined();
  expect((await post(connect)).status).toBe(429);
  expect(f).toHaveBeenCalledTimes(1);
});
it("does not leak a Telegram token through provider exceptions", async () => {
  const { env, f, post } = setup();
  const bot = "123456:" + "a".repeat(35);
  f.mockRejectedValueOnce(
    new Error("https://api.telegram.org/bot" + bot + "/getChat"),
  );
  const result = await (
    await post({ action: "connect", token: bot, target: "-123" }, "telegram")
  ).text();
  expect(result).toContain("Provider unavailable");
  expect(result).not.toContain(bot);
  expect(JSON.stringify(await list(env, "audit"))).not.toContain(bot);
});
it("does not recreate a disconnected connection when a slow response arrives", async () => {
  const { f, post, status } = setup();
  const deferred = Promise.withResolvers<Response>();
  f.mockReturnValueOnce(deferred.promise);
  const pending = post(connect);
  await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
  await post({ action: "disconnect" });
  deferred.resolve(ok());
  expect((await pending).status).toBe(409);
  expect(await (await status()).json()).toEqual([]);
});
it("changes the selected GitHub issue only inside the authorized repository", async () => {
  const { post, f } = setup();
  const token = "github_pat_" + "a".repeat(30);
  const payload = { action: "connect", token, target: "team/repo#1" };
  expect(
    (await post({ ...payload, target: "team/" + token + "#1" }, "github"))
      .status,
  ).toBe(400);
  for (const number of [1, 2]) {
    for (const body of [
      { login: "owner" },
      { number, title: "Notes", state: "open" },
      [],
    ])
      f.mockResolvedValueOnce(Response.json(body));
  }
  await post(payload, "github");
  const result = await post({ action: "read", issue: "2" }, "github");
  expect(await result.json()).toMatchObject({
    connection: { target: "team/repo#2", state: "Connected" },
  });
  expect(f.mock.calls[4][0]).toBe(
    "https://api.github.com/repos/team/repo/issues/2",
  );
  expect(
    (await post({ action: "read", issue: "other/repo#3" }, "github")).status,
  ).toBe(400);
  expect(f).toHaveBeenCalledTimes(6);
});
