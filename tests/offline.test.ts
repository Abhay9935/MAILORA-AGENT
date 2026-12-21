import { it, expect, vi } from "vitest";
import { storageKey, unlockVault, enqueue } from "../apps/web/OfflineVault";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import app from "../apps/api/offline";

const draft = {
  id: crypto.randomUUID(),
  revision: crypto.randomUUID(),
  to: "",
  subject: "private subject",
  body: "private ✉",
};
it("preserves edit order and rejects a stale tab without storing plaintext", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  });
  try {
    const password = crypto.randomUUID();
    const vault = await unlockVault(password, null, crypto.randomUUID());
    const second = await unlockVault(password, storage.get(storageKey)!);
    const state = enqueue(enqueue(vault.state, draft), {
      ...draft,
      revision: crypto.randomUUID(),
      body: "Edited",
    });
    await vault.persist(state);
    await expect(second.persist(second.state)).rejects.toThrow("another tab");
    const raw = storage.get(storageKey)!;
    expect(raw).not.toContain("private");
    expect(raw).not.toContain(password);
    await expect(unlockVault("wrong", raw)).rejects.toThrow();
    const restored = await unlockVault(password, raw);
    expect(restored.state.drafts).toHaveLength(1);
    expect(restored.state.drafts[0].body).toBe("Edited");
    expect(restored.state.pending.map((x) => x.base)).toEqual([
      null,
      draft.revision,
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("enforces atomic revisions, idempotent retries and workspace erasure against SQLite", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("database/migrations/0001_core.sql", "utf8"));
  function statement(sql: string, params: string[] = []) {
    const stmt = db.prepare(sql);
    return {
      bind: (...args: string[]) => statement(sql, args),
      first: (column: string) => stmt.get(...params)?.[column] ?? null,
      run: () => ({ meta: stmt.run(...params) }),
      all: () => ({ results: stmt.all(...params) }),
    };
  }
  const env = { DB: { prepare: statement }, KEY: btoa("x".repeat(32)) };
  const post = (path: string, data: unknown) =>
    app.request(
      "/offline/" + path,
      { method: "POST", body: JSON.stringify(data) },
      env,
    );
  try {
    const { workspace } = await (await post("enable", {})).json();
    const first = { workspace, draft, base: null };
    expect((await post("drafts", first)).status).toBe(200);
    expect((await post("drafts", first)).status).toBe(200);
    expect(
      (await post("drafts", { ...first, draft: { ...draft, body: "other" } }))
        .status,
    ).toBe(409);
    const next = { ...draft, body: "changed", revision: crypto.randomUUID() };
    expect(
      (await post("drafts", { workspace, draft: next, base: draft.revision }))
        .status,
    ).toBe(200);
    expect((await post("drafts", first)).status).toBe(409);
    expect(
      await (await app.request("/offline/drafts", {}, env)).json(),
    ).toEqual([next]);
    expect(
      JSON.stringify(db.prepare("SELECT * FROM records").all()),
    ).not.toContain("private");
    db.exec("DELETE FROM records");
    await post("enable", {});
    expect((await post("drafts", first)).status).toBe(409);
  } finally {
    db.close();
  }
});
