import { directoryEndpoint } from "./routing";
import { hook, deliver, configuredWatch } from "./watch";
import { sync } from "./google";
import { meter } from "./budget";
import { backgroundSlots, usage } from "./budget";
import { nextWorkspace, moreDue } from "./workspaces";
import api from "./index";
import { get, type Env } from "./shared";

// Pages serves the static site and the API on the same production origin.
export default {
  async fetch(
    request: Request,
    env: Env & { ASSETS: Fetcher },
    ctx: ExecutionContext,
  ) {
    const url = new URL(request.url);
    if (url.origin !== env.ORIGIN)
      return new Response("Not found", { status: 404 });
    if (
      ["/api/internal/ready", "/api/internal/ownership"].includes(url.pathname)
    ) {
      try {
        return await directoryEndpoint(request, env);
      } catch {
        return new Response(null, {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        });
      }
    }
    if (url.pathname === hook) {
      if (!configuredWatch(env)) return new Response(null, { status: 404 });
      const m = meter(env);
      try {
        return await deliver(m.env, request, (e) => sync(e, false, true));
      } finally {
        ctx.waitUntil(m.record(false));
      }
    }
    // Serve the exact Search Console URL without Pages' .html redirect.
    if (
      url.pathname === "/googlebe92de866fd88736.html" &&
      (request.method === "GET" || request.method === "HEAD")
    )
      return new Response(
        request.method === "HEAD"
          ? null
          : "google-site-verification: googlebe92de866fd88736.html",
        { headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    if (url.pathname === "/api/internal/sync") {
      if (
        request.method !== "POST" ||
        !env.SCHEDULE_TOKEN ||
        request.headers.get("Authorization") !== "Bearer " + env.SCHEDULE_TOKEN
      )
        return new Response(null, { status: 403 });
      const now = Date.now();
      if (request.headers.get("X-Mailora-Slot") === "0")
        await env.DB.prepare("DELETE FROM member_sessions WHERE expires<=?")
          .bind(now)
          .run();
      const budget = await usage(env);
      const slot = Number(request.headers.get("X-Mailora-Slot") || 0);
      const maxSlots = backgroundSlots(budget.counters);
      if (budget.defer || slot >= maxSlots)
        return new Response(null, { status: 204 });
      // Reserve the first slot for due admin work even during a sustained backlog.
      const adminDue =
        now - ((await get(env, "system", "cron"))?.at || 0) >= 15 * 60000;
      const workspace =
        adminDue && request.headers.get("X-Mailora-Slot") === "0"
          ? null
          : await nextWorkspace(env, now);
      if (workspace)
        await api.scheduled(
          { scheduledTime: now } as ScheduledController,
          workspace,
          ctx,
        );
      else if (adminDue)
        await api.scheduled(
          { scheduledTime: now } as ScheduledController,
          env,
          ctx,
        );
      return new Response(null, {
        status: 204,
        headers:
          slot + 1 < maxSlots &&
          (workspace || adminDue) &&
          (await moreDue(env, now))
            ? { "X-Mailora-More": "1" }
            : {},
      });
    }
    if (url.pathname.startsWith("/api/")) return api.fetch(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
