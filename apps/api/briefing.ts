import { Hono } from "hono";
import { z } from "zod";
import { list, get, put, audit, type Env, type ContextEnv } from "./shared";
import type { Item, Event } from "./enginePolicy";
const app = new Hono<ContextEnv>();
export default app;
const defaults = { enabled: false, time: "08:00", zone: "Asia/Kolkata" };
const config = z.strictObject({
  enabled: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  zone: z
    .string()
    .max(80)
    .refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return !!v;
      } catch {
        return false;
      }
    }),
});
export function localClock(now: number, zone: string) {
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const [day, time] = formatter.format(now).split(" ");
  return { day, time };
}
export async function report(env: Env, zone: string, at = Date.now()) {
  const { day } = localClock(at, zone);
  const [items, events] = await Promise.all([
    list<Item>(env, "items", 200),
    list<Event>(env, "events", 200),
  ]);
  const inbox = events.filter(
    (e) => e.agent === "Inbox" && localClock(e.at, zone).day === day,
  );
  const current = items.filter((i) => ["active", "review"].includes(i.state));
  const due = current.filter((i) => i.due).sort((a, b) => a.due! - b.due!);
  const count = (kind: string) => current.filter((i) => i.kind === kind).length;
  const counts = {
    processed: inbox.length,
    automatic: inbox.filter((i) => i.result === "active").length,
    decisions: current.filter((i) => i.state === "review").length,
    tasks: count("task"),
    commitments: count("commitment"),
    opportunities: count("opportunity"),
    overdue: due.filter((i) => i.due! < at).length,
    failures:
      (await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM engine_jobs WHERE state IN ('failed','uncertain')",
      ).first<number>("n")) ?? 0,
  };
  const highlights = [
    ...current.filter((i) => i.vip && i.state === "review"),
    ...due,
    ...current.filter((i) => i.state === "review"),
  ];
  const top = [...new Map(highlights.map((i) => [i.id, i])).values()]
    .slice(0, 6)
    .map(({ title, due, source, kind }) => ({ title, due, source, kind }));
  return { day, zone, at, top, counts };
}
export type Brief = Awaited<ReturnType<typeof report>>;
export async function publishBrief(env: Env, now = Date.now()) {
  const schedule = await get<typeof defaults>(env, "settings", "brief");
  if (!schedule?.enabled) return;
  const { day, time } = localClock(now, schedule.zone);
  if (time < schedule.time) return;
  const last = await get<Brief>(env, "brief", "latest");
  if (last?.day === day && last.zone === schedule.zone) return;
  const latest = await report(env, schedule.zone, now);
  if (!(await get(env, "settings", "main"))?.paused)
    await put(env, "brief", "latest", latest);
}
app.get("/brief", async (c) =>
  c.json({
    schedule: (await get(c.env, "settings", "brief")) || defaults,
    latest: await get(c.env, "brief", "latest"),
  }),
);
app.post("/brief", async (c) => {
  const schedule = config.parse(await c.req.json());
  await put(c.env, "settings", "brief", schedule);
  await audit(
    c.env,
    "Daily briefing",
    schedule.enabled ? "Scheduled" : "Disabled",
  );
  return c.json({ ok: true });
});
app.get("/brief/now", async (c) =>
  c.json(
    await report(
      c.env,
      (await get(c.env, "settings", "brief"))?.zone || defaults.zone,
    ),
  ),
);
