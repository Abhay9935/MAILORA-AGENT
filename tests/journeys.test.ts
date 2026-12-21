import { addressKey } from "../apps/api/people";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, it, beforeEach, afterEach, vi, expect } from "vitest";
import app, { advance } from "../apps/api/journeys";
import { templates, DAY, type Journey } from "../apps/api/journeysPolicy";
import { put, list, type Env } from "../apps/api/shared";
import { send, journeyThread } from "../apps/api/google";
vi.mock("../apps/api/google", () => ({
  send: vi.fn(),
  journeyThread: vi.fn(),
}));
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_core", "0002_engine"])
    db.exec(readFileSync("database/migrations/" + name + ".sql", "utf8"));
  function prepare(sql: string) {
    const s = db.prepare(sql);
    let args: any[] = [];
    return {
      bind(...values: any[]) {
        args = values;
        return this;
      },
      first(key: string) {
        return s.get(...args)?.[key];
      },
      run() {
        return { meta: s.run(...args) };
      },
      all() {
        return { results: s.all(...args) };
      },
    };
  }
  const env = {
    DB: {
      prepare,
      batch(stmts: ReturnType<typeof prepare>[]) {
        db.exec("BEGIN");
        try {
          const r = stmts.map((s) => s.run());
          db.exec("COMMIT");
          return r;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    KEY: btoa("x".repeat(32)),
    OWNER_EMAIL: "test@example.org",
  } as unknown as Env;
  return { db, env };
}
const envAddress = "test@example.org";
const to = "person@example.org";
const msg = {
  id: "seed",
  to,
  subject: "Project status",
  threadId: "thread",
  labels: ["SENT"],
  body: "How are you?",
};
function live(id = "seed", incoming = false) {
  return {
    id,
    labelIds: [incoming ? "INBOX" : "SENT"],
    payload: {
      headers: Object.entries({
        From: incoming ? to : envAddress,
        To: incoming ? envAddress : to,
        Subject: msg.subject,
        "Message-ID": "<id@example.org>",
      }).map(([name, value]) => ({ name, value })),
    },
  };
}
const post = (env: Env, path: string, data: unknown) =>
  app.request(
    "/journeys" + path,
    { method: "POST", body: JSON.stringify(data) },
    env,
  );
const first = async (env: Env) => (await list<Journey>(env, "journeys"))[0];
async function start() {
  const { env } = setup();
  await put(env, "messages", msg.id, { ...msg, date: Date.now() - 100000 });
  await put(env, "google", "grant", { connection: "one" });
  await put(env, "settings", "main", { mode: "Autonomous" });
  vi.mocked(journeyThread).mockResolvedValue({ messages: [live()] });
  expect(
    (
      await post(env, "", {
        source: "seed",
        objective: "Monitor the project",
        days: 1,
        limit: 2,
        deadline: Date.now() + 10 * DAY,
      })
    ).status,
  ).toBe(200);
  return env;
}
async function approve(env: Env) {
  const j = await first(env);
  const result = await post(env, "/change", {
    id: j.id,
    run: j.run,
    version: j.version,
    body: templates[j.sent],
    to,
    action: "approve",
  });
  expect(result.status).toBe(200);
}
describe("live metadata gated delivery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it("stops on an incoming reply even after explicit authorization", async () => {
    const env = await start();
    await approve(env);
    vi.mocked(journeyThread).mockResolvedValue({
      messages: [live(), live("reply", true)],
    });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("answered");
    expect(send).not.toHaveBeenCalled();
  });
  it("allows exactly one delivery per approval and then closes after the response window", async () => {
    const env = await start();
    await approve(env);
    vi.mocked(send)
      .mockResolvedValueOnce({ id: "second" })
      .mockResolvedValueOnce({ id: "third" });
    vi.advanceTimersByTime(DAY);
    await Promise.allSettled([advance(env), advance(env)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      env,
      expect.objectContaining({ body: templates[0], to }),
      "seed",
      expect.any(String),
    );
    vi.mocked(journeyThread).mockResolvedValue({
      messages: [live(), live("second")],
    });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("review");
    await approve(env);
    await advance(env);
    expect(send).toHaveBeenCalledTimes(2);
    vi.mocked(journeyThread).mockResolvedValue({
      messages: [live(), live("second"), live("third")],
    });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("closed");
  });
  it("respects pause and escalates uncertain delivery without resending", async () => {
    const env = await start();
    await approve(env);
    vi.advanceTimersByTime(DAY);
    await put(env, "settings", "main", { mode: "Autonomous", paused: true });
    await advance(env);
    expect(send).not.toHaveBeenCalled();
    await put(env, "settings", "main", { mode: "Autonomous", paused: false });
    vi.mocked(send).mockRejectedValue(new Error("network"));
    await advance(env);
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await first(env)).state).toBe("escalated");
  });
  it("backs off and escalates after three failed reads", async () => {
    const env = await start();
    await approve(env);
    vi.mocked(journeyThread).mockRejectedValue(new Error("401"));
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(DAY);
      await advance(env);
    }
    expect((await first(env)).state).toBe("escalated");
    expect(send).not.toHaveBeenCalled();
  });
});
it("tracks exact minor-unit negotiation limits without authorizing delivery", async () => {
  const { env } = setup();
  const create = await post(env, "/quotes", {
    title: "Office supplies",
    side: "buy",
    currency: "INR",
    quote: 1025,
    limit: 1000,
  });
  expect(create.status).toBe(200);
  const deal = (await create.json()) as {
    id: string;
    revision: number;
    review: boolean;
    excess: number;
  };
  expect(deal.review).toBe(true);
  expect(deal.excess).toBe(25);
  const update = {
    action: "quote",
    id: deal.id,
    revision: deal.revision,
    quote: 1000,
  };
  expect((await post(env, "/quotes", update)).status).toBe(200);
  expect((await post(env, "/quotes", update)).status).toBe(409);
  const response = await app.request("/journeys/quotes", {}, env);
  expect(await response.json()).toMatchObject([{ review: false, excess: 0 }]);
  expect(send).not.toHaveBeenCalled();
});
describe("approval boundaries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());
  it("invalidates a changed template after deployment", async () => {
    const env = await start();
    await approve(env);
    const j = await first(env);
    await put(env, "journeys", j.id, {
      ...j,
      approvedBody: "previous version",
    });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("review");
    expect(send).not.toHaveBeenCalled();
  });
  it("revokes approval in Manual and defers in Do Not Disturb", async () => {
    const env = await start();
    await approve(env);
    vi.advanceTimersByTime(DAY);
    await put(env, "modes", "active", "Do Not Disturb");
    await advance(env);
    expect((await first(env)).state).toBe("authorized");
    await put(env, "settings", "main", { mode: "Manual" });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("review");
    expect(send).not.toHaveBeenCalled();
  });
  it("rechecks current contact restrictions before delivery", async () => {
    const env = await start();
    await approve(env);
    await put(env, "people", await addressKey(to), { review: true });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("escalated");
    expect(send).not.toHaveBeenCalled();
  });
  it("escalates when Google grant changes", async () => {
    const env = await start();
    await approve(env);
    await put(env, "google", "grant", { connection: "replacement" });
    vi.advanceTimersByTime(DAY);
    await advance(env);
    expect((await first(env)).state).toBe("escalated");
    expect(send).not.toHaveBeenCalled();
  });
});
