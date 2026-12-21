import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { it, expect, vi, afterEach } from "vitest";
import { get, put, type Env } from "../apps/api/shared";
import google, { sync } from "../apps/api/google";
import { enqueueSend, flushOutbox } from "../apps/api/engineSend";
import { decode64 } from "../apps/api/googleMime";

async function storage() {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_core", "0002_engine", "0005_google"])
    db.exec(readFileSync("database/migrations/" + name + ".sql", "utf8"));
  function prepare(sql: string) {
    const q = db.prepare(sql);
    let args: any[] = [];
    return {
      bind(...values: any[]) {
        args = values;
        return this;
      },
      first(key: string) {
        return q.get(...args)?.[key];
      },
      all() {
        return { results: q.all(...args) };
      },
      run() {
        return { meta: q.run(...args) };
      },
    };
  }
  const env = {
    DB: {
      prepare,
      batch: (stmts: ReturnType<typeof prepare>[]) => stmts.map((s) => s.run()),
    },
    KEY: btoa("x".repeat(32)),
    OWNER_EMAIL: "owner@example.org",
  } as unknown as Env;
  await put(env, "google", "grant", {
    token: "test",
    email: env.OWNER_EMAIL,
    expires: Date.now() + 600000,
    scopes: ["gmail"],
  });
  return { db, env };
}
afterEach(() => vi.unstubAllGlobals());
it("coordinates concurrent workers and removes unseen cache entries only after complete backfill", async () => {
  const { db, env } = await storage();
  await put(env, "messages", "stale", { id: "stale" });
  await put(env, "google", "lease", "other");
  await expect(sync(env)).rejects.toThrow("already running");
  db.exec(
    "UPDATE records SET at=0 WHERE id='lease'; UPDATE google_cache SET fetched_at=0",
  );
  const opt = await google.request(
    "/google/history",
    { method: "POST", body: '{"full":true}' },
    env,
  );
  expect(opt.status).toBe(200);
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const value of [
    { historyId: "5" },
    { messages: [{ id: "recent" }], nextPageToken: "next" },
    { id: "recent", internalDate: "50000", threadId: "a", payload: {} },
    { historyId: "6" },
    { messages: [{ id: "older" }] },
    { id: "older", internalDate: "1000", threadId: "b", payload: {} },
  ])
    fetcher.mockResolvedValueOnce(Response.json(value));
  await sync(env);
  expect(await get(env, "messages", "stale")).toBeTruthy();
  await sync(env);
  expect(await get(env, "messages", "stale")).toBeNull();
  expect(
    await (await google.request("/google/cache?page=0", {}, env)).json(),
  ).toMatchObject({
    messages: [{ id: "recent" }, { id: "older" }],
    more: false,
  });
  db.exec("DELETE FROM records");
  expect(db.prepare("SELECT count(*) n FROM google_cache").get()?.n).toBe(0);
  db.close();
});
it("recovers a lost send response without duplicating dispatch", async () => {
  const { db, env } = await storage();
  const fetcher = vi.fn().mockRejectedValueOnce(new Error("timeout"));
  vi.stubGlobal("fetch", fetcher);
  const job = await enqueueSend(
    env,
    { to: "friend@example.org", subject: "Meeting", body: "Hi" },
    "example",
    Date.now(),
  );
  expect(job.state).toBe("uncertain");
  const content = new TextDecoder().decode(
    decode64(JSON.parse(fetcher.mock.calls[0][1].body).raw),
  );
  const value = content.match(/Message-ID: (<mailos\.[^>]+>)/)![1];
  db.exec("UPDATE engine_jobs SET lease=0");
  fetcher
    .mockResolvedValueOnce(Response.json({ messages: [{ id: "m" }] }))
    .mockResolvedValueOnce(
      Response.json({
        labelIds: ["SENT"],
        payload: { headers: [{ name: "Message-ID", value }] },
      }),
    );
  await flushOutbox(env);
  expect(
    db.prepare("SELECT state FROM engine_jobs WHERE id=?").get(job.id)?.state,
  ).toBe("sent");
  expect(
    fetcher.mock.calls.filter(([, options]) => options.method === "POST"),
  ).toHaveLength(1);
  db.close();
});
