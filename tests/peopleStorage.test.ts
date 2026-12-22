import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import app, { addressKey, personPolicy } from "../apps/api/people";
import { put, type Env } from "../apps/api/shared";
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("database/migrations/0001_core.sql", "utf8"));
  function prepare(q: string, values: any[] = []) {
    const s = db.prepare(q);
    return {
      bind: (...args: any[]) => prepare(q, args),
      first: (key?: string) => {
        const row = s.get(...values);
        return key ? row?.[key] : row;
      },
      all: () => ({ results: s.all(...values) }),
      run: () => s.run(...values),
    };
  }
  const env = { KEY: btoa("x".repeat(32)), DB: { prepare } } as unknown as Env;
  const save = async (body: unknown) =>
    (
      await app.request(
        "/people",
        { method: "POST", body: JSON.stringify(body) },
        env,
      )
    ).status;
  const load = async () =>
    ((await (await app.request("/people", {}, env)).json()) as any[])[0]?.saved;
  return { db, env, load, save };
}
const base = {
  email: "a@example.org",
  name: "A",
  relationship: "",
  organization: "",
  preference: "",
  vip: true,
  review: true,
};
it("preserves legacy profiles, rejects concurrent overwrites and guards stale deletion", async () => {
  const { db, env, load, save } = fixture();
  await put(env, "people", await addressKey(base.email), base);
  const initial = await load();
  expect(initial).toMatchObject({ ...base, version: "legacy" });
  expect(await save({ ...base, email: "A@EXAMPLE.ORG", vip: false })).toBe(409);
  const updates = await Promise.all(
    ["First private note", "Second private note"].map((notes) =>
      save({ ...initial, groups: ["Team"], notes }),
    ),
  );
  expect(updates.sort()).toEqual([200, 409]);
  const saved = await load();
  expect(saved.version).not.toBe("legacy");
  expect(saved.groups).toEqual(["team"]);
  expect(
    JSON.stringify(db.prepare("SELECT * FROM records").all()),
  ).not.toContain("private note");
  expect(
    await save({ email: base.email, version: "legacy", remove: true }),
  ).toBe(409);
  expect(await personPolicy(env, { from: base.email })).toEqual({
    vip: true,
    review: true,
  });
  expect(
    await save({ email: base.email, version: saved.version, remove: true }),
  ).toBe(200);
  expect(await load()).toBeUndefined();
});
it("enforces a hard profile cap and accepts edits at capacity", async () => {
  const { db, load, save } = fixture();
  expect(await save(base)).toBe(200);
  const saved = await load();
  db.exec(
    "WITH RECURSIVE rows(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM rows WHERE n<299) INSERT INTO records SELECT 'people',n,'unused',0 FROM rows;",
  );
  expect(await save({ ...base, email: "b@example.org" })).toBe(409);
  expect(await save({ ...saved, name: "Updated" })).toBe(200);
});
