import { expect, test } from "@playwright/test";
import { createECDH } from "node:crypto";

test("push requires configuration and explicit opt-in, respects denial and validates preferences", async ({
  page,
  context,
  baseURL,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/api/push") && r.method() === "POST")
      writes.push(path);
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#Device");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Push notifications" });
  const enable = panel.getByRole("button", { name: "Enable notifications" });
  await expect(panel).toContainText("Push is not configured on this server.");
  await expect(enable).toHaveCount(0);

  // Only supply a disposable public key. Chromium controls permission and
  // subscription state. Never contact an external push service in this test.
  const publicKey = createECDH("prime256v1").generateKeys("base64url");
  await page.route("**/api/push", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { publicKey } })
      : route.abort(),
  );
  await context.grantPermissions([], { origin: baseURL });
  await page.reload();
  await expect(panel).toContainText("Notifications are blocked.");
  await expect(enable).toHaveCount(0);
  expect(await page.evaluate(() => Notification.permission)).toBe("denied");

  await context.grantPermissions(["notifications"], { origin: baseURL });
  await page.reload();
  await expect(enable).toBeEnabled();
  expect(await page.evaluate(() => Notification.permission)).toBe("granted");
  // Playwright grants accumulate until cleared. Verify the actual browser permission.
  await context.clearPermissions();
  await context.grantPermissions([], { origin: baseURL });
  await expect
    .poll(() => page.evaluate(() => Notification.permission))
    .toBe("denied");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel).toContainText("Notifications are blocked.");
  await expect(enable).toHaveCount(0);
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(enable).toBeEnabled();
  await expect(panel.getByLabel(/lock screen/)).not.toBeChecked();
  for (const label of [
    "Urgent emails",
    "Decisions awaiting approval",
    "Failed workflows",
  ])
    await panel.getByLabel(label).uncheck();
  await expect(enable).toBeDisabled();
  await expect(panel.getByRole("alert")).toContainText("at least one category");
  await panel.getByLabel("Upcoming deadlines").check();
  await panel.getByLabel(/Quiet hours/).check();
  await panel.getByLabel("Until").fill("22:00");
  await expect(enable).toBeDisabled();
  await expect(panel.getByRole("alert")).toContainText("different times");
  await panel.getByLabel("Until").fill("07:00");
  await expect(enable).toBeEnabled();
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect(
    await page.evaluate(async () =>
      (await navigator.serviceWorker.ready).pushManager.getSubscription(),
    ),
  ).toBeNull();
  await panel.getByText(/Lost a device/).click();
  const reset = panel.getByRole("button", {
    name: "Stop alerts on all devices",
  });
  page.once("dialog", (dialog) => dialog.dismiss());
  await reset.click();
  expect(writes).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await reset.click();
  await expect(panel).toContainText("All server registrations removed");
  expect(writes).toEqual(["/api/push/reset"]);
});
