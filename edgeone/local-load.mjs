// Offline capacity harness only. All data lives in this process.
import { createClient } from "@libsql/client";
import { database } from "./database.mjs";
import { schema } from "./schema.mjs";

export async function localLoad(record) {
  const client = createClient({ url: "file::memory:", concurrency: 1 });
  await client.batch(
    schema().map((o) => o.sql),
    "write",
  );
  function count(result) {
    record(result.rows.length, result.rowsAffected);
    return result;
  }
  return {
    db: database({
      execute: async (stmt) => count(await client.execute(stmt)),
      batch: async (stmts, mode) =>
        (await client.batch(stmts, mode)).map(count),
    }),
    size: async () =>
      (
        await client.execute(
          "SELECT page_size*page_count AS bytes FROM pragma_page_size,pragma_page_count",
        )
      ).rows[0].bytes,
    close: () => client.close(),
  };
}
