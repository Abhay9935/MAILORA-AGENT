export type Env = {
  MAILORA_SECONDARY_USAGE?: string;
  MAILORA_PRIMARY_USAGE?: string;
  MAILORA_DIRECTORY?: string;
  MAILORA_ROUTING_KEY?: string;
  MAILORA_PEER_KEY?: string;
  MAILORA_PAUSED?: string;
  MAILORA_PUBLIC_READY?: string;
  MAILORA_SECONDARY_PERCENT?: string;

  MAILORA_OAUTH_CLIENTS?: string;
  GMAIL_TOPIC?: string;
  GMAIL_SUBSCRIPTION?: string;
  GMAIL_PUSH_IDENTITY?: string;
  MAILORA_READ_ONLY?: string;
  DB: D1Database;
  SUBJECT_HASH?: string;
  WORKSPACE?: string;
  CONTROL?: D1Database;
  claimCheck?: (workspace: Env, now: number) => Promise<boolean>;
  selectionCost?: { reads: number; writes: number };
  SELF_SIGNUP?: string;
  SCHEDULE_TOKEN?: string;
  AI?: Ai;
  GOOGLE_POLICY_REVIEWED?: string;
  AI_TERMS_VERIFIED?: string;
  ADMIN_PASSWORD: string;
  KEY: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  OWNER_EMAIL: string;
  ORIGIN: string;
};
export type ContextEnv = { Bindings: Env };
const encoder = new TextEncoder();
const keys = new WeakMap<Env, Promise<CryptoKey>>();
function key(env: Env) {
  if (!keys.has(env))
    keys.set(
      env,
      crypto.subtle.importKey(
        "raw",
        Uint8Array.from(atob(env.KEY), (c) => c.charCodeAt(0)),
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
      ),
    );
  return keys.get(env)!;
}
export async function seal(
  env: Env,
  bucket: string,
  id: string,
  value: unknown,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: encoder.encode(
          JSON.stringify(
            env.WORKSPACE ? [env.WORKSPACE, bucket, id] : [bucket, id],
          ),
        ),
      },
      await key(env),
      encoder.encode(JSON.stringify(value)),
    ),
  );
  let out = String.fromCharCode(...iv);
  for (let i = 0; i < ciphertext.length; i += 8192)
    out += String.fromCharCode(...ciphertext.subarray(i, i + 8192));
  return btoa(out);
}
export async function open<T = any>(
  env: Env,
  bucket: string,
  id: string,
  value: string,
): Promise<T> {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  const raw = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.slice(0, 12),
      additionalData: encoder.encode(
        JSON.stringify(
          env.WORKSPACE ? [env.WORKSPACE, bucket, id] : [bucket, id],
        ),
      ),
    },
    await key(env),
    bytes.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(raw));
}
export async function get<T = any>(
  env: Env,
  bucket: string,
  id: string,
): Promise<T | null> {
  const value = await env.DB.prepare(
    "SELECT value FROM records WHERE bucket=? AND id=?",
  )
    .bind(bucket, id)
    .first<string>("value");
  return value ? open<T>(env, bucket, id, value) : null;
}
export async function put(
  env: Env,
  bucket: string,
  id: string,
  value: unknown,
) {
  await env.DB.prepare(
    // Singletons read by id only. Keep the date index unchanged on updates.
    (bucket === "google" &&
      (id === "cursor" || id === "lastSync" || id === "access")) ||
      (bucket === "system" && id === "cron")
      ? "INSERT INTO records(bucket,id,value,at) VALUES(?,?,?,?) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value"
      : "INSERT OR REPLACE INTO records(bucket,id,value,at) VALUES(?,?,?,?)",
  )
    .bind(bucket, id, await seal(env, bucket, id, value), Date.now())
    .run();
}
export async function del(env: Env, bucket: string, id: string) {
  await env.DB.prepare("DELETE FROM records WHERE bucket=? AND id=?")
    .bind(bucket, id)
    .run();
}
export async function list<T = any>(
  env: Env,
  bucket: string,
  limit = 100,
): Promise<T[]> {
  const rows = await env.DB.prepare(
    "SELECT id,value FROM records WHERE bucket=? ORDER BY at DESC LIMIT ?",
  )
    .bind(bucket, limit)
    .all<{ id: string; value: string }>();
  return Promise.all(
    rows.results.map((row) => open<T>(env, bucket, row.id, row.value)),
  );
}
export async function audit(env: Env, action: string, detail: string) {
  const id = crypto.randomUUID();
  await put(env, "audit", id, { id, action, detail, at: Date.now() });
}
