// Offline scheduler integration exercise. No browser, provider credentials or live D1.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";

export async function runWorker(test, options = {}) {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  const crons = config.triggers.crons;
  const bindings = {
    ORIGIN: "https://mailos.invalid",
    ADMIN_PASSWORD: randomBytes(20).toString("hex"),
    ...options.bindings,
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
        compatibilityFlags: config.compatibility_flags,
        d1Databases: ["DB"],
        resourcePersistencePath: dir,
        bindings,
        outboundService:
          options.transport ??
          (() => {
            attempts++;
            throw new Error("Unexpected outbound operation");
          }),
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
    async function request(path, body, status = 200) {
      const res = await mf.dispatchFetch(bindings.ORIGIN + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: bindings.ORIGIN,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(res.status, status, path);
      if (path === "/api/login")
        cookie = res.headers.get("Set-Cookie").split(";")[0];
      return res.json();
    }

    async function schedule(cron) {
      const response = await mf.dispatchFetch(
        bindings.ORIGIN + "/scheduled?cron=" + encodeURIComponent(cron),
      );
      assert.equal(await response.text(), "ok");
    }
    async function restart() {
      await mf.dispose();
      mf = boot();
      env.DB = await mf.getD1Database("DB");
    }
    await test({
      outboundAttempts: () => attempts,
      dispatchFetch: (path, options) =>
        mf.dispatchFetch(bindings.ORIGIN + path, options),
      bindings,
      start,
      env,
      request,
      schedule,
      restart,
      crons,
    });
    assert.equal(attempts, 0);
  } finally {
    await mf.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}
