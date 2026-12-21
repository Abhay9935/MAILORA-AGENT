// Offline scheduler integration exercise. No browser, provider credentials or live D1.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { get, put, list } from "../apps/api/shared.ts";
import { services } from "../apps/api/schedule.ts";

const cycles = Number(process.argv[2] ?? 8);
const interval = Number(process.argv[3] ?? 0);
assert(Number.isSafeInteger(cycles) && cycles >= 4);
assert(Number.isSafeInteger(interval) && interval >= 0 && interval <= 180000);
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const crons = config.triggers.crons;
const bindings = {
  ORIGIN: "https://mailos.invalid",
  ADMIN_PASSWORD: randomBytes(20).toString("hex"),
  KEY: randomBytes(32).toString("base64"),
};
// Bundle in memory. This private test entrypoint drives the real handler with
// the production cron strings and waits for accounting to finish after each run.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
    import app from "./${config.main}";
    export default {
      async fetch(req,env,ctx) {
        const url = new URL(req.url);
        if(url.pathname !== "/scheduled") return app.fetch(req,env,ctx);
        const pending = [];
        await app.scheduled({cron:url.searchParams.get("cron")},env,{waitUntil:p=>pending.push(p)});
        await Promise.all(pending);
        return new Response("ok");
      }
    }`,
  },
  bundle: true,
  format: "esm",
  write: false,
});
const dir = mkdtempSync(join(tmpdir(), "mailos-scheduler-"));
let attempts = 0;
function boot() {
  return new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      cf: false,
      script: bundle.outputFiles[0].text,
      compatibilityDate: config.compatibility_date,
      d1Databases: ["DB"],
      resourcePersistencePath: dir,
      bindings,
      outboundService: () => {
        attempts++;
        throw new Error("Unexpected outbound operation");
      },
    }),
  );
}
let mf = boot();
const start = Date.now();
try {
  const env = { ...bindings, DB: await mf.getD1Database("DB") };
  const migrations = config.d1_databases[0].migrations_dir;
  for (const file of readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = readFileSync(join(migrations, file), "utf8");
    await env.DB.batch(
      unstable_splitSqlQuery(sql).map((s) => env.DB.prepare(s)),
    );
  }
  let cookie = "";
  async function request(path, body) {
    const res = await mf.dispatchFetch(bindings.ORIGIN + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: bindings.ORIGIN,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 200, path);
    if (path === "/api/login")
      cookie = res.headers.get("Set-Cookie").split(";")[0];
    return res.json();
  }
  await request("/api/login", { password: bindings.ADMIN_PASSWORD });
  await request("/api/settings", {
    mode: "Assisted",
    cloudAI: false,
    dailyAI: 0,
  });
  await request("/api/brief", { enabled: true, time: "00:00", zone: "UTC" });
  const workflow = await request("/api/engine", {
    kind: "workflow",
    title: "Study group",
    detail: "Confirm attendance",
    due: 1,
  });
  await request("/api/logout", {});
  assert.equal((await request("/api/session")).authenticated, false);
  assert.equal((await list(env, "session")).length, 0);
  const fixture = {
    id: "lesson",
    from: "professor@example.org",
    subject: "Assignment deadline",
    body: "Due tomorrow",
    labels: ["INBOX"],
    date: start,
  };
  await put(env, "messages", fixture.id, fixture);
  // Simulate an interrupted triage job, expired AI lease and ambiguous provider dispatch.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO engine_jobs(id,owner,kind,priority,due,state,attempts,created,updated) VALUES('mail-lesson','local','triage',5,1,'running',1,1,1),('send-test','local','send',5,1,'sending',1,1,1)",
    ),
    env.DB.prepare(
      "INSERT INTO ai_job(id,payload,state,at,attempts) VALUES('expired','unused','running',?,3)",
    ).bind(start),
  ]);
  const state = (id) =>
    env.DB.prepare("SELECT state FROM engine_jobs WHERE id=?")
      .bind(id)
      .first("state");
  const main = await get(env, "settings", "main");
  // Activate resource guard without incurring actual provider usage.
  for (let i = 0; i < cycles; i++) {
    if (i === 0) await put(env, "settings", "main", { ...main, paused: true });
    if (i === 1) {
      await put(env, "settings", "main", main);
      await env.DB.prepare("UPDATE usage_daily SET reads=3500000").run();
    }
    if (i === 2) {
      await env.DB.prepare("UPDATE usage_daily SET reads=0").run();
      // Transient storage failure in one lane should not block the others.
      await env.DB.prepare(
        "ALTER TABLE engine_jobs RENAME TO interrupted",
      ).run();
    }
    if (i === 3) {
      await env.DB.prepare(
        "ALTER TABLE interrupted RENAME TO engine_jobs",
      ).run();
      await mf.dispose();
      mf = boot();
      env.DB = await mf.getD1Database("DB");
    }
    for (const cron of crons) {
      const response = await mf.dispatchFetch(
        bindings.ORIGIN + "/scheduled?cron=" + encodeURIComponent(cron),
      );
      assert.equal(await response.text(), "ok");
      const summary = await get(env, "system", "cron");
      const failed = [];
      for (const name of services(cron)) {
        const desired =
          name === "maintenance"
            ? "ok"
            : i === 0
              ? "paused"
              : i === 1
                ? "deferred"
                : i === 2 && ["engine", "delivery", "brief"].includes(name)
                  ? "failed"
                  : "ok";
        if (desired === "failed") failed.push(name);
        const service = await get(env, "service", name);
        assert.equal(service.state, desired, `cycle ${i} ${name}`);
        assert.equal(service.at, summary.at);
      }
      assert.deepEqual(summary.failed, failed);
      if (interval) await delay(interval);
    }
    assert.equal(
      await env.DB.prepare("SELECT state FROM ai_job WHERE id='expired'").first(
        "state",
      ),
      "failed",
    );
    if (i < 2) {
      assert.equal(await state("mail-lesson"), "running");
      assert.equal(await state("send-test"), "sending");
      assert.equal(await get(env, "brief", "latest"), null);
    } else if (i >= 3) {
      // Repeatedly re-import the same provider ID and ensure it stays idempotent.
      await put(env, "messages", fixture.id, fixture);
      assert.equal(await state("mail-lesson"), "done");
      assert.equal(await state("send-test"), "uncertain");
      const items = await list(env, "items");
      assert.equal(items.filter((t) => t.source === "lesson").length, 1);
      assert.equal(items.find((t) => t.id === workflow.id)?.state, "completed");
      assert.equal(
        items.filter((t) => t.title === "Confirm attendance").length,
        1,
      );
      assert((await get(env, "brief", "latest")).at >= start);
    }
  }
  const totals = await env.DB.prepare(
    "SELECT sum(runs) runs,sum(writes) writes,max(bytes) bytes FROM usage_daily",
  ).first();
  assert.equal(totals.runs, cycles * crons.length);
  assert.equal(attempts, 0);
  console.log(
    JSON.stringify({
      cycles,
      intervalMs: interval,
      elapsedMs: Date.now() - start,
      outboundAttempts: attempts,
      ...totals,
    }),
  );
} finally {
  await mf.dispose();
  rmSync(dir, { recursive: true, force: true });
}
