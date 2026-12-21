import { it, expect, vi, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import accounts from "../apps/api/accounts";
import type { Env } from "../apps/api/shared";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("database/migrations/0001_core.sql", "utf8"));
  const env = {
    ORIGIN: "https://mail.example",
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_POLICY_REVIEWED: "true",
    MS_CLIENT_ID: "client",
    MS_CLIENT_SECRET: "secret",
    MS_POLICY_REVIEWED: "true",
    OWNER_EMAIL: "owner@example.org",
    KEY: btoa("x".repeat(32)),
    DB: {
      prepare(sql: string) {
        const s = db.prepare(sql);
        let args: any[] = [];
        return {
          bind(...a: any[]) {
            args = a;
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
      },
    },
  } as unknown as Env;
  const run = (route: string, body?: unknown, cookie = "") =>
    accounts.request(
      "/accounts" + route,
      {
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
        headers: { cookie },
      },
      env,
    );
  const begin = async (provider: string) => {
    const res = await run("/connect", { email: "test@example.org", provider });
    const url = new URL(((await res.json()) as any).url);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    return () =>
      run(
        "/callback?code=sample&state=" + url.searchParams.get("state"),
        undefined,
        cookie,
      );
  };
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  return { begin, run, fetcher, db };
}
afterEach(() => vi.unstubAllGlobals());
it.each(["gmail", "outlook"])(
  "reads %s through independent encrypted credentials and revokes local access",
  async (provider) => {
    const { begin, run, fetcher, db } = setup();
    const finish = await begin(provider);
    const gmail = provider === "gmail";
    const token = {
      access_token: "test-access",
      refresh_token: "test-private",
      expires_in: 1,
    };
    fetcher
      .mockResolvedValueOnce(Response.json(token))
      .mockResolvedValueOnce(
        Response.json({
          [gmail ? "emailAddress" : "mail"]: "test@example.org",
        }),
      );
    expect((await finish()).status).toBe(302);
    expect((await finish()).status).toBe(403);
    const info = (await (await run("")).json()) as any;
    const [{ id }] = info.accounts;
    expect(JSON.stringify(info)).not.toContain("test-private");
    expect(
      JSON.stringify(db.prepare("SELECT * FROM records").all()),
    ).not.toContain("test-private");
    fetcher
      .mockResolvedValueOnce(Response.json({ ...token, expires_in: 3600 }))
      .mockResolvedValueOnce(
        Response.json(
          gmail
            ? { messages: [{ id: "one" }] }
            : { value: [{ id: "one", body: { content: "hello" } }] },
        ),
      );
    if (gmail)
      fetcher.mockResolvedValueOnce(
        Response.json({
          payload: { mimeType: "text/plain", body: { data: btoa("hello") } },
        }),
      );
    const messages = (await (await run("/" + id + "/inbox")).json()) as any;
    expect(messages.letters[0]).toMatchObject({ account: id, body: "hello" });
    fetcher.mockResolvedValueOnce(Response.json({}));
    expect((await run("/disconnect", { id })).ok).toBe(true);
    expect((await run("/" + id + "/inbox")).status).toBe(403);
  },
);
it("rejects authorization for an unexpected mailbox and missing Graph permissions", async () => {
  const { begin, run, fetcher } = setup();
  for (const scope of ["User.Read", "User.Read Mail.Read"]) {
    const finish = await begin("outlook");
    fetcher.mockResolvedValueOnce(
      Response.json({
        access_token: "access",
        refresh_token: "private",
        expires_in: 3600,
        scope,
      }),
    );
    if (scope.includes("Mail.Read"))
      fetcher.mockResolvedValueOnce(
        Response.json({ mail: "another@example.org" }),
      );
    expect((await finish()).status).toBe(403);
  }
  expect(((await (await run("")).json()) as any).accounts).toEqual([]);
});
