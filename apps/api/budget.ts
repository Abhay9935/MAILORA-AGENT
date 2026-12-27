import type { Env } from "./shared";
export const limits = {
  requests: 70000,
  reads: 3500000,
  writes: 65000,
  bytes: 400000000,
};
export const day = () => new Date(Date.now()).toISOString().slice(0, 10);
export async function usage(env: Env) {
  // Only return aggregate counters. The per-workspace throttle is private.
  const row = await env.DB.prepare(
    `
    SELECT coalesce(u.requests,0)+coalesce(c.requests,0) AS requests,
      coalesce(u.runs,0) AS runs,
      coalesce(u.reads,0)+coalesce(c.reads,0) AS reads,
      coalesce(u.writes,0) AS writes,
      max(coalesce(u.bytes,0),coalesce(c.bytes,0)) AS bytes
    FROM (SELECT ? AS day) d
    LEFT JOIN usage_daily u ON u.day=d.day
    LEFT JOIN check_usage c ON c.day=d.day`,
  )
    .bind(day())
    .first<Record<keyof typeof limits | "runs", number>>();
  const counters = row || {
    requests: 0,
    runs: 0,
    reads: 0,
    writes: 0,
    bytes: 0,
  };
  return {
    counters,
    limits,
    defer: (Object.keys(limits) as (keyof typeof limits)[]).some(
      (k) =>
        counters[k] +
          (k === "writes" ? counters.requests + counters.runs : 0) >=
        limits[k],
    ),
  };
}
// D1 first() discards metadata. Use all() to collect the same row and its cost.
export function meter(env: Env) {
  const db = env.DB;
  let reads = env.selectionCost?.reads || 0,
    writes = env.selectionCost?.writes || 0,
    bytes = 0;
  function count<T extends D1Result>(result: T) {
    reads += result.meta.rows_read || 0;
    writes += result.meta.rows_written || 0;
    bytes = result.meta.size_after || bytes;
    return result;
  }
  const statements = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  function wrap(s: D1PreparedStatement): D1PreparedStatement {
    const proxy = new Proxy(s, {
      get(target, k) {
        if (k === "bind")
          return (...args: unknown[]) => wrap(target.bind(...args));
        if (k === "first")
          return async (column?: string) => {
            const row = count(await target.all()).results[0];
            return row ? (column ? row[column] : row) : null;
          };
        if (k === "all" || k === "run")
          return async () => count(await target[k]());
        return Reflect.get(target, k, target);
      },
    });
    statements.set(proxy, s);
    return proxy;
  }
  const DB = new Proxy(db, {
    get(target, k) {
      if (k === "prepare") return (sql: string) => wrap(target.prepare(sql));
      if (k === "batch")
        return async (items: D1PreparedStatement[]) =>
          (await target.batch(items.map((s) => statements.get(s) || s))).map(
            count,
          );
      return Reflect.get(target, k, target);
    },
  });
  // A quiet poll normally makes two writes (throttle and request meter).
  // Reserve its request and a conservative read allowance with the throttle.
  // Charge overflow and any other writes separately, including that extra
  // accounting write. No request state is shared between Worker invocations.
  let reservation: { day: string; reads: number; bytes: number } | undefined;
  async function claimCheck(workspace: Env, now: number) {
    const id = workspace.WORKSPACE ?? "admin";
    if (!/^(admin|[a-f0-9]{32})$/.test(id) || reservation)
      throw Error("Invalid mailbox check");
    const date = new Date(now).toISOString().slice(0, 10);
    const cutoff = now - 29000;
    const previous = new Date(cutoff).toISOString().slice(0, 10);
    const path = '$."' + id + '"';
    const allowance = reads + 16;
    const size = bytes;
    // Check the old per-workspace lock during rollout and yesterday's
    // throttle across midnight. Expire inactive keys once per minute.
    const result = await workspace.DB.prepare(
      `
      INSERT INTO check_usage(day,requests,reads,bytes,checks,trimmed)
      SELECT ?1,1,?2,?3,json_object(?4,?5),?5
      WHERE NOT EXISTS (SELECT 1 FROM records WHERE bucket='syncLock'
        AND id='fastCheck' AND CAST(value AS INTEGER)>=?6)
      AND (?1=?7 OR NOT EXISTS (SELECT 1 FROM check_usage
        WHERE day=?7 AND json_extract(checks,?8)>=?6))
      ON CONFLICT(day) DO UPDATE SET
        requests=requests+1, reads=reads+excluded.reads, bytes=excluded.bytes,
        checks=json_set(CASE WHEN trimmed<=?5-60000 THEN
          (SELECT json_group_object(key,value) FROM json_each(check_usage.checks)
           WHERE value>=?6) ELSE checks END,?8,?5),
        trimmed=CASE WHEN trimmed<=?5-60000 THEN ?5 ELSE trimmed END
      WHERE coalesce(json_extract(checks,?8),0) < ?6`,
    )
      .bind(date, allowance, size, id, now, cutoff, previous, path)
      .run();
    if (!result.meta.changes) return false;
    // One counter write is already counted by requests in usage().
    writes -= Math.min(1, result.meta.rows_written ?? 0);
    reservation = { day: date, reads: allowance, bytes: size };
    return true;
  }
  return {
    env: { ...env, DB, claimCheck },
    async record(scheduled: boolean) {
      if (reservation) {
        reads = Math.max(0, reads - reservation.reads);
        if (!reads && !writes && bytes === reservation.bytes) return;
        writes++;
      }
      await db
        .prepare(
          "INSERT INTO usage_daily VALUES(?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET requests=requests+excluded.requests,runs=runs+excluded.runs,reads=reads+excluded.reads,writes=writes+excluded.writes,bytes=CASE WHEN excluded.bytes>0 THEN excluded.bytes ELSE bytes END",
        )
        .bind(
          reservation?.day ?? day(),
          scheduled || reservation ? 0 : 1,
          scheduled ? 1 : 0,
          reads,
          writes,
          bytes,
        )
        .run();
    },
  };
}

// Leave room for foreground actions on busy days. The existing scheduler
// still visits the oldest due mailbox first and always gets its first slot.
export function backgroundSlots({
  requests,
  runs,
  writes,
}: {
  requests: number;
  runs: number;
  writes: number;
}) {
  const used = writes + requests + runs;
  if (used >= 48000) return 1;
  if (requests >= 12000 || used >= 32000) return 2;
  return 3;
}
