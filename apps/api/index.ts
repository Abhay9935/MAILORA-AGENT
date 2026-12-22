import personal from "./integrations/personal";
import integrations from "./integrations";
import documents from "./documents";
import relationships from "./relationships";
import away from "./away";
import routine, { briefing } from "./routine";
import cleanup, { dailyCleanup } from "./cleanup";
import push from "./push";
import modes from "./modes";
import snooze from "./snooze";
import { meter, usage } from "./budget";
import app from "./core";
import google, { sync } from "./google";
import ai, { cleanupAI, learnStyle } from "./ai";
import engine, { tick } from "./engine";
import { put, get, type Env } from "./shared";
app.route("/api", relationships);
app.route("/api", documents);
app.route("/api", integrations);
app.route("/api", personal);
app.route("/api", away);
app.route("/api", routine);
app.route("/api", cleanup);
app.route("/api", google);
app.route("/api", push);
app.route("/api", ai);
app.route("/api", engine);
app.route("/api", modes);
app.route("/api", snooze);
app.notFound((c) => c.json({ error: "Unknown endpoint" }, 404));
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const m = meter(env);
    try {
      return await app.fetch(request, m.env, ctx);
    } finally {
      ctx.waitUntil(m.record(false));
    }
  },
  async scheduled(
    _event: ScheduledController,
    raw: Env,
    ctx: ExecutionContext,
  ) {
    const m = meter(raw);
    const env = m.env;
    try {
      const at = Date.now();
      const failed: string[] = [];
      const { defer } = await usage(env);
      if (!defer && !(await get(env, "settings", "main"))?.paused) {
        for (const [name, run] of [
          ["sync", sync],
          ["engine", tick],
          ["cleanup", dailyCleanup],
          ["style", learnStyle],
          ["briefing", (env: Env) => briefing(env)],
        ] as const) {
          try {
            await run(env);
          } catch {
            failed.push(name);
          }
        }
      }
      await cleanupAI(env);
      await put(env, "system", "cron", { at, failed, defer });
      await env.DB.batch([
        env.DB.prepare("DELETE FROM attempts WHERE expires<?").bind(at),
        env.DB.prepare(
          "DELETE FROM records WHERE (bucket IN ('session','providerGrants','providerPending') AND at<?) OR (bucket IN ('audit','events') AND at<?)",
        ).bind(at - 43200000, at - 90 * 86400000),
      ]);
    } finally {
      ctx.waitUntil(m.record(true));
    }
  },
};
