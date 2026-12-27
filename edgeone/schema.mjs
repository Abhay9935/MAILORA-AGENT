import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrations = new URL("../database/migrations/", import.meta.url);
const catalog =
  "SELECT type,name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY rowid";
export function schema() {
  const db = new DatabaseSync(":memory:");
  try {
    const sources = readdirSync(migrations)
      .filter((n) => n.endsWith(".sql"))
      .sort();
    assert.deepEqual(
      sources.map((n) => n.slice(0, 4)),
      Array.from({ length: 9 }, (_, i) => String(i + 1).padStart(4, "0")),
      "Review new migrations before changing bootstrap",
    );
    for (const name of sources)
      db.exec(readFileSync(new URL(name, migrations), "utf8"));
    const objects = db.prepare(catalog).all();
    for (const { name, type, sql } of objects) {
      assert(
        ["table", "index", "trigger"].includes(type) &&
          sql.startsWith("CREATE "),
      );
      if (type === "table")
        assert.equal(
          db.prepare('SELECT count(*) AS n FROM "' + name + '"').get().n,
          0,
        );
    }
    assert.deepEqual(
      objects.filter((o) => o.type === "trigger").map((o) => o.name),
      ["expire_check_usage"],
    );
    return objects;
  } finally {
    db.close();
  }
}
export const bootstrap = (objects) =>
  "BEGIN IMMEDIATE;\n" +
  objects.map((o) => o.sql + ";").join("\n") +
  "\nCOMMIT;\n";

export async function initialize(client) {
  const objects = schema();
  const tx = await client.transaction("write");
  try {
    if ((await tx.execute(catalog)).rows.length)
      throw Error("Database is not empty");
    if (Number((await tx.execute("PRAGMA foreign_keys")).rows[0][0]) !== 1)
      throw Error("Foreign keys required");
    await tx.batch(objects.map((o) => o.sql));
    const actual = (await tx.execute(catalog)).rows.map((r) => ({ ...r }));
    assert.deepEqual(
      actual,
      objects.map((o) => ({ ...o })),
    );
    assert.equal((await tx.execute("PRAGMA foreign_key_check")).rows.length, 0);
    await tx.commit();
  } finally {
    tx.close();
  }
  const probe = await client.transaction("write");
  try {
    await probe.execute("INSERT INTO attempts VALUES('rollback-probe',1,1)");
    await probe.rollback();
  } finally {
    probe.close();
  }
  assert.equal(
    (
      await client.execute(
        "SELECT 1 FROM attempts WHERE source='rollback-probe'",
      )
    ).rows.length,
    0,
  );
  return objects.length;
}
