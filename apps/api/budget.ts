import type { Env } from "./shared";
export const limits = {
  requests: 70000,
  reads: 3500000,
  writes: 65000,
  bytes: 400000000,
};
export const day = () => new Date().toISOString().slice(0, 10);
export async function usage(env: Env) {
  const row = await env.DB.prepare("SELECT * FROM usage_daily WHERE day=?")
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
  return {
    env: { ...env, DB },
    async record(scheduled: boolean) {
      await db
        .prepare(
          "INSERT INTO usage_daily VALUES(?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET requests=requests+excluded.requests,runs=runs+excluded.runs,reads=reads+excluded.reads,writes=writes+excluded.writes,bytes=CASE WHEN excluded.bytes>0 THEN excluded.bytes ELSE bytes END",
        )
        .bind(day(), scheduled ? 0 : 1, scheduled ? 1 : 0, reads, writes, bytes)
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
