import { createClient } from "@libsql/client/http";

// Only the new project. Never accept a path, userinfo, query, port or redirect.
export function databaseOrigin(value) {
  if (
    typeof value !== "string" ||
    !/^(?:libsql|https):\/\/mailora-secondary-[a-z0-9][a-z0-9-]*(?:\.aws-ap-south-1)?\.turso\.io\/?$/.test(
      value,
    )
  )
    throw Error("Expected the secondary Turso database");
  return value.replace(/^libsql:/, "https:").replace(/\/$/, "");
}

export function connect(env) {
  const url = databaseOrigin(env.TURSO_DATABASE_URL);
  if (!env.TURSO_AUTH_TOKEN) throw Error("Missing database token");
  return createClient({
    url,
    authToken: env.TURSO_AUTH_TOKEN,
    fetch(request) {
      if (new URL(request.url).origin !== url)
        throw Error("Unexpected database host");
      return globalThis.fetch(request, { redirect: "error" });
    },
  });
}

// libSQL returns rows and affected counts, not provider billing metrics.
function result({ rows, rowsAffected }) {
  const results = rows.map((row) => ({ ...row }));
  return {
    success: true,
    results,
    meta: {
      changes: rowsAffected,
      rows_read: results.length,
      rows_written: rowsAffected,
      size_after: 0,
    },
  };
}

export function database(client) {
  const bound = new WeakMap();
  function prepare(sql, args = []) {
    const statement = { sql, args };
    const run = async () => result(await client.execute(statement));
    const handle = {
      bind: (...values) => prepare(sql, values),
      run,
      all: run,
      async first(column) {
        const row = (await run()).results[0];
        return column === undefined ? (row ?? null) : (row?.[column] ?? null);
      },
    };
    bound.set(handle, statement);
    return handle;
  }
  return {
    prepare,
    async batch(handles) {
      if (!handles.length) return [];
      const statements = handles.map((handle) => {
        if (!bound.has(handle)) throw Error("Foreign statement");
        return bound.get(handle);
      });
      return (await client.batch(statements, "write")).map(result);
    },
  };
}
