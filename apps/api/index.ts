import ownerExport from "./ownerExport";
import offline from "./offline";
import push, { dispatchPush } from "./push";
import { services, type Service } from "./schedule";
import { flushOutbox } from "./engineSend";
import briefing, { publishBrief } from "./briefing";
import accounts from "./accounts";
import connectors from "./connectors";
import journeys, { advance } from "./journeys";
import subscriptions, { archiveSubscriptions } from "./subscriptions";
import people from "./people";
import modes from "./modes";
import snooze from "./snooze";
import { meter, usage } from "./budget";
import app from "./core";
import google, { sync } from "./google";
import ai, { cleanupAI } from "./ai";
import engine, { tick } from "./engine";
import { put, get, type Env } from "./shared";
app.route("/api", google);
app.route("/api", ai);
app.route("/api", engine);
app.route("/api", modes);
app.route("/api", briefing);
app.route("/api", people);
app.route("/api", accounts);
app.route("/api", connectors);
app.route("/api", journeys);
app.route("/api", subscriptions);
app.route("/api", snooze);
app.route("/api", offline);
app.route("/api", ownerExport);
app.route("/api", push);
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
      const { defer } = await usage(env);
      const paused = !!(await get(env, "settings", "main"))?.paused;
      const actions: Record<Service, (env: Env) => Promise<unknown>> = {
        sync,
        engine: (env) => tick(env, false),
        delivery: flushOutbox,
        journeys: advance,
        subscriptions: archiveSubscriptions,
        brief: publishBrief,
        maintenance: async (env) => {
          await cleanupAI(env);

          await env.DB.batch([
            env.DB.prepare(
              "DELETE FROM records WHERE bucket='accountAuth' AND at<?",
            ).bind(at - 600000),
            env.DB.prepare("DELETE FROM attempts WHERE expires<?").bind(at),
            env.DB.prepare(
              "DELETE FROM records WHERE (bucket='session' AND at<?) OR (bucket IN ('audit','events') AND at<?)",
            ).bind(at - 43200000, at - 90 * 86400000),
          ]);
        },
      };
      const failed: (Service | "push")[] = [];
      for (const name of services(_event.cron)) {
        let state = "ok";
        if (name !== "maintenance" && (defer || paused))
          state = paused ? "paused" : "deferred";
        else
          try {
            await actions[name](env);
          } catch {
            state = "failed";
            failed.push(name);
          }
        await put(env, "service", name, { name, at, state });
      }
      if (!paused && !defer && services(_event.cron).includes("journeys")) {
        try {
          await dispatchPush(env, at);
        } catch {
          failed.push("push");
        }
      }
      await put(env, "system", "cron", { at, failed, defer });
    } finally {
      ctx.waitUntil(m.record(true));
    }
  },
};
