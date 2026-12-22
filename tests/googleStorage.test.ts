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

it("keeps encrypted templates and pins separate by owner and never changes Gmail", async () => {
  const { env, db } = await storage();
  const other = { ...env, OWNER_EMAIL: "another@example.org" };
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const post = (path: string, data: unknown, owner = env) =>
    google.request(
      "/google/" + path,
      { method: "POST", body: JSON.stringify(data) },
      owner,
    );
  const read = async (path: string, owner = env): Promise<any[]> =>
    (await google.request("/google/" + path, {}, owner)).json();
  const input = {
    name: "Review",
    body: "Confidential template",
    subject: "Review",
    rich: false,
  };
  expect((await post("templates", input)).status).toBe(200);
  expect(
    db
      .prepare("SELECT value FROM records WHERE bucket LIKE 'templates:%'")
      .get()!.value,
  ).not.toContain(input.body);
  const [item] = await read("templates");
  expect(item).toMatchObject(input);
  expect(await read("templates", other)).toEqual([]);
  await post("templates", { remove: item.id }, other);
  expect(await read("templates")).toEqual([item]);
  await post("templates", { remove: item.id });
  expect(await read("templates")).toEqual([]);
  await put(env, "messages", "abc", { id: "abc" });
  await post("pins", { id: "abc", pinned: true });
  expect(await read("pins")).toEqual(["abc"]);
  expect(await read("pins", other)).toEqual([]);
  await post("pins", { id: "abc", pinned: false }, other);
  expect(await read("pins")).toEqual(["abc"]);
  db.exec("DELETE FROM records WHERE bucket='messages'");
  expect(await read("pins")).toEqual([]);
  expect((await post("pins", { id: "abc", pinned: true })).status).toBe(409);
  expect(fetcher).not.toHaveBeenCalled();
  db.close();
});

it("avoids rewriting identical search hits without suppressing new mail or backfill freshness", async () => {
  const { env, db } = await storage();
  let labels = ["INBOX"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.includes("/messages/")
          ? {
              id: "same",
              internalDate: "50000",
              threadId: "abc",
              labelIds: labels,
              payload: {},
            }
          : { messages: [{ id: "same" }] },
      ),
    ),
  );
  const search = async () => {
    const res = await google.request("/google/search?q=test", {}, env);
    expect(res.status).toBe(200);
    return db
      .prepare(
        "SELECT value FROM records WHERE bucket='messages' AND id='same'",
      )
      .get()!.value;
  };
  const cached = await search();
  expect(await search()).toBe(cached);
  const item = await get(env, "messages", "same");
  await put(env, "messages", "same", { ...item, historical: false });
  labels = ["UNREAD"];
  await search();
  expect(await get(env, "messages", "same")).toMatchObject({
    historical: false,
    labels,
  });
  await put(env, "google", "backfill", { active: true });
  db.exec("UPDATE google_cache SET fetched_at=0");
  expect(await search()).not.toBe(cached);
  expect(
    db.prepare("SELECT fetched_at FROM google_cache WHERE id='same'").get()!
      .fetched_at,
  ).toBeGreaterThan(0);
  db.close();
});

it("updates labels without replacing the row or reclassifying new arrivals", async () => {
  const { env, db } = await storage();
  let labels = ["INBOX"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/batchModify")
        ? new Response(null, { status: 204 })
        : Response.json({
            id: "letter",
            internalDate: "50000",
            threadId: "abc",
            labelIds: labels,
            payload: {},
          }),
    ),
  );
  const edit = async () => {
    const result = await google.request(
      "/google/modify",
      {
        method: "POST",
        body: JSON.stringify({ ids: ["letter"], add: labels }),
      },
      env,
    );
    expect(result.status).toBe(200);
    return db
      .prepare(
        "SELECT value FROM records WHERE bucket='messages' AND id='letter'",
      )
      .get()!.value;
  };
  await edit();
  const item = await get(env, "messages", "letter");
  await put(env, "messages", "letter", { ...item, historical: false });
  db.exec(`
    UPDATE records SET at=50000 WHERE bucket='messages';
    UPDATE google_cache SET fetched_at=0;
    CREATE TRIGGER no_replace BEFORE INSERT ON records WHEN NEW.bucket='messages'
      BEGIN SELECT RAISE(ABORT,'Unexpected message replacement'); END;
    CREATE TRIGGER no_reorder BEFORE UPDATE OF at ON records WHEN NEW.bucket='messages'
      BEGIN SELECT RAISE(ABORT,'Unexpected index change'); END;
  `);
  labels = ["INBOX", "STARRED"];
  const cipher = await edit();
  expect(await get(env, "messages", "letter")).toMatchObject({
    historical: false,
    labels,
  });
  expect(
    db.prepare("SELECT fetched_at FROM google_cache WHERE id='letter'").get()!
      .fetched_at,
  ).toBeGreaterThan(0);
  db.exec("UPDATE google_cache SET fetched_at=0");
  expect(await edit()).toBe(cipher);
  expect(
    db.prepare("SELECT fetched_at FROM google_cache WHERE id='letter'").get()!
      .fetched_at,
  ).toBe(0);
  db.close();
});
