// Mac operator check only. Never print provider responses, URLs or credentials.
// Run from the root of the trusted local worktree with authenticated CLIs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { databaseOrigin } from "./database.mjs";
const scratch = mkdtempSync(resolve(tmpdir(), "mailora-counters-"));
function read(binary, args) {
  return execFileSync(binary, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    cwd: scratch,
    timeout: 30000,
    env: {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      WRANGLER_SEND_METRICS: "false",
    },
  }).trim();
}
const item = (name) =>
  read("/usr/bin/security", [
    "find-generic-password",
    "-s",
    "MAILORA-AGENT/mailora-secondary",
    "-a",
    name,
    "-w",
  ]);
function check(label, fn) {
  try {
    console.log(label, JSON.stringify(fn()));
  } catch {
    console.log(label, "unavailable");
    process.exitCode = 1;
  }
}
try {
  check("Secondary credential", () => {
    const claims = JSON.parse(
      Buffer.from(item("TURSO_AUTH_TOKEN").split(".")[1], "base64url"),
    );
    const hours = Math.floor((claims.exp * 1000 - Date.now()) / 3600000);
    if (!Number.isSafeInteger(hours)) throw Error();
    const scoped =
      Array.isArray(claims.perm) &&
      claims.perm.length > 0 &&
      claims.perm.every(
        (g) =>
          Array.isArray(g.t) &&
          g.t.length === 1 &&
          g.t[0] !== "all" &&
          Array.isArray(g.a) &&
          g.a.length > 0 &&
          g.a.every((a) =>
            ["data_read", "data_update", "data_add", "data_delete"].includes(a),
          ),
      );
    if (hours < 48 || !scoped) process.exitCode = 1;
    return {
      remainingWholeHours: hours,
      tableDataOnly: scoped,
      renewSoon: hours < 48,
    };
  });
  check("D1 rolling 24h", () => {
    const info = JSON.parse(
      read(resolve("node_modules/.bin/wrangler"), [
        "d1",
        "info",
        "mailos",
        "--json",
      ]),
    );
    const numbers = [
      info.rows_read_24h,
      info.rows_written_24h,
      info.database_size,
    ];
    if (!numbers.every((n) => Number.isSafeInteger(n) && n >= 0)) throw Error();
    return {
      rowsRead: numbers[0],
      rowsWritten: numbers[1],
      databaseBytes: numbers[2],
    };
  });
  check("Turso organization", () => {
    const cli = resolve(".wrangler/secondary/turso-cli/turso");
    const config = resolve(".wrangler/secondary/turso-cli/session");
    const run = (...args) => read(cli, ["--config-path", config, ...args]);
    if (
      databaseOrigin(run("db", "show", "mailora-secondary", "--url")) !==
      databaseOrigin(item("TURSO_DATABASE_URL"))
    )
      throw Error();
    const plan = run("plan", "show");
    if (!/\b(starter|free)\b/i.test(plan) || !/Overages disabled/i.test(plan))
      throw Error();
    function counter(label) {
      const line = plan
        .split("\n")
        .find((l) => l.trim().toLowerCase().startsWith(label));
      const m = line
        ?.trim()
        .slice(label.length)
        .trim()
        .match(
          /^(<?[0-9.]+\s*(?:kB|MB|GB|M|K|B)?)\s+(<?[0-9.]+\s*(?:kB|MB|GB|M|K|B)?)\s+\d+%/i,
        );
      if (!m) throw Error();
      return m[1].trim() + " / " + m[2].trim();
    }
    return {
      overages: "disabled",
      storage: counter("storage"),
      rowsRead: counter("rows read"),
      rowsWritten: counter("rows written"),
    };
  });
  console.log(
    "Partial counters only. Worker requests, billed CPU and Makers balances require independent checks. Never use this output as an admission snapshot.",
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
