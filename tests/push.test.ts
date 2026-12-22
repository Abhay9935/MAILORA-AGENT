import {
  randomBytes,
  generateKeyPairSync,
  createECDH,
  hkdfSync,
  createDecipheriv,
} from "node:crypto";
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

// The test controls the receiving browser's key pair; no push provider is involved.
const browser = createECDH("prime256v1");
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  expirationTime: null,
  keys: {
    p256dh: browser.generateKeys("base64url"),
    auth: randomBytes(16).toString("base64url"),
  },
};
// Read one RFC 8291 aes128gcm record with Node's built-in crypto primitives.
// Verify what a subscribed browser actually receives, including the preview opt-in.
function received(body: Uint8Array) {
  const bytes = Buffer.from(body);
  const sender = bytes.subarray(21, 21 + bytes[20]);
  const material = hkdfSync(
    "sha256",
    browser.computeSecret(sender),
    Buffer.from(subscription.keys.auth, "base64url"),
    Buffer.concat([
      Buffer.from("WebPush: info\0"),
      browser.getPublicKey(),
      sender,
    ]),
    32,
  );
  const derive = (label: string, len: number) =>
    Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(material),
        bytes.subarray(0, 16),
        "Content-Encoding: " + label + "\0",
        len,
      ),
    );
  const decoder = createDecipheriv(
    "aes-128-gcm",
    derive("aes128gcm", 16),
    derive("nonce", 12),
  );
  decoder.setAuthTag(bytes.subarray(-16));
  const record = Buffer.concat([
    decoder.update(bytes.subarray(21 + bytes[20], -16)),
    decoder.final(),
  ]);
  const end = record.lastIndexOf(2);
  expect(end).toBeGreaterThan(0);
  expect(record.subarray(end + 1).every((b) => b === 0)).toBe(true);
  return JSON.parse(record.subarray(0, end).toString("utf8"));
}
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
function store() {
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
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", body: JSON.stringify(body) }, env);
  return { db, env, post };
}

it("drops expired subscriptions and registrations from old server keys before handoff", async () => {
  const { db, env, post } = store();
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  try {
    expect(
      (
        await post("/push", {
          applicationServerKey: pair().VAPID_PUBLIC_KEY,
          preferences,
          subscription,
        })
      ).status,
    ).toBe(409);
    const expires = Date.now() + 60000;
    const register = (expirationTime: number | null) =>
      post("/push", {
        preferences,
        subscription: { ...subscription, expirationTime },
      });
    expect((await register(Date.now() - 1)).status).toBe(400);
    expect((await register(expires)).status).toBe(200);
    const status = async () =>
      (await post("/push/status", { endpoint: subscription.endpoint })).json();
    await put(env, "brief", "latest", { at: expires });
    await dispatchPush(env, expires);
    expect(await status()).toEqual({ preferences: null });
    expect((await register(null)).status).toBe(200);
    await dispatchPush({ ...env, ...pair() }, expires);
    expect(await status()).toEqual({ preferences: null });
    expect(send).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    db.close();
  }
});

it("respects pause, mode, concurrent dispatch and opt-in while withholding all private fields", async () => {
  const { db, env, post } = store();
  const send = vi
    .fn()
    .mockImplementation(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", send);
  try {
    const optIn = { ...preferences, previews: true };
    expect(
      (await post("/push", { preferences: optIn, subscription })).status,
    ).toBe(200);
    const now = Date.now() + 500;
    await put(env, "brief", "latest", { at: now, top: [{ title: "private" }] });
    await put(env, "settings", "main", { paused: true });
    await dispatchPush(env, now);
    await put(env, "settings", "main", { paused: false });
    await put(env, "modes", "active", "Do Not Disturb");
    await dispatchPush(env, now + 1);
    expect(send).not.toHaveBeenCalled();
    await put(env, "modes", "active", "Personal");
    await Promise.all([dispatchPush(env, now + 2), dispatchPush(env, now + 2)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(received(send.mock.calls[0][1].body)).toEqual({ category: "brief" });
    await put(env, "items", "1", {
      title: "Urgent medical",
      source: "private",
      created: now + 3,
      state: "review",
    });
    await dispatchPush(env, now + 3);
    expect(send).toHaveBeenCalledTimes(2);
    expect(received(send.mock.calls[1][1].body)).toEqual({
      category: "private",
    });
  } finally {
    vi.unstubAllGlobals();
    db.close();
  }
});

it("stores encrypted opt-ins, retries transient errors, deduplicates and retires expired devices", async () => {
  const { db, env, post } = store();
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 410 }));
  vi.stubGlobal("fetch", send);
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
    expect(received(body.body)).toEqual({ category: "private" });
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
