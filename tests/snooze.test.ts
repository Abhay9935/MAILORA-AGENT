import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { put, type Env } from "../apps/api/shared";
import app, { parseSnooze } from "../apps/api/snooze";
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_core", "0002_engine"])
    db.exec(readFileSync("database/migrations/" + name + ".sql", "utf8"));
  function prepare(sql: string) {
    const s = db.prepare(sql);
    let args: any[] = [];
    return {
      bind(...values: any[]) {
        args = values;
        return this;
      },
      first(key: string) {
        return s.get(...args)?.[key];
      },
      run() {
        return { meta: s.run(...args) };
      },
      all() {
        return { results: s.all(...args) };
      },
    };
  }
  const env = {
    DB: {
      prepare,
      batch(stmts: ReturnType<typeof prepare>[]) {
        db.exec("BEGIN");
        try {
          const r = stmts.map((s) => s.run());
          db.exec("COMMIT");
          return r;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    KEY: btoa("x".repeat(32)),
    OWNER_EMAIL: "test@example.org",
  } as unknown as Env;
  return { db, env };
}
it("returns active snoozes across reads and drops expired or cancelled ones", async () => {
  const { env } = setup();
  const read = async () => (await app.request("/snooze", {}, env)).json();
  const write = (until: number | null) =>
    app.request(
      "/snooze",
      { method: "POST", body: JSON.stringify({ id: "m", until }) },
      env,
    );
  const now = Date.now();
  const due = now + 3600000;
  expect((await write(due)).status).toBe(404);
  await put(env, "messages", "m", { subject: "Test" });
  expect((await write(due)).status).toBe(200);
  expect(await read()).toEqual({ m: due });
  await write(null);
  expect(await read()).toEqual({});
  await write(due);
  const clock = vi.spyOn(Date, "now").mockReturnValue(due);
  try {
    expect(await read()).toEqual({});
  } finally {
    clock.mockRestore();
  }
  expect(() => parseSnooze({ id: "m", until: now }, now)).toThrow();
});
it("persists encrypted signatures and clears them", async () => {
  const { db, env } = setup();
  const read = async () => (await app.request("/signature", {}, env)).json();
  const write = (text: string) =>
    app.request(
      "/signature",
      { method: "POST", body: JSON.stringify({ text }) },
      env,
    );
  await write("Best regards");
  expect(await read()).toEqual({ text: "Best regards" });
  expect(
    JSON.stringify(db.prepare("SELECT * FROM records").all()),
  ).not.toContain("Best regards");
  await write("");
  expect(await read()).toEqual({ text: "" });
});
