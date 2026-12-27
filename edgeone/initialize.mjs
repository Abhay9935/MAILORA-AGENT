import { readFileSync } from "node:fs";
import { connect, databaseOrigin } from "./database.mjs";
import { initialize, schema, bootstrap } from "./schema.mjs";

let client;
try {
  const origin = databaseOrigin(process.env.TURSO_DATABASE_URL);
  if (
    process.argv[2] !== "--empty-mailora-secondary" ||
    process.env.CONFIRMED_EMPTY_TURSO_HOST !== new URL(origin).hostname ||
    readFileSync(new URL("./dist/bootstrap.sql", import.meta.url), "utf8") !==
      bootstrap(schema())
  )
    throw Error();
  client = connect(process.env);
  const count = await initialize(client);
  console.log("Verified secondary schema objects and rollback:", count);
} catch {
  console.error(
    "Initialization stopped. Check the confirmed empty host, schema, permissions and remote state before any retry.",
  );
  process.exitCode = 1;
} finally {
  client?.close();
}
