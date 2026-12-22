import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page, baseURL }) => {
  test.setTimeout(60000);
  expect(baseURL).toBe("http://127.0.0.1:8787");
  const login = await page.request.post("/api/login", {
    data: { password: process.env.TEST_PASSWORD },
    headers: { Origin: baseURL! },
  });
  expect(login.ok()).toBe(true);
});
test("export preview uses owner-only sections and downloads exactly the visible records", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  const data = { section: "settings" };
  expect((await request.post("/api/export", { data, headers })).status()).toBe(
    401,
  );
  for (const section of [
    "google",
    "session",
    "push",
    "connector",
    "messages",
    "accountAuth",
  ])
    expect(
      (
        await page.request.post("/api/export", { data: { section }, headers })
      ).status(),
    ).toBe(400);
  const settings = await (await page.request.get("/api/settings")).json();
  const save = await page.request.post("/api/settings", {
    headers,
    data: settings,
  });
  expect(save.ok()).toBe(true);
  await page.goto("/#Security");
  await page.getByRole("button", { name: "Preview export" }).click();
  const preview = page.locator("pre");
  await expect(preview).toContainText("hourlySends");
  const content = JSON.parse(await preview.innerText());
  expect(content).toEqual({ section: "settings", records: [settings] });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download this page" }).click();
  expect(
    JSON.parse(await readFile(await (await download).path(), "utf8")),
  ).toEqual(content);
  await page.getByRole("button", { name: "Close preview" }).click();
  await expect(preview).toHaveCount(0);
});
test("permitted offline email text survives restart and is removable without a connection", async ({
  page,
  context,
}) => {
  const password = randomUUID();
  const subject = "Chosen " + randomUUID();
  const body = "Private copy <img src=x> " + randomUUID();
  const list = [
    {
      id: "chosen",
      subject,
      body,
      labels: ["INBOX"],
      date: Date.now(),
      from: "staff@example.invalid",
      attachments: [{ name: "private.txt" }],
    },
  ];
  await page.route("**/api/google/messages", (r) => r.fulfill({ json: list }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#Device");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const reading = page
    .locator("summary")
    .filter({ hasText: "Offline reading" });
  await page.getByLabel("Draft passphrase").fill(password);
  await button("Enable offline drafts").click();
  await reading.click();
  await page
    .getByRole("combobox", { name: "Primary mailbox", exact: true })
    .selectOption("chosen");
  await page.getByLabel("Draft message").fill("unsaved draft");
  await button("Save text for offline reading").click();
  await expect(reading).toContainText("1/10");
  await expect(page.getByLabel("Draft message")).toHaveValue("unsaved draft");
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain(subject);
  expect(stored).not.toContain(body);
  page.once("dialog", (d) => d.accept());
  await button("Lock drafts").click();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(subject)).toHaveCount(0);
  await page.getByLabel("Draft passphrase").fill(password);
  await button("Unlock drafts").click();
  await reading.click();
  await page.getByText(subject).click();
  await expect(page.getByText(body)).toBeVisible();
  await expect(page.locator(".offline-drafts img")).toHaveCount(0);
  await expect(page.getByText("private.txt")).toHaveCount(0);
  await button("Remove offline copy").click();
  await expect(reading).toContainText("0/10");
});
test("an expired session conceals workspace data even while offline", async ({
  page,
  context,
}) => {
  const session = await page.request.get("/api/session");
  expect(session.headers()["cache-control"]).toContain("no-store");
  const current = await session.json();
  expect(current.expires).toBeGreaterThan(current.serverTime);
  expect(typeof current.revision).toBe("string");
  await page.clock.install();
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { ...current, expires: current.serverTime + 60000 },
    }),
  );
  await page.goto("/#Tasks");
  await expect(
    page.getByRole("heading", { name: "Tasks", exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.clock.fastForward(61000);
  await expect(
    page.getByRole("heading", { name: "Tasks", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Offline drafts" }),
  ).toBeVisible();
});
