// Local-only Worker / D1 measurements and a separate virtual-hour cost model.
// Never target a URL from the environment, connect an account or send a message.
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as wait } from "node:timers/promises";
import { Response } from "miniflare";
import { runWorker } from "./qa-background-runtime.mjs";
import { put, get, seal } from "../apps/api/shared.ts";
import { limits } from "../apps/api/budget.ts";
import { pollDelay } from "../apps/web/poll.ts";

const levels = [10, 50, 100, 200, 300, 500, 1000];
const cold = process.argv.includes("--cold");
const tracesOnly = cold || process.argv.includes("--traces-only");
const owner = "owner@example.invalid";
const access = randomUUID();
const body =
  "Please review the next milestone and confirm availability. ".repeat(15);
const received = Date.now();
const headers = [
  { name: "Subject", value: "Project review" },
  { name: "From", value: "colleague@example.invalid" },
  { name: "To", value: owner },
];
const labels = new Map();
let history = 0,
  older = 0,
  unexpected = 0,
  fixtureCalls = 0;
function message(id) {
  return {
    id,
    threadId: id,
    internalDate: String(
      id.startsWith("m")
        ? received - Number(id.slice(1)) * 60000
        : id.startsWith("old")
          ? received - 30 * 86400000
          : received,
    ),
    labelIds: labels.get(id) || ["INBOX", "UNREAD"],
    payload: {
      mimeType: "text/plain",
      headers,
      body: { data: Buffer.from(body).toString("base64url") },
    },
  };
}
async function transport(req) {
  fixtureCalls++;
  const base = "https://gmail.googleapis.com/gmail/v1/users/me/";
  if (
    req.url.startsWith(base) &&
    req.headers.get("Authorization") === "Bearer " + access
  ) {
    const path = req.url.slice(base.length).split("?")[0];
    if (req.method === "GET") {
      if (path === "labels")
        return Response.json({ labels: [{ id: "Label_1", name: "Projects" }] });
      if (path === "messages")
        return Response.json({
          messages: cold
            ? [{ id: "old" + older++ }, { id: "old" + older++ }]
            : [{ id: "m1" }, { id: "m2" }],
        });
      if (path === "history") {
        history++;
        const entry = { message: { id: "new" + history } };
        return Response.json({
          historyId: String(100 + history),
          history: history <= 3 ? [{ messagesAdded: [entry] }] : [],
        });
      }
      if (path.startsWith("messages/"))
        return Response.json(message(path.slice(9)));
      if (path.startsWith("threads/"))
        return Response.json({ messages: [message(path.slice(8))] });
    }
    if (path === "drafts" && req.method === "POST") {
      assert((await req.json()).message.raw);
      return Response.json({ id: "saved" });
    }
    if (path === "messages/batchModify" && req.method === "POST") {
      const { ids, addLabelIds, removeLabelIds } = await req.json();
      for (const id of ids)
        labels.set(
          id,
          [...new Set([...message(id).labelIds, ...addLabelIds])].filter(
            (x) => !removeLabelIds.includes(x),
          ),
        );
      return new Response(null, { status: 204 });
    }
  }
  unexpected++;
  return new Response(null, { status: 403 });
}

async function seed(env) {
  await put(env, "google", "grant", {
    email: owner,
    token: access,
    scopes: ["gmail"],
    expires: Date.now() + 3600000,
  });
  await put(env, "google", "cursor", { history: "100" });
  const tokens = Array.from(
    { length: tracesOnly ? 0 : Math.max(...levels) },
    () => randomUUID(),
  );
  const rows = tokens.map((token) => [
    "session",
    createHash("sha256").update(token).digest("hex"),
    { expires: Date.now() + 43200000 },
  ]);
  for (let i = 0; i < 150; i++) {
    const id = "m" + i;
    rows.push([
      "messages",
      id,
      {
        id,
        threadId: id,
        from: headers[1].value,
        to: owner,
        cc: "",
        subject: headers[0].value,
        date: received - i * 60000,
        labels: message(id).labelIds,
        body,
        historical: true,
        attachments: [],
      },
    ]);
  }
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(
      await Promise.all(
        rows
          .slice(i, i + 50)
          .map(async ([bucket, id, value]) =>
            env.DB.prepare("INSERT INTO records VALUES(?,?,?,?)").bind(
              bucket,
              id,
              await seal(env, bucket, id, value),
              value.date ?? Date.now(),
            ),
          ),
      ),
    );
  }
  // Steady-state inbox after the initial history has already been processed.
  await env.DB.prepare(
    "INSERT INTO engine_jobs(id,owner,kind,priority,state,due,created,updated) SELECT 'mail-'||id,?,'triage',5,'done',at,at,at FROM records WHERE bucket='messages'",
  )
    .bind(owner)
    .run();
  return tokens;
}

const routes = {
  session: [
    "/session",
    undefined,
    (r) => r.authenticated === true && typeof r.revision === "string",
  ],
  settings: ["/settings", undefined, (r) => !!r.mode],
  status: ["/google/status", undefined, (r) => r.scopes.includes("gmail")],
  messages: ["/google/messages", undefined, (r) => r.length === 150],
  engine: ["/engine", undefined, (r) => Array.isArray(r.items)],
  labels: ["/google/labels", undefined, (r) => r[0]?.id === "Label_1"],
  pins: ["/google/pins", undefined, (r) => Array.isArray(r)],
  snooze: ["/snooze", undefined, (r) => typeof r === "object"],
  thread: ["/google/thread/m1", undefined, (r) => r[0]?.id === "m1"],
  search: [
    "/google/search?q=review",
    undefined,
    (r) => r.messages.length === 2,
  ],
  star: ["/google/modify", undefined, (r) => r.ok],
  signature: ["/signature", undefined, (r) => typeof r.text === "string"],
  draft: [
    "/google/draft",
    { to: owner, subject: "Review", body: "I can review this week." },
    (r) => r.id === "saved",
  ],
};
const fallback = ["settings", "status", "messages", "engine", "snooze"];
// Use distinct pairs in both hour traces. When the bursts eventually cycle
// through all pairs, reverse the old action rather than submitting a no-op.
let pair = 4;
function operation(name) {
  if (name !== "star") return routes[name];
  const [path, , check] = routes[name];
  const ids = ["m" + pair++, "m" + pair++];
  if (pair === 150) pair = 4;
  const starred = labels.get(ids[0])?.includes("STARRED");
  return [
    path,
    {
      ids,
      add: [starred ? "UNREAD" : "STARRED"],
      remove: [starred ? "STARRED" : "UNREAD"],
    },
    check,
  ];
}
function virtualHour(heavy) {
  const calls = [];
  let quiet = 0,
    next = 0;
  for (let second = 0; second < 3600; second += 30) {
    // One visible tab. New sync timestamps restart the fast heartbeat.
    const backstop = second % 900 === 0;
    // Also test delayed sync signals that miss the scheduled reconciliation.
    const revision = cold
      ? second === 0 || (second >= 900 && second % 900 === 30)
      : backstop;
    if (revision) quiet = 0;
    if (second >= next || revision) {
      calls.push("session");
      next = second + pollDelay(quiet, 0) / 1000;
      quiet++;
    }
    if (revision || backstop) calls.push(...fallback);
    if (backstop) calls.push("labels");
    if (revision) calls.push("pins");
    if (second % (heavy ? 180 : 600) === 60) calls.push("thread");
    if (second % (heavy ? 600 : 1800) === 120) calls.push("search");
    if (second % (heavy ? 900 : 3600) === 180) calls.push("star", "messages");
    if (heavy && second % 900 === 240) calls.push("signature", "draft");
  }
  return calls;
}

function latency(timings) {
  const sorted = timings.toSorted((a, b) => a - b);
  const percentile = (p) =>
    +sorted[Math.ceil(p * sorted.length) - 1].toFixed(1);
  return { p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) };
}
async function counters(DB, requests = 0) {
  // Worker usage accounting runs in waitUntil and may lag the HTTP response.
  for (let i = 0; i < 200; i++) {
    const c = await DB.prepare(
      "SELECT coalesce(sum(requests),0) requests,coalesce(sum(runs),0) runs,coalesce(sum(reads),0) reads,coalesce(sum(writes),0) writes FROM usage_daily",
    ).first();
    if (c.requests >= requests) return c;
    await wait(25);
  }
  throw Error("Usage accounting did not settle");
}
function delta(before, after) {
  return {
    requests: after.requests - before.requests,
    runs: after.runs - before.runs,
    reads: after.reads - before.reads,
    // Meter excludes its own upsert. Use the same write allowance as usage().
    writes:
      after.writes -
      before.writes +
      after.requests -
      before.requests +
      after.runs -
      before.runs,
  };
}
function project(perClient, background, budget) {
  const fields = ["requests", "reads", "writes"];
  const capacity = {},
    remaining = {};
  for (const k of fields) {
    // Reserve 480 extra invocations in the provisional provider budget.
    const cron = budget === free && k === "requests" ? background.runs : 0;
    const available = budget[k] - (background[k] + cron) * 24;
    capacity[k] = Math.floor((available - 1) / perClient[k]);
    remaining[k] = available - perClient[k] * 300;
  }
  return { capacity, remaining };
}
// Planning assumptions only. Verify on the target account before deployment.
const free = { requests: 100000, reads: 5000000, writes: 100000 };
await runWorker(
  async ({ env, request, bindings, schedule, crons, dispatchFetch }) => {
    const start = performance.now();
    const tokens = await seed(env);
    await request("/api/login", { password: bindings.ADMIN_PASSWORD });
    let before = await counters(env.DB, 1);
    for (let cycle = 0; cycle < 4; cycle++) {
      for (const cron of crons) {
        await schedule(cron);
        assert.deepEqual((await get(env, "system", "cron")).failed, []);
      }
    }
    let after = await counters(env.DB);
    const background = delta(before, after);
    assert.equal(background.runs, 20);
    assert.equal(history, 4);
    for (let i = 1; i <= 3; i++)
      assert.equal((await get(env, "messages", "new" + i)).id, "new" + i);
    console.log(JSON.stringify({ cold, background, limits, free }));
    for (const heavy of [false, true]) {
      const profile = heavy ? "heavy" : "light";
      const calls = virtualHour(heavy);
      const times = [],
        samples = {};
      before = after;
      for (const name of calls) {
        const [path, data, check] = operation(name);
        const started = performance.now();
        const result = await request("/api" + path, data);
        times.push(performance.now() - started);
        assert(check(result), name);
        if (name === "star") {
          for (const id of data.ids) {
            const cached = await get(env, "messages", id);
            assert(
              cached.labels.includes("STARRED") &&
                !cached.labels.includes("UNREAD"),
            );
          }
        }
        samples[name] = (samples[name] || 0) + 1;
      }
      after = await counters(env.DB, before.requests + calls.length);
      const trace = delta(before, after);
      assert.equal(trace.requests, calls.length);
      assert(trace.reads >= 150 * samples.messages);
      console.log(
        JSON.stringify({
          profile,
          trace,
          samples,
          ...latency(times),
          projection: levels.map((clients) => ({
            clients,
            requests: trace.requests * clients,
            reads: trace.reads * clients,
            writes: trace.writes * clients,
          })),
          deferral: project(trace, background, limits),
          free: project(trace, background, free),
        }),
      );
    }
    for (const heavy of [false, true]) {
      const profile = heavy ? "heavy" : "light";
      const calls = virtualHour(heavy);
      if (tracesOnly) break;
      for (const clients of levels) {
        const times = [],
          errors = {};
        before = after;
        // One simultaneous request per session, evenly spaced through the trace.
        await Promise.all(
          tokens.slice(0, clients).map(async (token, i) => {
            const name = calls[Math.floor((i * calls.length) / clients)];
            const [path, data, check] = operation(name);
            const started = performance.now();
            try {
              const response = await dispatchFetch("/api" + path, {
                method: data ? "POST" : "GET",
                headers: {
                  Origin: bindings.ORIGIN,
                  Cookie: "mailos=" + token,
                  "Content-Type": "application/json",
                },
                body: data ? JSON.stringify(data) : undefined,
              });
              if (!response.ok || !check(await response.json())) {
                const key = response.ok ? "content" : String(response.status);
                errors[key] = (errors[key] || 0) + 1;
              }
            } catch {
              errors.transport = (errors.transport || 0) + 1;
            } finally {
              times.push(performance.now() - started);
            }
          }),
        );
        after = await counters(
          env.DB,
          before.requests + clients - (errors.transport || 0),
        );
        const result = {
          profile,
          clients,
          ...delta(before, after),
          ...latency(times),
          errors,
        };
        console.log(JSON.stringify(result));
        if (Object.keys(errors).length || result.requests !== clients)
          process.exitCode = 1;
      }
    }
    assert.equal(unexpected, 0);
    console.log(
      JSON.stringify({
        fixtureCalls,
        unexpected,
        elapsedMs: Math.round(performance.now() - start),
        peakRssKiB: process.resourceUsage().maxRSS,
      }),
    );
  },
  { bindings: { OWNER_EMAIL: owner }, transport },
);
