// Local only. Real libSQL engine and shared API, no network or Google login.
import { createClient } from "@libsql/client";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { initialize } from "./schema.mjs";
import { database } from "./database.mjs";

const compiled = await build({
  stdin: {
    contents: `export * from "../apps/api/routing.ts";
    export {candidate} from "./candidate.mjs";
    export * from "../apps/api/allowance.ts";
    export {default as scheduler} from "../apps/api/scheduler.ts";
    export {default as pages} from "../apps/api/pages.ts";
    export {backend} from "./backend.mjs";
    export {invite,signIn,resolveMember,changeAccess} from "../apps/api/workspaces.ts";
    export {get,put} from "../apps/api/shared.ts";
    export {enqueueSend} from "../apps/api/engineSend.ts";`,
    resolveDir: fileURLToPath(new URL("./", import.meta.url)),
  },
  platform: "browser",
  format: "esm",
  bundle: true,
  write: false,
});
export const app = await import(
  "data:text/javascript;base64," +
    Buffer.from(compiled.outputFiles[0].contents).toString("base64")
);
export const fresh = () => randomBytes(32).toString("base64");
export async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "mailora-test-"));
  const client = createClient({ url: "file:" + join(dir, "database.sqlite") });
  t.after(() => {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await initialize(client);
  const env = {
    ORIGIN: "https://example.invalid",
    SELF_SIGNUP: "false",
    GOOGLE_POLICY_REVIEWED: "false",
    MAILORA_SECONDARY_ENABLED: "true",
    KEY: fresh(),
    ADMIN_PASSWORD: fresh(),
    SCHEDULE_TOKEN: fresh(),
    TEST_ACCESS_TOKEN: fresh(),
  };
  const root = { ...env, DB: database(client) };
  const open = () => ({
    execute: (s) => client.execute(s),
    batch: (s, mode) => client.batch(s, mode),
    close() {},
  });
  async function member(n) {
    const email = "fixture" + n + "@example.invalid";
    await app.invite(root, email);
    const token = await app.signIn(root, email, "subject-" + n);
    const workspace = await app.resolveMember(root, token);
    return {
      email,
      workspace,
      headers: {
        Cookie: "mailos=" + token,
        "X-Workspace": workspace.WORKSPACE,
      },
    };
  }
  function call(path, { headers = {}, body, vars = {}, connect = open } = {}) {
    const request = new Request(env.ORIGIN + "/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        Origin: env.ORIGIN,
        "Content-Type": "application/json",
        "X-Mailora-Test": env.TEST_ACCESS_TOKEN,
        ...headers,
      },
    });
    return app.backend({ env: { ...env, ...vars }, request }, connect);
  }
  return { call, client, env, root, member };
}
