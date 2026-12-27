import { databaseOrigin } from "./database.mjs";

// Stateless Hrana HTTP requests. Never reuse a transaction across invocations.
function parameter(value) {
  if (value === null) return { type: "null" };
  if (typeof value === "string") return { type: "text", value };
  if (Number.isSafeInteger(value))
    return { type: "integer", value: String(value) };
  if (Number.isFinite(value)) return { type: "float", value };
  throw Error("Unsupported binding");
}
function statement({ sql, args = [] }) {
  return { sql, args: args.map(parameter), want_rows: true };
}
function decode({ rows, cols, affected_row_count }) {
  return {
    rowsAffected: affected_row_count,
    rows: rows.map((row) =>
      Object.fromEntries(
        row.map(({ type, value }, i) => {
          if (type === "integer") {
            value = Number(value);
            if (!Number.isSafeInteger(value)) throw Error("Unsafe integer");
          } else if (type === "null") value = null;
          else if (!["text", "float"].includes(type))
            throw Error("Unsupported column");
          return [cols[i].name, value];
        }),
      ),
    ),
  };
}
export function transport(env) {
  const url = databaseOrigin(env.TURSO_DATABASE_URL) + "/v2/pipeline";
  if (!env.TURSO_AUTH_TOKEN) throw Error("Missing token");
  async function pipeline(command) {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.TURSO_AUTH_TOKEN,
      },
      body: JSON.stringify({ requests: [command, { type: "close" }] }),
    });
    if (response.status !== 200) throw Error("Database unavailable");
    const { results } = await response.json();
    if (results.length !== 2 || results.some((r) => r.type !== "ok"))
      throw Error("Database operation failed");
    return results[0].response.result;
  }
  return {
    close() {},
    async execute(stmt) {
      return decode(await pipeline({ type: "execute", stmt: statement(stmt) }));
    },
    async batch(items) {
      const steps = [{ stmt: { sql: "BEGIN IMMEDIATE" } }];
      for (const item of [...items, { sql: "COMMIT" }])
        steps.push({
          condition: { type: "ok", step: steps.length - 1 },
          stmt: statement(item),
        });
      steps.push({
        condition: {
          type: "not",
          cond: { type: "ok", step: steps.length - 1 },
        },
        stmt: { sql: "ROLLBACK" },
      });
      const result = await pipeline({ type: "batch", batch: { steps } });
      if (
        result.step_errors.some(Boolean) ||
        !result.step_results[items.length + 1]
      )
        throw Error("Transaction failed");
      return result.step_results.slice(1, items.length + 1).map(decode);
    },
  };
}
