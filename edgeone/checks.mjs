import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fixture, app, fresh } from "./fixture.mjs";
import { schema, initialize, bootstrap } from "./schema.mjs";
import { databaseOrigin, database } from "./database.mjs";
import { registrySQL, resolveOwner, destination } from "./routing.mjs";
import { sealConfig, unlock } from "./vault.mjs";
import { onRequest as handler } from "./dist/deploy/edge-functions/api/[[default]].js";

test("DDL only, matching schema, cascade enabled, no reinitialization", async (t) => {
  const { client, root } = await fixture(t);
  const objects = schema();
  assert.deepEqual(
    ["table", "index", "trigger"].map(
      (k) => objects.filter((o) => o.type === k).length,
    ),
    [11, 9, 1],
  );
  const sql = readFileSync(
    new URL("./dist/bootstrap.sql", import.meta.url),
    "utf8",
  );
  assert.equal(sql, bootstrap(objects));
  const local = new DatabaseSync(":memory:");
  local.exec(sql);
  local.close();
  await assert.rejects(initialize(client), /not empty/);
  const db = root.DB;
  const stmt = db.prepare("INSERT INTO attempts VALUES(?,1,1)");
  await assert.rejects(db.batch([stmt.bind("one"), stmt.bind("one")]));
  assert.equal(
    await db.prepare("SELECT count(*) n FROM attempts").first("n"),
    0,
  );
  await assert.rejects(
    db.batch([database(client).prepare("SELECT 1")]),
    /Foreign/,
  );
  for (const d of ["01", "02", "03"])
    await db
      .prepare("INSERT INTO check_usage VALUES(?,0,0,0,'{}',0)")
      .bind("2026-01-" + d)
      .run();
  assert.equal(
    await db.prepare("SELECT count(*) n FROM check_usage").first("n"),
    2,
  );
});

test("private gate, origin, body limit, kill switch, offline providers and payment paths", async (t) => {
  const { call } = await fixture(t);
  const res = await call("health");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  assert(!res.headers.has("Access-Control-Allow-Origin"));
  assert.equal(
    (await call("health", { headers: { Origin: "https://other.invalid" } }))
      .status,
    403,
  );
  assert.equal(
    (await call("health", { headers: { "X-Mailora-Test": "" } })).status,
    403,
  );
  assert.equal(
    (await call("health", { vars: { MAILORA_SECONDARY_ENABLED: "false" } }))
      .status,
    404,
  );
  assert.equal(
    (await call("health", { vars: { SELF_SIGNUP: "true" } })).status,
    503,
  );
  assert.equal(
    (await call("login", { body: "a".repeat(1000001) })).status,
    413,
  );
  for (const path of [
    "../.env",
    "../bootstrap.sql",
    "../package.json",
    "google/callback",
    "google/send",
    "signin",
    "billing",
    "subscriptions",
  ])
    for (const body of [undefined, {}])
      assert.equal((await call(path, { body })).status, 404);
});

test("matching credentials only, logout invalidates, scheduler requires separate authorization", async (t) => {
  const { call, env } = await fixture(t);
  assert.equal(
    (await call("login", { body: { password: fresh() } })).status,
    401,
  );
  const login = await call("login", { body: { password: env.ADMIN_PASSWORD } });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie");
  assert(
    cookie.includes("HttpOnly") &&
      cookie.includes("Secure") &&
      !cookie.includes("Domain="),
  );
  const headers = { Cookie: cookie.split(";")[0] };
  assert((await (await call("session", { headers })).json()).admin);
  assert.equal((await call("logout", { headers, body: {} })).status, 200);
  assert.equal((await call("settings", { headers })).status, 401);
  assert.equal((await call("internal/sync", { body: {} })).status, 403);
  const schedule = () =>
    call("internal/sync", {
      body: {},
      headers: {
        Authorization: "Bearer " + env.SCHEDULE_TOKEN,
        "X-Mailora-Slot": "0",
      },
    });
  const statuses = await Promise.all([schedule(), schedule()]);
  assert.deepEqual(statuses.map((r) => r.status).sort(), [204, 409]);
});

test("two workspaces, revocation, foreign session and task replay", async (t) => {
  const { call, root, member } = await fixture(t);
  const other = await fixture(t);
  const a = await member(1),
    b = await member(2);
  assert.equal((await other.call("engine", a)).status, 401);
  assert.equal(
    (
      await call("engine", {
        headers: { ...a.headers, "X-Workspace": b.workspace.WORKSPACE },
      })
    ).status,
    401,
  );
  const headers = { ...a.headers, "Idempotency-Key": crypto.randomUUID() };
  const create = () =>
    call("engine", { headers, body: { kind: "task", title: "Local only" } });
  assert.equal((await create()).status, 200);
  assert.equal((await create()).status, 409);
  const count = async (u) =>
    (await (await call("engine", u)).json()).items.length;
  assert.equal(await count(a), 1);
  assert.equal(await count(b), 0);
  await app.changeAccess(root, a.workspace.WORKSPACE, false);
  assert.equal((await call("engine", a)).status, 401);
});

test("database failures do not retry, reveal errors or switch providers", async (t) => {
  const { call } = await fixture(t);
  let attempts = 0;
  const res = await call("health", {
    connect() {
      attempts++;
      throw Error("internal diagnostic");
    },
  });
  assert.equal(res.status, 503);
  assert.equal(await res.text(), "");
  assert.equal(attempts, 1);
  assert.equal((await call("health")).status, 200);
  for (const url of [
    "file:test",
    "libsql://primary.turso.io",
    "https://mailora-secondary-a.turso.io.invalid",
    "https://mailora-secondary-a.turso.io/?tls=0",
    "https://mailora-agent.pages.dev",
  ])
    assert.throws(() => databaseOrigin(url));
});

test("routing is sticky, private, fail-closed and reversible for new admissions", async (t) => {
  const { client, root, member } = await fixture(t);
  const key = fresh(),
    db = root.DB;
  await client.execute(registrySQL);
  const identity = (n) => ({
    sub: "subject-" + n,
    email: "fixture" + n + "@example.invalid",
    email_verified: true,
  });
  const route = (n, options = { assignNew: true }) =>
    resolveOwner(db, identity(n), key, options);
  const existing = await member(1);
  await app.changeAccess(root, existing.workspace.WORKSPACE, false);
  assert.equal(await route(1), "primary");
  let secondary = 0,
    example;
  for (let n = 2; n < 202; n++) {
    const owner = await route(n);
    if (owner === "secondary") {
      secondary++;
      example = n;
    }
    assert.equal(await route(n, {}), owner);
  }
  assert(secondary > 60 && secondary < 140);
  await assert.rejects(route(example, { rollback: true }), /paused/);
  assert.equal(await route(300, { rollback: true }), "primary");
  assert.throws(() =>
    destination("secondary", "https://test.edgeone.run", false),
  );
  assert.throws(() =>
    destination("secondary", "https://test.edgeone.run", true),
  );
  assert.equal(
    destination("secondary", "https://mailora-secondary.edgeone.dev", true),
    "https://mailora-secondary.edgeone.dev/",
  );
  await app.invite(root, identity(example).email);
  await assert.rejects(route(example), /ownership/);
  await assert.rejects(resolveOwner(db, {}, key));
});

test("built function uses only a pinned HTTPS libSQL transport, no secrets in static assets", async (t) => {
  const { env } = await fixture(t);
  const deploy = new URL("./dist/deploy/", import.meta.url);
  assert.deepEqual(readdirSync(new URL("public/", deploy)), ["index.html"]);
  assert(
    !readFileSync(new URL("public/index.html", deploy), "utf8").includes(
      "TOKEN",
    ),
  );
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (request, options) => {
    calls++;
    assert.equal(
      new URL(request).origin,
      "https://mailora-secondary-fixture.aws-ap-south-1.turso.io",
    );
    assert.equal(options.redirect, "manual");
    const { requests } = JSON.parse(options.body);
    return Response.json({
      results: requests.map(({ type }) => ({
        type: "ok",
        response:
          type === "close"
            ? { type }
            : {
                type,
                result: {
                  cols: [{ name: "n" }],
                  rows: [[{ type: "integer", value: "0" }]],
                  affected_row_count: 0,
                },
              },
      })),
    });
  });
  env.ORIGIN = "https://fixture.edgeone.dev";
  const sealed = await sealConfig(
    {
      ...env,
      TURSO_DATABASE_URL:
        "libsql://mailora-secondary-fixture.aws-ap-south-1.turso.io",
      TURSO_AUTH_TOKEN: fresh(),
    },
    "test",
  );
  const runtime = {
    ORIGIN: env.ORIGIN,
    MAILORA_SECONDARY_ENABLED: "true",
    TEST_CONFIG: sealed,
    GOOGLE_POLICY_REVIEWED: "false",
    SELF_SIGNUP: "false",
  };
  const response = await handler({
    env: runtime,
    request: new Request(env.ORIGIN + "/api/health", {
      headers: { "X-Mailora-Test": env.TEST_ACCESS_TOKEN },
    }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(calls, 1);
});

test("separate encrypted settings reject wrong capability, wrong origin and role swaps", async (t) => {
  const { env } = await fixture(t);
  env.ORIGIN = "https://fixture.edgeone.dev";
  const runtime = {
    ORIGIN: env.ORIGIN,
    MAILORA_SECONDARY_ENABLED: "true",
    TEST_CONFIG: await sealConfig(env, "test"),
    SCHEDULE_CONFIG: await sealConfig(env, "schedule"),
  };
  const req = new Request(env.ORIGIN + "/api/internal/sync", {
    headers: { Authorization: "Bearer " + env.SCHEDULE_TOKEN },
  });
  const scheduler = await unlock(req, runtime);
  assert(!scheduler.ADMIN_PASSWORD && !scheduler.TEST_ACCESS_TOKEN);
  assert.equal(
    await unlock(req, { ...runtime, ORIGIN: "https://other.invalid" }),
    null,
  );
  await assert.rejects(
    unlock(req, { ...runtime, SCHEDULE_CONFIG: runtime.TEST_CONFIG }),
  );
  const response = await handler({
    env: runtime,
    request: new Request(env.ORIGIN + "/api/health", {
      headers: { "X-Mailora-Test": fresh() },
    }),
  });
  assert.equal(response.status, 403);
});

test("HTTP transaction conditions stop after a failed statement and roll back", async (t) => {
  const { transport } = await import("./transport.mjs");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE scratch(id INTEGER PRIMARY KEY, data TEXT)");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    const [request, end] = JSON.parse(options.body).requests;
    assert.equal(end.type, "close");
    assert.equal(request.type, "batch");
    const step_results = [],
      step_errors = [];
    for (const { stmt, condition } of request.batch.steps) {
      let ok = !!step_results[condition?.step];
      if (condition?.type === "not") ok = !step_results[condition.cond.step];
      try {
        if (!condition || ok) {
          const values = (stmt.args || []).map((arg) =>
            arg.type === "integer" ? Number(arg.value) : arg.value,
          );
          const result = db.prepare(stmt.sql).run(...values);
          step_results.push({
            cols: [],
            rows: [],
            affected_row_count: result.changes,
          });
        } else step_results.push(null);
        step_errors.push(null);
      } catch {
        step_results.push(null);
        step_errors.push({ message: "invalid" });
      }
    }
    return Response.json({
      results: [
        { type: "ok", response: { result: { step_results, step_errors } } },
        { type: "ok" },
      ],
    });
  });
  const db2 = database(
    transport({
      TURSO_DATABASE_URL:
        "libsql://mailora-secondary-fixture.aws-ap-south-1.turso.io",
      TURSO_AUTH_TOKEN: fresh(),
    }),
  );
  const stmt = db2.prepare("INSERT INTO scratch VALUES(?,?)");
  await assert.rejects(
    db2.batch([
      stmt.bind(1, "first"),
      stmt.bind(1, "duplicate"),
      stmt.bind(2, "skipped"),
    ]),
  );
  assert.equal(db.prepare("SELECT count(*) n FROM scratch").get().n, 0);
  await db2.batch([stmt.bind(1, "first"), stmt.bind(2, "second")]);
  assert.equal(db.prepare("SELECT count(*) n FROM scratch").get().n, 2);
  assert.equal(calls, 2);
});

test("no-content responses discard empty provider streams", async () => {
  const { secure } = await import("./headers.mjs");
  const response = secure({
    status: 204,
    headers: { "X-Mailora-More": "1" },
    body: new ReadableStream(),
  });
  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(response.headers.get("X-Mailora-More"), "1");
});
