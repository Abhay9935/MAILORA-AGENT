import { defineConfig } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const baseURL = "http://127.0.0.1:8787";
if (!process.env.TEST_WORKER_INDEX) {
  mkdirSync(".wrangler", { recursive: true });
  const folder = mkdtempSync(".wrangler/e2e-");
  process.env.TEST_STORE = folder;
  process.env.TEST_PASSWORD = randomBytes(24).toString("hex");
  writeFileSync(
    folder + "/.dev.vars",
    'ORIGIN="' +
      baseURL +
      '"\nADMIN_PASSWORD="' +
      process.env.TEST_PASSWORD +
      '"\nKEY="' +
      randomBytes(32).toString("base64") +
      '"\n',
    { mode: 0o600 },
  );
}
const folder = process.env.TEST_STORE;
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 30000,
  use: {
    baseURL,
    launchOptions: {
      executablePath:
        !process.env.CI && existsSync("/usr/bin/chromium")
          ? "/usr/bin/chromium"
          : undefined,
    },
  },
  webServer: {
    command:
      "npx wrangler d1 migrations apply DB --local --persist-to " +
      folder +
      " && npx wrangler dev --test-scheduled --port 8787 --persist-to " +
      folder +
      " --env-file " +
      folder +
      "/.dev.vars",
    url: baseURL + "/api/health",
    timeout: 60000,
  },
});
