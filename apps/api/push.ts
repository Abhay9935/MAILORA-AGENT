import {
  buildPushPayload,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import { Hono } from "hono";
import { z } from "zod";
import {
  type ContextEnv,
  type Env,
  del,
  get,
  list,
  open,
  seal,
} from "./shared";
import { localClock } from "./briefing";
import { type Profile, prioritize, preset } from "./modes";
import { auth, request } from "./google";
import type { Item } from "./enginePolicy";
import type { Journey } from "./journeysPolicy";

const bucket = "push";
const app = new Hono<ContextEnv>();
export default app;

// Push subscriptions are user input, not arbitrary URLs for the Worker to fetch.
export const endpoint = z
  .string()
  .max(2048)
  .refine((s) =>
    /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm\/send|wp)\/[\w:-]+|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/[\w-]+|web\.push\.apple\.com\/[\w-]+|[\w-]+\.notify\.windows\.com\/w\/\?token=[\w%+=/-]+)$/.test(
      s,
    ),
  );
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const category = z.enum([
  "urgent",
  "business",
  "deadline",
  "approval",
  "meeting",
  "failure",
  "brief",
]);
type Category = z.infer<typeof category>;
const preferences = z.strictObject({
  categories: z.array(category).min(1).max(7),
  zone: z
    .string()
    .max(80)
    .refine((zone) => {
      try {
        localClock(Date.now(), zone);
        return true;
      } catch {
        return false;
      }
    }),
  quiet: z
    .strictObject({ start: time, end: time })
    .refine((q) => q.start !== q.end)
    .nullable(),
  previews: z.boolean(),
});
type Preferences = z.infer<typeof preferences>;
type Device = {
  publicKey?: string;
  preferences: Preferences;
  subscription: PushSubscription;
  cursor: number;
  meetings: number[];
};
const registration = z.strictObject({
  applicationServerKey: z.string().max(87).optional(),
  preferences,
  subscription: z.object({
    endpoint,
    expirationTime: z.number().nullable().default(null),
    keys: z.object({
      auth: z.string().regex(/^[\w-]{22}$/),
      p256dh: z.string().regex(/^B[\w-]{86}$/),
    }),
  }),
});

function vapid(env: Env) {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  } = env;
  if (
    publicKey &&
    /^B[\w-]{86}$/.test(publicKey) &&
    privateKey &&
    /^[\w-]{43}$/.test(privateKey) &&
    subject &&
    /^(mailto:|https:\/\/)\S+$/.test(subject)
  )
    return { publicKey, privateKey, subject };
}

async function deviceId(url: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(url),
  );
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

app.get("/push", (c) => c.json({ publicKey: vapid(c.env)?.publicKey ?? null }));
app.post("/push/reset", async (c) => {
  z.strictObject({ confirm: z.literal("DISABLE_ALL") }).parse(
    await c.req.json(),
  );
  await c.env.DB.prepare("DELETE FROM records WHERE bucket='push'").run();
  return c.json({ ok: true });
});
app.post("/push/status", async (c) => {
  const { endpoint: url } = z
    .strictObject({ endpoint })
    .parse(await c.req.json());
  const current = await get<Device>(c.env, bucket, await deviceId(url));
  return c.json({ preferences: current?.preferences ?? null });
});
app.post("/push/remove", async (c) => {
  const { endpoint: url } = z
    .strictObject({ endpoint })
    .parse(await c.req.json());
  await del(c.env, bucket, await deviceId(url));
  return c.json({ ok: true });
});
app.post("/push", async (c) => {
  const { applicationServerKey, ...data } = registration.parse(
    await c.req.json(),
  );
  const keys = vapid(c.env);
  if (!keys) return c.json({ error: "Configure Web Push first." }, 503);
  if (
    applicationServerKey !== undefined &&
    applicationServerKey !== keys.publicKey
  )
    return c.json({ error: "Server key changed. Reload and renew push." }, 409);
  if (
    data.subscription.expirationTime !== null &&
    data.subscription.expirationTime <= Date.now()
  )
    return c.json({ error: "Renew your expired subscription." }, 400);
  // Validate the subscription's curve point and signing key without sending.
  try {
    await buildPushPayload(
      { data: { category: "private" } },
      data.subscription,
      keys,
    );
  } catch {
    return c.json({ error: "Check the Web Push keys and subscription." }, 400);
  }
  const id = await deviceId(data.subscription.endpoint);
  const cursor = Date.now();
  const value = await seal(c.env, bucket, id, {
    ...data,
    publicKey: keys.publicKey,
    cursor,
    meetings: [],
  });
  const result = await c.env.DB.prepare(
    "INSERT OR REPLACE INTO records SELECT 'push',?,?,? WHERE (SELECT COUNT(*) FROM records WHERE bucket='push' AND id<>?)<3",
  )
    .bind(id, value, cursor, id)
    .run();
  if (!result.meta.changes)
    return c.json({ error: "Remove another device first (limit 3)." }, 409);
  return c.json({ ok: true });
});

export function isQuiet({ quiet, zone }: Preferences, now: number) {
  if (!quiet) return false;
  const { time } = localClock(now, zone);
  return quiet.start < quiet.end
    ? time >= quiet.start && time < quiet.end
    : time >= quiet.start || time < quiet.end;
}

const day = 86400000;
type Signals = {
  items: Item[];
  journeys: Journey[];
  brief: number;
  failure: number;
  meetings: number[];
};
export function pending(device: Device, signals: Signals, now: number) {
  const since = Math.max(device.cursor, now - day);
  const result = new Set<Category>();
  const fresh = (at: number) => at > since && at <= now;
  if (fresh(signals.failure)) result.add("failure");
  if (fresh(signals.brief)) result.add("brief");
  if (signals.meetings.some((t) => t > now && !device.meetings.includes(t)))
    result.add("meeting");
  for (const j of signals.journeys) {
    if (!fresh(j.history.at(-1)?.at ?? 0)) continue;
    if (j.state === "review") result.add("approval");
    if (j.state === "escalated") result.add("failure");
  }
  for (const item of signals.items) {
    if (item.state !== "active" && item.state !== "review") continue;
    if (
      item.due &&
      item.due > now &&
      fresh(Math.max(item.created, item.due - day))
    )
      result.add("deadline");
    if (!fresh(item.created)) continue;
    if (item.state === "review") result.add("approval");
    if (!item.source) continue;
    if (item.vip || /\b(urgent|emergency|asap)\b/i.test(item.title))
      result.add("urgent");
    if (
      item.kind === "opportunity" &&
      /\b(business|inquir(?:y|ies)|client|collaborat(?:e|ion))\b/i.test(
        item.title,
      )
    )
      result.add("business");
  }
  return [...result].filter((c) => device.preferences.categories.includes(c));
}

// Request only upcoming start times, and only with separate Calendar consent.
async function upcoming(env: Env, now: number): Promise<number[]> {
  if (!(await get(env, "google", "grant"))?.scopes.includes("calendar"))
    return [];
  const query = new URLSearchParams({
    timeMin: new Date(now).toISOString(),
    timeMax: new Date(now + 1800000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "50",
    fields: "items(start/dateTime)",
  });
  const g = await auth(env, "calendar");
  const data = await request(
    g.token,
    "https://www.googleapis.com/calendar/v3/calendars/primary/events?" + query,
  );
  return (data.items ?? [])
    .map((event: { start?: { dateTime?: string } }) =>
      Date.parse(event.start?.dateTime ?? ""),
    )
    .filter((t: number) => t > now);
}

export async function dispatchPush(env: Env, now: number) {
  const keys = vapid(env);
  if (!keys) return;
  const { results } = await env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket='push' LIMIT 3",
  ).all<{ id: string; value: string }>();
  if (!results.length) return;
  const mode =
    (await get<Profile["name"]>(env, "modes", "active")) ?? "Personal";
  if (
    prioritize(
      (await get<Profile>(env, "modes", mode)) ?? preset(mode),
      [],
      now,
    ).quiet
  )
    return;
  const devices: { id: string; value: string; device: Device }[] = [];
  for (const row of results) {
    const device = await open<Device>(env, bucket, row.id, row.value);
    const expiry = device.subscription.expirationTime;
    if (
      (expiry !== null && expiry <= now) ||
      (device.publicKey && device.publicKey !== keys.publicKey)
    ) {
      await env.DB.prepare(
        "DELETE FROM records WHERE bucket='push' AND id=? AND value=?",
      )
        .bind(row.id, row.value)
        .run();
      continue;
    }
    if (!isQuiet(device.preferences, now) && now > device.cursor)
      devices.push({ ...row, device });
  }
  if (!devices.length) return;
  const enabled = (category: Category) =>
    devices.some(({ device }) =>
      device.preferences.categories.includes(category),
    );
  let failed = false;
  let calendarUnavailable = false;
  const signals: Signals = {
    items:
      enabled("approval") ||
      enabled("deadline") ||
      enabled("urgent") ||
      enabled("business")
        ? await list<Item>(env, "items", 200)
        : [],
    journeys:
      enabled("approval") || enabled("failure")
        ? await list<Journey>(env, "journeys", 50)
        : [],
    brief: enabled("brief")
      ? ((await get(env, "brief", "latest"))?.at ?? 0)
      : 0,
    failure: enabled("failure")
      ? ((await env.DB.prepare(
          "SELECT max(updated) AS at FROM engine_jobs WHERE state IN ('failed','uncertain')",
        ).first<number>("at")) ?? 0)
      : 0,
    meetings: enabled("meeting")
      ? await upcoming(env, now).catch(() => {
          calendarUnavailable = true;
          return [];
        })
      : [],
  };
  if (enabled("failure")) {
    for (const service of await list<{ state: string; at: number }>(
      env,
      "service",
      10,
    )) {
      if (service.state === "failed")
        signals.failure = Math.max(signals.failure, service.at);
    }
  }
  for (const { id, value, device } of devices) {
    const events = pending(device, signals, now);
    const category =
      device.preferences.previews && events.length === 1
        ? events[0]
        : "private";
    const next = await seal(env, bucket, id, {
      ...device,
      cursor: now,
      meetings: !device.preferences.categories.includes("meeting")
        ? []
        : calendarUnavailable
          ? device.meetings
          : signals.meetings,
    });
    // Prepare before claiming so changes during signing (including revocation)
    // prevent handoff to the provider.
    let payload;
    if (events.length) {
      try {
        payload = await buildPushPayload(
          { data: { category }, options: { ttl: 60 } },
          device.subscription,
          keys,
        );
      } catch {
        failed = true;
        continue;
      }
      if ((await get(env, "settings", "main"))?.paused) break;
    }
    // Claim this window once. Never restore a device removed or edited concurrently.
    const claim = await env.DB.prepare(
      "UPDATE records SET value=? WHERE bucket='push' AND id=? AND value=?",
    )
      .bind(next, id, value)
      .run();
    if (!claim.meta.changes || !payload) continue;
    try {
      const response = await fetch(
        endpoint.parse(device.subscription.endpoint),
        { ...payload, redirect: "error", signal: AbortSignal.timeout(8000) },
      );
      if ([404, 410].includes(response.status)) {
        await env.DB.prepare(
          "DELETE FROM records WHERE bucket='push' AND id=? AND value=?",
        )
          .bind(id, next)
          .run();
      } else if (!response.ok) throw new Error("Push refused");
    } catch {
      failed = true;
      await env.DB.prepare(
        "UPDATE records SET value=? WHERE bucket='push' AND id=? AND value=?",
      )
        .bind(value, id, next)
        .run();
    }
  }
  if (failed || calendarUnavailable)
    throw new Error("Push dispatch incomplete");
}
