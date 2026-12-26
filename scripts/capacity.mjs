// Offline, synthetic, compressed-day API exercise. Node 24. No real D1, OAuth or network.
import { batchUrl, isBatchPath } from "../apps/readBatch.ts";
import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
const count = Number(process.argv[2] || 500),
  parallel = Number(process.argv[3] || 20),
  baseline = process.argv.includes("--baseline");
const minutes = Number(process.env.ACTIVE_MINUTES || 5),
  newMail = Number(process.env.NEW_MAIL || 1);
assert(
  Number.isInteger(count) &&
    count > 0 &&
    count <= 2000 &&
    parallel > 0 &&
    Number.isInteger(parallel) &&
    parallel <= 300,
);
const tasks = Number(process.env.TASKS || 1);
assert(
  [minutes, newMail, tasks].every((n) => Number.isInteger(n) && n >= 0) &&
    minutes > 0 &&
    minutes <= 1440 &&
    Math.max(newMail, tasks) <= minutes * 2,
);
const grouped =
  !baseline &&
  !process.argv.includes("--unbatched") &&
  !process.argv.includes("--previous");
const previous = process.argv.includes("--previous");
const { refreshPeriod, needsSessionCheck, nextMailCheck, canReuseInbox } =
  await import("../apps/inboxCache.ts");
const bundle = await build({
  stdin: {
    contents: `export {default as pages} from "./apps/api/pages";export {default as api} from "./apps/api/index";export {signIn, resolveMember,nextWorkspace,moreDue} from "./apps/api/workspaces";export {put,get} from "./apps/api/shared";export {limits} from "./apps/api/budget"`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const {
  pages,
  api,
  signIn,
  resolveMember,
  nextWorkspace,
  moreDue,
  put,
  get,
  limits,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const sql = new DatabaseSync(":memory:");
for (const f of readdirSync("database/migrations").sort())
  sql.exec(readFileSync("database/migrations/" + f, "utf8"));
let stats;
function reset() {
  stats = {
    deferred: 0,
    changed: 0,
    calls: 0,
    sql: 0,
    writes: 0,
    returned: 0,
    google: 0,
    errors: 0,
  };
}
reset();
function prepare(query) {
  let args = [];
  function run() {
    const stmt = sql.prepare(query);
    const results = stmt.all(...args);
    const changes = /^\s*(INSERT|DELETE|UPDATE|REPLACE)/i.test(query)
      ? Number(sql.prepare("SELECT changes() AS n").get().n)
      : 0;
    stats.sql++;
    stats.writes += changes;
    stats.returned += results.length;
    return {
      results,
      meta: {
        changes,
        rows_read: results.length,
        rows_written: changes,
        size_after: 0,
      },
    };
  }
  return {
    bind(...values) {
      args = values;
      return this;
    },
    async first(col) {
      const row = run().results[0];
      return col ? row?.[col] : row || null;
    },
    async all() {
      return run();
    },
    async run() {
      return run();
    },
  };
}
let db = {
  prepare,
  batch: async (items) => Promise.all(items.map((s) => s.run())),
};
let mf;
if (process.argv.includes("--d1")) {
  const { getPlatformProxy } = await import("wrangler");
  mf = await getPlatformProxy({
    persist: false,
    remoteBindings: false,
    configPath: "wrangler.jsonc",
  });
  db = mf.env.DB;
  for (const row of sql
    .prepare(
      "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    )
    .all())
    await db.prepare(row.sql).run();
}
const env = {
  DB: db,
  SCHEDULE_TOKEN: "test",
  ORIGIN: "https://example.invalid",
  SELF_SIGNUP: "true",
  GOOGLE_POLICY_REVIEWED: "true",
  KEY: btoa("t".repeat(32)),
  GOOGLE_CLIENT_ID: "mock",
  GOOGLE_CLIENT_SECRET: "mock",
};
let now = Date.UTC(2026, 3, 1, 1),
  history = 100;
Date.now = () => now;
globalThis.fetch = async (input) => {
  stats.google++;
  const u = new URL(input);
  if (u.href === "https://oauth2.googleapis.com/token")
    return Response.json({ access_token: "mock", expires_in: 3600 });
  assert.equal(u.hostname, "gmail.googleapis.com");
  const route = u.pathname.split("/").pop();
  if (route === "labels") return Response.json({ labels: [] });
  if (route === "profile") return Response.json({ historyId: String(history) });
  if (route === "history") {
    const n = Number(u.searchParams.get("startHistoryId"));
    return Response.json({
      historyId: String(history),
      history: Array.from({ length: history - n }, (_, k) => {
        const message = { id: "fresh" + (n + k) };
        return { messages: [message], messagesAdded: [{ message }] };
      }),
    });
  }
  if (route.startsWith("fresh"))
    return Response.json({
      threadId: route,
      internalDate: String(now),
      labelIds: ["INBOX", "UNREAD"],
      payload: {
        mimeType: "text/plain",
        headers: [{ name: "Subject", value: "Sample" }],
        body: { data: btoa("Sample ".repeat(120)) },
      },
    });
  throw Error("Unsupported fixture route " + route);
};
const users = [];
async function pool(fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      while (i < count) await fn(i++);
    }),
  );
}
const queue = [];
const ctx = {
  waitUntil(p) {
    queue.push(p);
  },
};
async function drain() {
  await Promise.all(queue.splice(0));
}
const samples = [];
async function call(i, path, body) {
  const start = performance.now();
  const u = users[i];
  const req = new Request(env.ORIGIN + "/api/" + path, {
    headers: {
      Origin: env.ORIGIN,
      Cookie: "mailos=" + u.token,
      "X-Workspace": u.id,
      "Content-Type": "application/json",
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await api.fetch(req, env, ctx);
  stats.calls++;
  if (!res.ok) {
    stats.errors++;
    throw Error(
      path + " " + res.status + " " + (await res.text()).slice(0, 100),
    );
  }
  const result = await res.json();
  if (path === "session") assert.equal(result.email, u.email);
  if (path === "google/messages") {
    assert(result.some((row) => row.subject === u.email));
    lastReads[i] = now;
  }
  samples.push(performance.now() - start);
  return result;
}
function size() {
  if (mf) return;
  return sql
    .prepare(
      "select page_count*page_size bytes from pragma_page_count,pragma_page_size",
    )
    .get().bytes;
}
const seed = performance.now();
await pool(async (i) => {
  const email = "person" + i + "@example.org";
  const token = await signIn(env, email, "subject" + i);
  const member = await resolveMember(env, token);
  users[i] = { email, token, id: member.WORKSPACE };
  for (const [key, value] of Object.entries({
    grant: {
      email,
      scopes: ["gmail"],
      token: "test",
      connection: "fake",
      refresh: "fake",
      expires: now + 3600000,
    },
    cursor: { history: "100" },
    fast: true,
    push: "https://invalid.example",
  }))
    await put(member, "google", key, value);
  for (let k = 0; k < 20; k++)
    await put(member, "messages", "cached" + k, {
      id: "cached" + k,
      labels: ["INBOX"],
      subject: email,
      body: "a".repeat(900),
      date: now - k,
    });
  // Cached messages already triaged.
  await db
    .prepare(
      "UPDATE w" +
        member.WORKSPACE +
        "_records SET at=-1 WHERE bucket='messages'",
    )
    .run();
});
console.log(
  JSON.stringify({
    count,
    parallel,
    minutes,
    newMail,
    tasks,
    baseline,
    previous,
    grouped,
    seedSeconds: (performance.now() - seed) / 1000,
    bytes: size(),
  }),
);
reset();
const start = performance.now();
const reads = [
  "session",
  "settings",
  "google/status",
  "google/messages",
  "google/labels",
  "engine",
  "snooze",
  "priority",
];
const quiet = new Array(count).fill(0);
const nextDue = new Array(count).fill(0);
const rounds = [];
let checks = 0,
  scheduledCalls = 0;
const withScheduler = process.argv.includes("--scheduler");
async function schedule() {
  for (let slot = 0; slot < 3; slot++) {
    const response = await pages.fetch(
      new Request(env.ORIGIN + "/api/internal/sync", {
        method: "POST",
        headers: {
          Authorization: "Bearer test",
          "X-Mailora-Slot": String(slot),
        },
      }),
      env,
      ctx,
    );
    assert.equal(response.status, 204);
    scheduledCalls++;
    await drain();
    if (response.headers.get("X-Mailora-More") !== "1") break;
  }
}
const lastChecks = new Array(count).fill(0);
const lastReads = new Array(count).fill(0);
const evidence = Array.from({ length: count }, () => ({}));
let reused = 0;
const visit = async (i, paths) => {
  const batch = grouped
    ? paths.map((path) => "/" + path).filter(isBatchPath)
    : [];
  if (batch.length < 2) {
    for (const p of paths) await call(i, p);
    return;
  }
  const rest = paths.filter((p) => !batch.includes("/" + p));
  const [result] = await Promise.all([
    call(i, batchUrl(batch).slice(1)),
    ...rest.map((p) => call(i, p)),
  ]);
  for (const path of batch)
    assert(Object.hasOwn(result, path), "Missing " + path);
  if (result["/google/status"])
    assert.equal(result["/google/status"].email, users[i].email);
};
await pool(async (i) => {
  await call(i, "session");
  // The shell mounts first. Inbox queries mount once Google status is known.
  if (grouped) {
    await visit(i, reads.slice(1, 3));
    await visit(i, reads.slice(3));
  } else await Promise.all(reads.slice(1).map((p) => call(i, p)));
});
const initialMs = performance.now() - start;
await drain();
for (let tick = 0; tick < minutes * 2; tick++) {
  const t0 = performance.now();
  now += 30000;
  // Space bursts through the full hour. All accounts receive them together.
  const dueNow = (total) =>
    Math.ceil(((tick + 1) * total) / (minutes * 2)) >
    Math.ceil((tick * total) / (minutes * 2));
  if (dueNow(newMail)) history++;
  await pool(async (i) => {
    if (dueNow(tasks)) {
      await call(i, "engine", { kind: "task", title: "Synthetic reminder" });
      if (!baseline) await call(i, "engine");
    }
    if (tick < minutes * 2 - 1) {
      const elapsed = (tick + 1) * 30000;
      const due = reads.filter((path) => {
        if (baseline) return true;
        if (path === "session")
          return (
            elapsed % 120000 === 0 &&
            (previous || needsSessionCheck(now, lastChecks[i]))
          );
        const period = previous ? 300000 : refreshPeriod("/" + path);
        if (elapsed % period !== 0) return false;
        if (
          !previous &&
          path === "google/messages" &&
          canReuseInbox(
            now,
            lastReads[i],
            lastChecks[i],
            evidence[i],
            elapsed / period,
          )
        ) {
          reused++;
          return false;
        }
        return true;
      });
      await visit(i, due);
    }
    if (!baseline && !previous && now < nextDue[i]) return;
    const r = await call(i, "google/check-new", {});
    checks++;
    const next = nextMailCheck(quiet[i], r);
    nextDue[i] = now + next.delay;
    quiet[i] = next.quiet;
    lastChecks[i] = now;
    evidence[i] = r;
    if (!r.checked) stats.deferred++;
    if (r.changed) stats.changed++;
    if (r.changed) await call(i, "google/messages");
  });
  await drain();
  if (withScheduler && tick % 2 === 1) await schedule();
  rounds.push(performance.now() - t0);
}
console.log(
  JSON.stringify({
    initialMs,
    slowestRoundMs: Math.max(...rounds),
    checks,
    reused,
    scheduledCalls,
  }),
);
async function show(label) {
  samples.sort((a, b) => a - b);
  const meter = await db
    .prepare("SELECT *,writes+requests+runs AS adjusted FROM usage_daily")
    .first();
  if (mf) {
    delete stats.sql;
    delete stats.writes;
    delete stats.returned;
  }
  console.log(
    JSON.stringify({
      label,
      ...stats,
      seconds: (performance.now() - start) / 1000,
      p95ms: samples[Math.floor(samples.length * 0.95)],
      bytes: size(),
      meter,
    }),
  );
  samples.length = 0;
}
await show("foreground");
if (process.argv.includes("--verify-mail")) {
  let missing = 0;
  for (const u of users) {
    const ids = (
      await db
        .prepare(
          "SELECT id FROM w" +
            u.id +
            "_records WHERE bucket='messages' AND id LIKE 'fresh%'",
        )
        .all()
    ).results;
    missing += newMail - ids.length;
  }
  console.log(JSON.stringify({ expected: count * newMail, missing }));
  assert.equal(missing, 0);
}
reset();
if (withScheduler && process.argv.includes("--day")) {
  for (let minute = minutes; minute < 1440; minute++) {
    now += 60000;
    await schedule();
  }
}
const slots = Number(process.env.SLOTS ?? (withScheduler ? 0 : count));
for (let i = 0; i < slots; i++) {
  if (i % count === 0)
    now +=
      Math.max(4, Math.ceil((Number(process.env.COHORT) || count) / 3)) * 60000;
  const member = await nextWorkspace(env, now);
  assert(member);
  await api.scheduled({}, member, ctx);
  await moreDue(env, now);
  const cron = await get(member, "system", "cron");
  assert.deepEqual(cron.failed, []);
  await drain();
  if (cron.defer) {
    stats.deferred = slots - i;
    break;
  }
  if (i === count - 1) await show("one scheduled round");
}
await show("scheduled total");
if (mf) await mf.dispose();
sql.close();
