import { spare } from "./allowance";
import type { Env } from "./shared";
import { digest } from "./workspaces";
export const primary = "https://mailora-agent.pages.dev";
export const secondary = "https://mailora-secondary.edgeone.dev";
type Identity = { sub: string; email: string; email_verified: true };
export const registrySQL = `CREATE TABLE IF NOT EXISTS secondary_owners (
 subject_key TEXT PRIMARY KEY, address_key TEXT UNIQUE NOT NULL,
 subject_hash TEXT UNIQUE NOT NULL,address_hash TEXT UNIQUE NOT NULL,
 owner TEXT NOT NULL CHECK(owner IN ('primary','secondary'))
)`;
export const ticketSQL = `CREATE TABLE IF NOT EXISTS secondary_tickets (
 code_hash TEXT PRIMARY KEY, subject_key TEXT NOT NULL, address_key TEXT NOT NULL,
 audience TEXT NOT NULL, expires INTEGER NOT NULL
)`;
export const directoryDDL = [
  registrySQL,
  ticketSQL,
  "CREATE INDEX IF NOT EXISTS secondary_expiry ON secondary_tickets(expires)",
  ...["INSERT", "UPDATE OF subject_hash,address_hash"].map(
    (
      event,
      i,
    ) => `CREATE TRIGGER IF NOT EXISTS protect_secondary_${i} BEFORE ${event} ON workspaces
 WHEN EXISTS(SELECT 1 FROM secondary_owners WHERE owner='secondary' AND (subject_hash=NEW.subject_hash OR address_hash=NEW.address_hash))
 BEGIN SELECT RAISE(ABORT,'Workspace ownership conflict'); END`,
  ),
];
const enc = new TextEncoder();
async function tags(secret: string, subject: string, address: string) {
  if (!secret || secret.length < 32) throw Error("Missing directory key");
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = async (s: string) =>
    Array.from(
      new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(s))),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
  return Promise.all([
    mac("subject/v1/" + subject),
    mac("address/v1/" + address),
  ]);
}
export function selectShare(hash: string, percent: number) {
  if (![0, 10, 25, 50].includes(percent)) throw Error("Invalid rollout");
  return parseInt(hash.slice(0, 8), 16) / 2 ** 32 < percent / 100;
}
export async function resolveOwner(
  db: D1Database,
  verified: Identity,
  secret: string,
  {
    percent = 0,
    rollback = false,
    available = true,
  }: { percent?: number; rollback?: boolean; available?: boolean } = {},
) {
  if (!verified?.sub || verified.email_verified !== true || !verified.email)
    throw Error("Verified identity required");
  const subject = await digest(verified.sub),
    address = await digest(verified.email.toLowerCase());
  const [id, email] = await tags(secret, subject, address);
  const target =
    selectShare(id, percent) && available && !rollback
      ? "secondary"
      : "primary";
  const [_, row] = await db.batch<{ owner: string; local: number }>([
    db
      .prepare(
        `INSERT OR IGNORE INTO secondary_owners(subject_key,address_key,subject_hash,address_hash,owner)
 SELECT ?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?) THEN 'primary' ELSE ? END`,
      )
      .bind(id, email, subject, address, subject, address, target),
    db
      .prepare(
        `SELECT owner, EXISTS(SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?) AS local
 FROM secondary_owners WHERE subject_key=? AND address_key=?`,
      )
      .bind(subject, address, id, email),
  ]);
  const home = row.results[0];
  if (
    !home ||
    !["primary", "secondary"].includes(home.owner) ||
    (home.owner === "secondary" && home.local)
  )
    throw Error("Unresolved workspace ownership");
  if (home.owner === "secondary" && (rollback || !available))
    throw Error("Secondary paused");
  return home.owner;
}
export function destination(owner: string, origin: string, available: boolean) {
  if (!available || !["primary", "secondary"].includes(owner))
    throw Error("Workspace unavailable");
  if (owner === "primary") return primary + "/";
  if (origin !== secondary) throw Error("Invalid origin");
  return secondary + "/";
}
export function breaker() {
  let retryAt = 0,
    failures = 0,
    ok = false,
    pending: Promise<boolean> | undefined;
  return async (probe: () => Promise<boolean>, now = Date.now()) => {
    if (now < retryAt) return ok;
    if (!pending)
      pending = Promise.resolve()
        .then(probe)
        .catch(() => false)
        .then((result) => {
          ok = result;
          failures = ok ? 0 : Math.min(6, failures + 1);
          retryAt = now + (ok ? 15000 : Math.min(300000, 5000 * 2 ** failures));
          pending = undefined;
          return ok;
        });
    return pending;
  };
}
const healthy = breaker();
const random = () =>
  crypto.randomUUID().replaceAll("-", "") +
  crypto.randomUUID().replaceAll("-", "");
const valid = (s: string) => /^[0-9a-f]{64}$/.test(s);
const internal = "/api/internal/ownership";
export function configured(env: Env) {
  return (
    env.MAILORA_DIRECTORY === "active" &&
    (env.ORIGIN === secondary ||
      (env.MAILORA_ROUTING_KEY && env.MAILORA_ROUTING_KEY.length >= 32)) &&
    env.MAILORA_PEER_KEY &&
    env.MAILORA_PEER_KEY.length >= 32 &&
    env.MAILORA_ROUTING_KEY !== env.MAILORA_PEER_KEY &&
    ![env.KEY, env.SCHEDULE_TOKEN, env.ADMIN_PASSWORD].includes(
      env.MAILORA_PEER_KEY,
    ) &&
    (env.ORIGIN === secondary ||
      ![env.KEY, env.SCHEDULE_TOKEN, env.ADMIN_PASSWORD].includes(
        env.MAILORA_ROUTING_KEY,
      ))
  );
}
async function peer(env: Env, url: string, body?: object) {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4500),
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + env.MAILORA_PEER_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.status === 204 && res.headers.get("X-Mailora-Directory") === "v1";
}
export async function issue(env: Env, user: Identity) {
  const code = random();
  const [id, email] = await tags(
    env.MAILORA_ROUTING_KEY!,
    await digest(user.sub),
    await digest(user.email),
  );
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM secondary_tickets WHERE expires<=?").bind(now),
    env.DB.prepare("INSERT INTO secondary_tickets VALUES(?,?,?,?,?)").bind(
      await digest(code),
      id,
      email,
      secondary,
      now + 300000,
    ),
  ]);
  return code;
}
export async function consume(
  env: Env,
  code: string,
  subject: string,
  address: string,
) {
  if (![code, subject, address].every(valid)) return false;
  const [id, email] = await tags(env.MAILORA_ROUTING_KEY!, subject, address);
  const row = await env.DB.prepare(
    `DELETE FROM secondary_tickets WHERE code_hash=? AND subject_key=? AND address_key=? AND audience=? AND expires>?
 AND EXISTS(SELECT 1 FROM secondary_owners WHERE subject_key=? AND address_key=? AND owner='secondary')
 AND NOT EXISTS(SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?) RETURNING 1 AS ok`,
  )
    .bind(
      await digest(code),
      id,
      email,
      secondary,
      Date.now(),
      id,
      email,
      subject,
      address,
    )
    .first();
  return !!row;
}
export async function directoryEndpoint(request: Request, env: Env) {
  const deny = () =>
    new Response(null, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  if (
    !configured(env) ||
    env.MAILORA_PAUSED === "true" ||
    request.headers.has("Origin") ||
    new URL(request.url).origin !== env.ORIGIN
  )
    return deny();
  const salt = random();
  if (
    (await digest(salt + request.headers.get("Authorization"))) !==
    (await digest(salt + "Bearer " + env.MAILORA_PEER_KEY))
  )
    return deny();
  const url = new URL(request.url);
  if (
    env.ORIGIN === secondary &&
    url.pathname === "/api/internal/ready" &&
    request.method === "GET"
  ) {
    if (
      env.GOOGLE_POLICY_REVIEWED !== "true" ||
      !env.GOOGLE_CLIENT_ID ||
      !env.GOOGLE_CLIENT_SECRET ||
      !env.KEY ||
      env.SELF_SIGNUP !== "true" ||
      env.MAILORA_PUBLIC_READY !== "true"
    )
      return deny();
    if (!(await env.DB.prepare("SELECT count(*) AS n FROM workspaces").first()))
      return deny();
  } else if (
    env.ORIGIN === primary &&
    url.pathname === internal &&
    request.method === "POST"
  ) {
    if (
      request.headers.get("Content-Type") !== "application/json" ||
      Number(request.headers.get("content-length") ?? 9999) > 512
    )
      return deny();
    const { code, subject, address, aud } = (await request.json()) as Record<
      string,
      string
    >;
    if (aud !== secondary || !(await consume(env, code, subject, address)))
      return deny();
  } else return deny();
  return new Response(null, {
    status: 204,
    headers: { "X-Mailora-Directory": "v1", "Cache-Control": "no-store" },
  });
}
export async function routeLogin(
  env: Env,
  user: Identity,
  link: boolean,
  ticket?: string,
) {
  if (!env.MAILORA_DIRECTORY && env.ORIGIN !== secondary && !ticket) return;
  if (!configured(env)) throw Error("Directory unavailable");
  const [subject, address] = await Promise.all([
    digest(user.sub),
    digest(user.email),
  ]);
  if (env.ORIGIN === secondary) {
    if (
      env.MAILORA_PAUSED === "true" ||
      env.MAILORA_PUBLIC_READY !== "true" ||
      !ticket ||
      !valid(ticket) ||
      link ||
      !(await peer(env, primary + internal, {
        code: ticket,
        subject,
        address,
        aud: secondary,
      }))
    )
      throw Error("Unassigned");
    return;
  }
  if (env.ORIGIN !== primary || ticket) throw Error("Invalid host");
  const percent = Number(env.MAILORA_SECONDARY_PERCENT ?? 0);
  const paused = env.MAILORA_PAUSED === "true";
  const open =
    env.SELF_SIGNUP === "true" && env.GOOGLE_POLICY_REVIEWED === "true";
  // No probe for a returning primary identity. The atomic statement below
  // also protects against concurrent sign-ins and pre-existing reservations.
  if (
    await env.DB.prepare(
      "SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?",
    )
      .bind(subject, address)
      .first()
  ) {
    const [id, email] = await tags(env.MAILORA_ROUTING_KEY!, subject, address);
    if (
      await env.DB.prepare(
        "SELECT 1 FROM secondary_owners WHERE (subject_key=? OR address_key=?) AND owner='secondary'",
      )
        .bind(id, email)
        .first()
    )
      throw Error("Ownership conflict");
    return;
  }
  if (!open) throw Error("Registration closed");
  const available =
    !paused &&
    (await healthy(() => peer(env, secondary + "/api/internal/ready")));
  const admit =
    spare("secondary", env.MAILORA_SECONDARY_USAGE) &&
    spare("primary", env.MAILORA_PRIMARY_USAGE);
  const owner = await resolveOwner(env.DB, user, env.MAILORA_ROUTING_KEY!, {
    percent: open && !link && admit ? percent : 0,
    rollback: paused,
    available,
  });
  if (owner === "secondary") {
    if (link) throw Error("Use a separate workspace");
    return (
      destination(owner, secondary, available) +
      "#route=" +
      (await issue(env, user))
    );
  }
}
