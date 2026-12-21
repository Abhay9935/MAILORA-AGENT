import app from "./core";
import google, { sync } from "./google";
import ai, { cleanupAI } from "./ai";
import engine, { tick } from "./engine";
import { put, get, type Env } from "./shared";
app.route("/api", google);
app.route("/api", ai);
app.route("/api", engine);
app.notFound((c) => c.json({ error: "Unknown endpoint" }, 404));
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env) {
    const at = Date.now();
    const failed: string[] = [];
    if (!(await get(env, "settings", "main"))?.paused) {
      for (const [name, run] of [
        ["sync", sync],
        ["engine", tick],
      ] as const) {
        try {
          await run(env);
        } catch {
          failed.push(name);
        }
      }
    }
    await cleanupAI(env);
    await put(env, "system", "cron", { at, failed });
    await env.DB.batch([
      env.DB.prepare("DELETE FROM attempts WHERE expires<?").bind(at),
      env.DB.prepare(
        "DELETE FROM records WHERE (bucket='session' AND at<?) OR (bucket IN ('audit','events') AND at<?)",
      ).bind(at - 43200000, at - 90 * 86400000),
    ]);
  },
};
