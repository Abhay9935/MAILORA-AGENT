// This script never provisions an account, creates a database or changes plans.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const publish = process.argv[2] === "--publish";
if (process.argv.length !== (publish ? 3 : 2))
  throw new Error(
    "Use no argument for a dry run or --publish for remote deployment.",
  );
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const path = "wrangler.production.jsonc";
const args = ["deploy", "--dry-run"];
let origin;
if (publish) {
  if (process.env.MAILOS_FREE_PLAN !== "confirmed")
    throw new Error(
      "Confirm Workers Free and no automatic billing before publishing.",
    );
  const id = z.uuid().parse(process.env.MAILOS_D1_ID);
  const file = resolve(z.string().min(1).parse(process.env.MAILOS_SECRETS));
  if (statSync(file).mode & 0o077 || file.startsWith(process.cwd() + "/"))
    throw new Error(
      "Use a private secrets JSON file outside the checkout with mode 600.",
    );

  const schema = z.strictObject({
    ORIGIN: z.string().regex(/^https:\/\/mailos\.[a-z0-9-]+\.workers\.dev$/),
    OWNER_EMAIL: z.email(),
    GOOGLE_CLIENT_ID: z.string().endsWith(".apps.googleusercontent.com"),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    ADMIN_PASSWORD: z.string().min(16),
    KEY: z.base64().refine((key) => Buffer.from(key, "base64").length === 32),
    MS_CLIENT_ID: z.string().optional(),
    MS_CLIENT_SECRET: z.string().optional(),
    MS_POLICY_REVIEWED: z.enum(["true", "false"]).optional(),
    GOOGLE_POLICY_REVIEWED: z.literal("true"),
    AI_TERMS_VERIFIED: z.enum(["yes", "no"]),
  });
  let secrets;
  try {
    secrets = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    throw new Error(
      "Invalid secrets file. Check the required fields in DEPLOYMENT.md.",
    );
  }
  origin = secrets.ORIGIN;
  if (secrets.AI_TERMS_VERIFIED === "yes") config.ai = { binding: "AI" };
  config.d1_databases[0].database_id = id;
  writeFileSync(path, JSON.stringify(config, null, 2));
  args.push("--config", path);
}

function run(...args) {
  execFileSync("node_modules/.bin/wrangler", args, { stdio: "inherit" });
}
for (const check of ["check", "test", "build"]) {
  execFileSync("npm", ["run", check], { stdio: "inherit" });
}
run(...args);
if (publish) {
  run("whoami");
  run("d1", "migrations", "apply", "DB", "--remote", "--config", path);
  run(
    "deploy",
    "--config",
    path,
    "--secrets-file",
    resolve(process.env.MAILOS_SECRETS),
  );
  const response = await fetch(origin + "/api/health", {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || (await response.json()).ok !== true)
    throw new Error(
      "Deployment returned, but API health is unverified. Check deployment status.",
    );
  console.log("API health check passed at", origin);
}
