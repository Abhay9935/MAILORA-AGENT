import { defineConfig } from "@playwright/test";

// Browser-only smoke tests for the built UI, with synthetic API responses.
// Run npm run build first. No local Worker or real Google account is needed.
process.env.UI_FIXTURE_ONLY = "1";
export default defineConfig({
  testDir: "tests",
  testMatch: [
    "**/readerQuality.spec.ts",
    "**/uxRecovery.spec.ts",
    "**/summaryReply.spec.ts",
  ],
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8794",
    launchOptions: {
      executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    },
  },
});
