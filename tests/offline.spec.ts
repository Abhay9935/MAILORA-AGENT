import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function enable(page: Page, password: string) {
  await page.getByLabel("Draft passphrase").fill(password);
  await page.getByRole("button", { name: "Enable offline drafts" }).click();
  await expect(page.getByLabel("Draft message")).toBeVisible({
    timeout: 15000,
  });
}
test.beforeEach(async ({ page, baseURL }) => {
  test.setTimeout(75000);
  const reply = await page.request.post("/api/login", {
    headers: { Origin: baseURL! },
    data: { password: process.env.TEST_PASSWORD },
  });
  expect(reply.ok()).toBe(true);
  await page.goto("/#Device");
  await enable(page, randomUUID());
});
const synced = (page: Page) =>
  expect(page.getByText(/Connected · 0 pending · Last draft sync/)).toBeVisible(
    { timeout: 15000 },
  );
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("shared text requires review, survives device removal only after sync and explicit restore", async ({
  page,
}) => {
  const title = "Share " + randomUUID().slice(0, 8),
    body = "Schedule review & send a link? <b>Example</b>";
  await page.evaluate(
    (text) => (location.hash = "share=" + encodeURIComponent(text)),
    body,
  );
  await expect(button(page, "Import shared text")).toBeVisible();
  await expect(page).toHaveURL(/#Device$/);
  const message = page.getByLabel("Draft message");
  await expect(message).toHaveValue("");
  await button(page, "Import shared text").click();
  await expect(message).toHaveValue(body);
  await expect(page.locator(".offline-drafts b")).toHaveCount(0);
  const read = async () =>
    await (await page.request.get("/api/offline/drafts")).json();
  expect(await read()).not.toContainEqual(expect.objectContaining({ body }));
  await page.getByLabel("Draft subject").fill(title);
  await button(page, "Save draft").click();
  await expect(button(page, title)).toBeVisible();
  await synced(page);
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Remove device drafts").click();
  await expect(button(page, title)).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem("mailos.drafts.v1")),
  ).toBeNull();
  await enable(page, randomUUID());
  await expect(button(page, title)).toHaveCount(0);
  await page.getByRole("button", { name: /Restore missing drafts/ }).click();
  await button(page, title).click();
  await expect(message).toHaveValue(body);
});

test("concurrent edits keep both versions without overwriting the remote draft", async ({
  page,
  baseURL,
}) => {
  const title = "Conflict " + randomUUID().slice(0, 8);
  const post = async (path: string, data: unknown) =>
    page.request.post("/api/offline/" + path, {
      headers: { Origin: baseURL! },
      data,
    });
  const { workspace } = await (await post("enable", {})).json();
  const read = async () =>
    (await (await page.request.get("/api/offline/drafts")).json()).filter(
      (item: { subject: string }) => item.subject === title,
    );
  await page.getByLabel("Draft subject").fill(title);
  await button(page, "Save draft").click();
  await expect(button(page, title)).toBeVisible();
  await synced(page);
  const [remote] = await read();
  expect(
    (
      await post("drafts", {
        workspace,
        base: remote.revision,
        draft: { ...remote, revision: randomUUID(), body: "remote" },
      })
    ).ok(),
  ).toBe(true);
  await page.getByLabel("Draft message").fill("local");
  await button(page, "Save draft").click();
  await button(page, "Keep both drafts").click({ timeout: 15000 });
  await synced(page);
  expect((await read()).map((d: { body: string }) => d.body).sort()).toEqual([
    "local",
    "remote",
  ]);
});
