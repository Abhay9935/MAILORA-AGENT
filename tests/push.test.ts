import { randomBytes, generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import app, {
  dispatchPush,
  endpoint,
  isQuiet,
  pending,
} from "../apps/api/push";
import { type Env, put } from "../apps/api/shared";
import { initial, schema } from "../scripts/production.mjs";

function pair() {
  const { x, y, d } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  }).privateKey.export({ format: "jwk" });
  return {
    VAPID_PRIVATE_KEY: d!,
    VAPID_PUBLIC_KEY: Buffer.concat([
      Buffer.of(4),
      Buffer.from(x!, "base64url"),
      Buffer.from(y!, "base64url"),
    ]).toString("base64url"),
    VAPID_SUBJECT: "mailto:owner@example.com",
  };
}
it("requires opt-in with complete matching VAPID keys", () => {
  const env = initial("https://mailos.test.workers.dev");
  const keys = pair();
  expect(schema.safeParse({ ...env, ...keys }).success).toBe(true);
  expect(
    schema.safeParse({
      ...env,
      ...keys,
      VAPID_PUBLIC_KEY: pair().VAPID_PUBLIC_KEY,
    }).success,
  ).toBe(false);
  expect(
    schema.safeParse({ ...env, ...keys, VAPID_SUBJECT: undefined }).success,
  ).toBe(false);
});

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  expirationTime: null,
  keys: {
    p256dh: pair().VAPID_PUBLIC_KEY,
    auth: randomBytes(16).toString("base64url"),
  },
};
const preferences = {
  categories: [
    "urgent",
    "deadline",
    "meeting",
    "business",
    "approval",
    "failure",
    "brief",
  ],
  zone: "Asia/Kolkata",
  quiet: null,
  previews: false,
} satisfies Parameters<typeof isQuiet>[0];

it("allows only known HTTPS provider routes", () => {
  for (const url of [
    subscription.endpoint,
    "https://web.push.apple.com/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-sg2p.notify.windows.com/w/?token=abc%3D",
  ])
    expect(endpoint.safeParse(url).success).toBe(true);
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/x",
    "https://example.com/fcm/send/x",
    "https://fcm.googleapis.com@localhost/fcm/send/x",
    "https://fcm.googleapis.com/fcm/send/../../",
    "https://web.push.apple.com/x?redirect=test",
  ])
    expect(endpoint.safeParse(url).success).toBe(false);
});
it("respects local quiet hours across midnight and resumes at the boundary", () => {
  const p = { ...preferences, quiet: { start: "22:00", end: "07:00" } };
  expect(isQuiet(p, Date.parse("2026-01-03T16:30Z"))).toBe(true);
  expect(isQuiet(p, Date.parse("2026-01-03T01:29Z"))).toBe(true);
  expect(isQuiet(p, Date.parse("2026-01-03T01:30Z"))).toBe(false);
});
it("filters all seven categories by preference and detects no repeat on the next cycle", () => {
  const device = { subscription, preferences, meetings: [], cursor: 10 };
  const data: Parameters<typeof pending>[1] = {
    brief: 11,
    failure: 12,
    journeys: [],
    meetings: [3000],
    items: [
      {
        id: "1",
        source: "a",
        kind: "opportunity",
        state: "review",
        title: "Urgent business inquiry",
        created: 11,
        due: 3000,
        detail: "private",
      },
    ],
  };
  expect(pending(device, data, 20).sort()).toEqual(
    [...preferences.categories].sort(),
  );
  expect(
    pending(
      { ...device, preferences: { ...preferences, categories: ["failure"] } },
      data,
      20,
    ),
  ).toEqual(["failure"]);
  expect(
    pending({ ...device, cursor: 20, meetings: [3000] }, data, 40),
  ).toEqual([]);
});

// Exercise actual SQL, encryption and signing. Only the delivery transport is a test double.
it("stores encrypted opt-ins, retries transient errors, deduplicates and retires expired devices", async () => {
  const db = new DatabaseSync(":memory:");
  for (const file of ["0001_core", "0002_engine"])
    db.exec(readFileSync("database/migrations/" + file + ".sql", "utf8"));
  const env = {
    KEY: randomBytes(32).toString("base64"),
    ...pair(),
    DB: {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        let args: (string | number)[] = [];
        return {
          bind(...values: typeof args) {
            args = values;
            return this;
          },
          all() {
            return { results: stmt.all(...args) };
          },
          first(key: string) {
            return stmt.get(...args)?.[key] ?? null;
          },
          run() {
            return { meta: stmt.run(...args) };
          },
        };
      },
    },
  } as unknown as Env;
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 410 }));
  vi.stubGlobal("fetch", send);
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", body: JSON.stringify(body) }, env);
  try {
    expect((await post("/push", { preferences, subscription })).status).toBe(
      200,
    );
    const lookup = { endpoint: subscription.endpoint };
    expect(await (await post("/push/status", lookup)).json()).toEqual({
      preferences,
    });
    expect(
      db.prepare("SELECT value FROM records WHERE bucket='push'").get()?.value,
    ).not.toContain(subscription.endpoint);
    const at = Date.now() + 500;
    await put(env, "brief", "latest", { at });
    await expect(dispatchPush(env, at)).rejects.toThrow(
      "Push dispatch incomplete",
    );
    await dispatchPush(env, at + 1);
    await dispatchPush(env, at + 2);
    expect(send).toHaveBeenCalledTimes(2);
    const body = send.mock.calls[0][1];
    expect(body.headers["content-encoding"]).toBe("aes128gcm");
    expect(body.body.byteLength).toBe(4096);
    expect(body.redirect).toBe("error");
    await put(env, "brief", "latest", { at: at + 3 });
    await dispatchPush(env, at + 3);
    expect(await (await post("/push/status", lookup)).json()).toEqual({
      preferences: null,
    });
    for (let i = 0; i < 4; i++) {
      const result = await post("/push", {
        preferences,
        subscription: { ...subscription, endpoint: subscription.endpoint + i },
      });
      expect(result.status).toBe(i === 3 ? 409 : 200);
    }
    expect((await post("/push/reset", { confirm: "DISABLE_ALL" })).status).toBe(
      200,
    );
    expect(
      db.prepare("SELECT count(*) AS n FROM records WHERE bucket='push'").get()
        ?.n,
    ).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    db.close();
  }
});
