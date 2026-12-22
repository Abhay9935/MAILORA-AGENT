import { HTTPException } from "hono/http-exception";
import { open, seal, type Env } from "./shared";

export const digest = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");

type Member = {
  id: string;
  profile: string;
  enabled: number;
  subject_hash: string | null;
  generation: number;
};
const profile = (env: Env, row: Member) =>
  open<{ email: string }>(env, "member", row.id, row.profile);

// Bounded test cohort. Each workspace has its own tables and indexes.
// Only server-generated, validated identifiers enter these static statements.
// All user data is passed through D1 bind parameters.
const schema = [
  "CREATE TABLE records ( bucket TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(bucket,id) )",
  "CREATE INDEX latest ON records(bucket,at DESC)",
  "CREATE TABLE engine_jobs( id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, priority INTEGER NOT NULL, due INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 4, lease INTEGER NOT NULL DEFAULT 0, error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL )",
  "CREATE INDEX due_jobs ON engine_jobs(owner,state,due,priority)",
  "CREATE INDEX old_jobs ON engine_jobs(state,updated)",
  "CREATE TABLE IF NOT EXISTS ai_device ( id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT, expires INTEGER, token_hash TEXT, heartbeat INTEGER DEFAULT 0 )",
  "CREATE TABLE IF NOT EXISTS ai_budget(day TEXT PRIMARY KEY, used INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS ai_job( id TEXT PRIMARY KEY, payload TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, lease TEXT, until_ms INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0 )",
  "CREATE INDEX IF NOT EXISTS ai_time ON ai_job(at)",
];
const tables = ["records", "engine_jobs", "ai_job", "ai_device", "ai_budget"];
function namespace(id: string, sql: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error("Invalid workspace");
  return sql.replace(
    /\b(records|engine_jobs|ai_job|ai_device|ai_budget|latest|due_jobs|old_jobs|ai_time)\b/g,
    (name) => "w" + id + "_" + name,
  );
}

export async function scoped(env: Env, row: Member): Promise<Env> {
  const { email } = await profile(env, row);
  const root = env.DB;
  const DB = {
    prepare(sql: string) {
      return root.prepare(namespace(row.id, sql));
    },
    batch: (items: D1PreparedStatement[]) => root.batch(items),
  } as D1Database;
  return {
    ...env,
    DB,
    CONTROL: root,
    SUBJECT_HASH: row.subject_hash ?? undefined,
    WORKSPACE: row.id,
    OWNER_EMAIL: email,
    ADMIN_PASSWORD: "",
    SCHEDULE_TOKEN: undefined,
  };
}

export const workspaceSchema = (id: string) =>
  schema.map((sql) => namespace(id, sql));
export async function invite(env: Env, email: string) {
  const id = crypto.randomUUID().replaceAll("-", "");
  const hash = await digest(email);
  const encrypted = await seal(env, "member", id, { email });
  if (
    await env.DB.prepare("SELECT id FROM workspaces WHERE address_hash=?")
      .bind(hash)
      .first()
  )
    throw new HTTPException(409, { message: "Already invited" });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO workspaces(id,address_hash,profile) VALUES(?,?,?)",
    ).bind(id, hash, encrypted),
    ...workspaceSchema(id).map((sql) => env.DB.prepare(sql)),
  ]);
  return id;
}
export async function members(env: Env) {
  const rows = await env.DB.prepare("SELECT * FROM workspaces").all<Member>();
  return Promise.all(
    rows.results.map(async (r) => ({
      id: r.id,
      ...(r.profile
        ? await profile(env, r)
        : { email: "Reserved tester • " + r.id.slice(0, 6) }),
      active: !!r.subject_hash,
      enabled: !!r.enabled,
    })),
  );
}
export async function changeAccess(env: Env, id: string, enabled: boolean) {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE workspaces SET enabled=?,generation=generation+1 WHERE id=?",
    ).bind(Number(enabled), id),
    env.DB.prepare("DELETE FROM member_sessions WHERE workspace=?").bind(id),
  ]);
}
export async function removeWorkspace(env: Env) {
  const root = env.CONTROL!,
    id = env.WORKSPACE!;
  await root.batch([
    root.prepare("DELETE FROM member_sessions WHERE workspace=?").bind(id),
    root.prepare("DELETE FROM workspaces WHERE id=?").bind(id),
    ...tables.map((t) => root.prepare(namespace(id, "DROP TABLE " + t))),
  ]);
}
async function verifiedWorkspace(env: Env, email: string, sub: string) {
  const hash = await digest(sub);
  const address = await digest(email);
  // A deployment-time reservation only stores the address hash. Create its
  // encrypted profile after Google verifies the account for the first time.
  const existing = await env.DB.prepare(
    "SELECT id,enabled FROM workspaces WHERE address_hash=?",
  )
    .bind(address)
    .first<{ id: string; enabled: number }>();
  let reserved = existing?.enabled ? existing.id : null;
  if (
    !existing &&
    env.SELF_SIGNUP === "true" &&
    env.GOOGLE_POLICY_REVIEWED === "true"
  ) {
    // Only the verified Google callback reaches this flow. Suspended accounts
    // must never be recreated when opening registration.
    if (
      await env.DB.prepare("SELECT id FROM workspaces WHERE subject_hash=?")
        .bind(hash)
        .first()
    )
      throw new HTTPException(403, {
        message: "Use your original Google address.",
      });
    reserved = await invite(env, email);
  }
  if (!reserved)
    throw new HTTPException(403, {
      message: "This account needs an invitation.",
    });
  const row = await env.DB.prepare(
    "UPDATE workspaces SET subject_hash=?, profile=? WHERE id=? AND address_hash=? AND enabled=1 AND (subject_hash IS NULL OR subject_hash=?) RETURNING *",
  )
    .bind(
      hash,
      await seal(env, "member", reserved, { email }),
      reserved,
      address,
      hash,
    )
    .first<Member>();
  if (!row)
    throw new HTTPException(403, {
      message: "Ask the admin to invite this Google account before signing in.",
    });
  return row;
}
export type Parent = { digest: string; workspace: string };
export async function signIn(
  env: Env,
  email: string,
  sub: string,
  parent?: Parent,
) {
  const row = await verifiedWorkspace(env, email, sub);
  const token = "m." + crypto.randomUUID() + crypto.randomUUID();
  if (parent) {
    // Rotate the session when granting access. Retain its original expiry.
    const next = await digest(token);
    const old = parent.digest;
    const [created] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member_sessions
        SELECT ?,t.id,t.generation,s.expires FROM member_sessions s
        JOIN workspaces w ON w.id=s.workspace AND w.generation=s.generation
        JOIN workspaces t ON t.id=? AND t.generation=?
        WHERE s.digest=? AND s.workspace=? AND s.expires>? AND w.enabled=1 AND t.enabled=1`,
      ).bind(next, row.id, row.generation, old, parent.workspace, Date.now()),
      env.DB.prepare(
        `INSERT INTO mailbox_access
        SELECT ?,workspace,generation FROM member_sessions WHERE digest IN (?,?)
        AND EXISTS(SELECT 1 FROM member_sessions WHERE digest=?)
        UNION SELECT ?,a.workspace,a.generation FROM mailbox_access a
        JOIN workspaces w ON w.id=a.workspace AND w.generation=a.generation
        WHERE a.digest=? AND w.enabled=1 AND EXISTS(SELECT 1 FROM member_sessions WHERE digest=?)`,
      ).bind(next, old, next, next, next, old, next),
      env.DB.prepare(
        "DELETE FROM member_sessions WHERE digest=? AND EXISTS(SELECT 1 FROM member_sessions WHERE digest=?)",
      ).bind(old, next),
    ]);
    if (!created.meta.changes) throw new HTTPException(409);
    return token;
  }
  await env.DB.prepare("INSERT INTO member_sessions VALUES(?,?,?,?)")
    .bind(await digest(token), row.id, row.generation, Date.now() + 43200000)
    .run();
  return token;
}
export async function resolveMember(env: Env, token: string) {
  const row = await env.DB.prepare(
    "SELECT w.* FROM member_sessions s JOIN workspaces w ON s.workspace=w.id AND s.generation=w.generation WHERE s.digest=? AND s.expires>? AND w.enabled=1",
  )
    .bind(await digest(token), Date.now())
    .first<Member>();
  return row ? scoped(env, row) : null;
}

// One due mailbox per invocation keeps each Pages call within the Free limits.
const syncInterval = 4 * 60000;
export async function nextWorkspace(env: Env, now: number) {
  const row = await env.DB.prepare(
    "UPDATE workspaces SET last_run=? WHERE id=(SELECT id FROM workspaces WHERE enabled=1 AND subject_hash IS NOT NULL AND last_run<=? ORDER BY last_run,id LIMIT 1) RETURNING *",
  )
    .bind(now, now - syncInterval)
    .all<Member>();
  if (!row.results[0]) return null;
  const member = await scoped(env, row.results[0]);
  // Selection runs on the shared database before the mailbox meter starts.
  member.selectionCost = {
    reads: row.meta.rows_read || 0,
    writes: row.meta.rows_written || 0,
  };
  return member;
}

export async function moreDue(env: Env, now: number) {
  return !!(await env.DB.prepare(
    "SELECT 1 FROM workspaces WHERE enabled=1 AND subject_hash IS NOT NULL AND last_run<=? LIMIT 1",
  )
    .bind(now - syncInterval)
    .first());
}

export async function mailboxes(env: Env, key: string) {
  const rows = await env.DB.prepare(
    `SELECT w.* FROM mailbox_access a
    JOIN workspaces w ON w.id=a.workspace AND w.generation=a.generation
    WHERE a.digest=? AND w.enabled=1`,
  )
    .bind(key)
    .all<Member>();
  return Promise.all(
    rows.results.map(async (r) => ({ id: r.id, ...(await profile(env, r)) })),
  );
}
export async function switchMailbox(
  env: Env,
  key: string,
  current: string,
  target: string,
) {
  const result = await env.DB.prepare(
    `UPDATE member_sessions SET workspace=?,
    generation=(SELECT generation FROM workspaces WHERE id=?)
    WHERE digest=? AND workspace=? AND expires>?
    AND EXISTS(SELECT 1 FROM mailbox_access a JOIN workspaces w
      ON w.id=a.workspace AND w.generation=a.generation
      WHERE a.digest=? AND a.workspace=? AND w.enabled=1)`,
  )
    .bind(target, target, key, current, Date.now(), key, target)
    .run();
  return !!result.meta.changes;
}

export async function notificationWorkspace(env: Env, address: string) {
  const row = await env.DB.prepare(
    "SELECT * FROM workspaces WHERE address_hash=? AND enabled=1 AND subject_hash IS NOT NULL",
  )
    .bind(await digest(address))
    .first<Member>();
  if (row) return scoped(env, row);
  return env.OWNER_EMAIL?.toLowerCase() === address ? env : null;
}
