import { test, expect } from "@playwright/test";
import { singleReads } from "./singleReads";
test.beforeEach(singleReads);
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));
test("faster alerts require explicit opt in and show the active delivery path", async ({
  page,
}) => {
  let fast = false,
    watch = 0,
    checks = 0;
  await page.route("**/api/google/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/").pop();
    if (path === "fast") fast = r.request().postDataJSON().enabled;
    if (path === "check-new") checks++;
    return r.fulfill({
      json:
        path === "status"
          ? {
              email: "tester@example.org",
              configured: true,
              scopes: ["gmail"],
              push: true,
              fast,
              watch,
            }
          : [],
    });
  });
  await page.goto("/#Integrations");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByText("Test and enable alert sound").click();
  await page.getByText("Mute alert sound").click();
  await page.getByText("Enable faster alerts").click();
  await expect(page.getByText(/Faster checks are on/)).toBeVisible();
  await expect.poll(() => checks).toBe(1);
  await page.getByText("Use scheduled alerts only").click();
  await expect(page.getByText("Enable faster alerts")).toBeVisible();
  watch = Date.now() + 3600000;
  await page.getByText("Enable faster alerts").click();
  await expect(page.getByText(/Gmail push registered/)).toBeVisible();
  expect(checks).toBe(1);
});
