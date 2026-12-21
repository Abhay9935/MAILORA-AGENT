import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function openDevice(page: Page) {
  await page.goto("/#Device");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Device", exact: true }),
  ).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test("encrypted draft survives offline reload, syncs once, then locks on sign out", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(65000);
  const passphrase = randomUUID(),
    title = "Lab report " + randomUUID().slice(0, 8);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const pass = page.getByLabel("Draft passphrase");
  await page.setViewportSize({ width: 390, height: 844 });
  const api = "/api/offline/drafts";
  expect((await page.request.get(api)).status()).toBe(401);
  await openDevice(page);
  await pass.fill(passphrase);
  await button("Enable offline drafts").click();
  const body = page.getByLabel("Draft message");
  await expect(body).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel("Draft recipient").fill("instructor@example.invalid");
  await page.getByLabel("Draft subject").fill(title);
  await body.fill("Submitting tomorrow");
  await button("Save draft").click();
  await expect(page.getByText(/1 pending · Last draft sync/)).toBeVisible();
  expect(
    await page.evaluate((t) => JSON.stringify(localStorage).includes(t), title),
  ).toBe(false);
  await page.reload();
  await expect(page.getByText(/Offline · Workspace/)).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await pass.fill(passphrase);
  await button("Unlock drafts").click();
  await button(title).click();
  await expect(body).toHaveValue("Submitting tomorrow");
  await body.fill("Submitting Friday");
  await button("Save draft").click();
  await expect(button("Save draft")).toBeDisabled();
  await expect(button("Lock drafts")).toBeEnabled();
  if (process.env.CAPTURE_QA)
    await page.screenshot({
      path: "docs/screens/qa-offline.png",
      fullPage: true,
    });
  await context.setOffline(false);
  await expect(
    page.getByText(/Connected · 0 pending · Last draft sync/),
  ).toBeVisible({ timeout: 20000 });
  const records = await (await page.request.get(api)).json();
  expect(records.filter((r: any) => r.subject === title)).toEqual([
    expect.objectContaining({ body: "Submitting Friday" }),
  ]);
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (k) =>
          (await (await caches.open(k)).keys()).map(
            (r) => new URL(r.url).pathname,
          ),
        ),
      )
    ).flat(),
  );
  expect(cached).toContain("/");
  expect(cached.filter((path) => path.startsWith("/api"))).toEqual([]);
  expect(
    (
      await page.request.post("/api/settings", {
        headers: { Origin: baseURL!, "X-MailOS-Protocol": "unknown" },
        data: { paused: true },
      })
    ).status(),
  ).toBe(426);
  await button("Navigation").click();
  await button("Sign out").click();
  await expect(
    page.getByLabel("Owner password", { exact: true }),
  ).toBeVisible();
  expect((await page.request.get(api)).status()).toBe(401);
  await context.setOffline(true);
  await page.reload();
  await expect(button("Unlock drafts")).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});

test("manifest, launch shortcuts, device installation guidance and theme", async ({
  page,
}) => {
  await openDevice(page);
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest).toMatchObject({
    display: "standalone",
    scope: "/",
    start_url: "/",
  });
  await expect(
    page.getByRole("heading", { name: "Install MailOS" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Change theme" }).click();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    "#f6f7fb",
  );
  if (process.env.CAPTURE_QA)
    await page.screenshot({
      path: "docs/screens/qa-device.png",
      fullPage: true,
    });
  for (const shortcut of manifest.shortcuts) {
    await page.goto(shortcut.url);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      shortcut.name,
    );
  }
});

test("mobile keyboard drawer restores focus and logout locks a second tab", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDevice(page);
  const trigger = page.getByRole("button", { name: "Navigation", exact: true });
  await trigger.click();
  await expect(page.locator(".sidebar a[aria-current]")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".sidebar summary").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page
    .getByRole("navigation", { name: "Quick navigation" })
    .getByText("Home")
    .click();
  await expect(
    page.getByText("Not linked", { exact: true }).first(),
  ).toBeVisible();
  const other = await context.newPage();
  await other.goto("/#Tasks");
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Tasks");
  await trigger.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    other.getByText("Unlock workspace", { exact: true }),
  ).toBeVisible();
});

test("command search opens the selected task from another screen", async ({
  page,
  baseURL,
}) => {
  await openDevice(page);
  const title = "Review launch copy " + randomUUID().slice(0, 8);
  const create = await page.request.post("/api/engine", {
    headers: { Origin: baseURL! },
    data: { kind: "task", title, detail: "Release checklist", due: null },
  });
  expect(create.ok()).toBe(true);
  await page.keyboard.press("Control+k");
  await page.getByLabel("Page name").fill(title);
  await page.getByRole("dialog").getByText(title, { exact: false }).click();
  await expect(page.getByLabel("Filter by text")).toHaveValue(title);
  await expect(
    page.locator(".wk-entry").filter({ hasText: title }),
  ).toBeVisible();
});
