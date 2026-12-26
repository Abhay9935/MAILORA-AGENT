import { Hono } from "hono";
import { z } from "zod";
import { get, put, list, del, type Env, type ContextEnv } from "./shared";
import type { Item } from "./enginePolicy";
const app = new Hono<ContextEnv>();
export default app;
const schedule = z.object({
  zone: z
    .string()
    .max(80)
    .refine((s) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: s });
        return true;
      } catch {
        return false;
      }
    }),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
app.get("/briefing", async (c) =>
  c.json({
    schedule: await get(c.env, "google", "briefing"),
    latest: await get(c.env, "google", "digest"),
  }),
);
app.post("/briefing", async (c) => {
  const value = schedule
    .nullable()
    .parse((await c.req.json<{ schedule: unknown }>()).schedule);
  if (value) await put(c.env, "google", "briefing", value);
  else await del(c.env, "google", "briefing");
  await del(c.env, "google", "digest");
  return c.json({ ok: true });
});
export async function briefing(env: Env, now = Date.now()) {
  const plan = await get<z.infer<typeof schedule>>(env, "google", "briefing");
  if (!plan) return;
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: plan.zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const day = stamp.slice(0, 10);
  if (
    stamp.slice(-5) < plan.time ||
    (await get(env, "google", "digest"))?.day === day
  )
    return;
  const recent = await list(env, "messages", 30);
  const items = await list<Item>(env, "items", 100);
  const unread = recent.filter(
    (m) => m.labels?.includes("INBOX") && m.labels.includes("UNREAD"),
  );
  const tasks = items
    .filter(
      (i) =>
        i.kind === "task" &&
        i.state === "active" &&
        i.due &&
        i.due <= now + 86400000,
    )
    .sort((a, b) => a.due! - b.due!)
    .slice(0, 5);
  if (
    JSON.stringify(await get(env, "google", "briefing")) !==
    JSON.stringify(plan)
  )
    return;
  await put(env, "google", "digest", {
    day,
    at: now,
    unread: unread.length,
    subjects: unread.slice(0, 3).map((m) => m.subject.slice(0, 160)),
    tasks: tasks.map((i) => i.title),
    taskIds: tasks.map((i) => i.id),
    sources: unread.slice(0, 3).map((m) => m.id),
  });
}
type Habit = { sender: string; ids: string[]; preference?: "higher" | "lower" };
export async function readPriority(env: Env) {
  const habits = await get<Habit[]>(env, "google", "priority");
  return {
    enabled: !!habits,
    senders:
      habits?.map((h) => ({
        sender: h.sender,
        count: h.ids.length,
        preference: h.preference,
      })) || [],
  };
}
app.get("/priority", async (c) => c.json(await readPriority(c.env)));
app.post("/priority", async (c) => {
  const action = z
    .discriminatedUnion("action", [
      z.object({
        action: z.literal("correct"),
        id: z.string().min(1).max(1024),
        preference: z.enum(["higher", "lower", "auto"]),
      }),
      z.object({ action: z.literal("open"), id: z.string().max(1024) }),
      z.object({ action: z.enum(["enable", "disable", "reset"]) }),
    ])
    .parse(await c.req.json());
  if (action.action === "disable") await del(c.env, "google", "priority");
  else if (action.action === "open" || action.action === "correct") {
    const habits = await get<Habit[]>(c.env, "google", "priority");
    const message = await get(c.env, "messages", action.id);
    const sender = message?.from?.trim().toLowerCase();
    if (
      !habits ||
      !sender ||
      sender.length > 512 ||
      !message.labels.includes("INBOX")
    )
      return c.json({ ok: false });
    const item: Habit = habits.find((h) => h.sender === sender) || {
      sender,
      ids: [],
    };
    if (action.action === "correct") {
      item.preference =
        action.preference === "auto" ? undefined : action.preference;
    } else {
      if (item.ids.includes(action.id) || item.ids.length >= 20)
        return c.json({ ok: true });
      item.ids.push(action.id);
    }
    await put(
      c.env,
      "google",
      "priority",
      [item, ...habits.filter((h) => h.sender !== sender)]
        .sort((a, b) => Number(!!b.preference) - Number(!!a.preference))
        .slice(0, 40),
    );
  } else await put(c.env, "google", "priority", []);
  return c.json({ ok: true });
});

app.post("/research", async (c) => {
  const { query } = z
    .object({
      query: z
        .string()
        .trim()
        .min(2)
        .max(140)
        .regex(/^[\p{L}\p{N} ,'’()-]+$/u),
      approved: z.literal(true),
    })
    .parse(await c.req.json());
  const params = new URLSearchParams({
    "query.title": query,
    rows: "5",
    select: "title,DOI,published,publisher,abstract",
  });
  const res = await fetch("https://api.crossref.org/works?" + params, {
    redirect: "manual",
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok)
    return c.json({ error: "Research is unavailable. Try again later." }, 502);
  const response = z
    .object({
      message: z.object({
        items: z.array(
          z.object({
            title: z.array(z.string()).optional(),
            DOI: z.string(),
            publisher: z.string().optional(),
            abstract: z.string().optional(),
            published: z
              .object({ "date-parts": z.array(z.array(z.number())) })
              .optional(),
          }),
        ),
      }),
    })
    .parse(await res.json());
  return c.json(
    response.message.items
      .filter((x) => x.title?.length && /^10\.\d+\//.test(x.DOI))
      .map((x) => ({
        title: x.title![0].slice(0, 300),
        publisher: x.publisher || "Unknown publisher",
        year: x.published?.["date-parts"][0]?.[0],
        url:
          "https://doi.org/" +
          x.DOI.split("/").map(encodeURIComponent).join("/"),
        abstract: x.abstract
          ?.slice(0, 2500)
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 500),
      })),
  );
});
