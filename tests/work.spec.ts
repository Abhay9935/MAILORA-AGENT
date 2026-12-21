import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";

test("owner can persist, complete and review a task on mobile", async ({
  page,
}) => {
  const title = "Assignment " + randomUUID();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#Tasks");
  const password = parseEnv(readFileSync(".dev.vars", "utf8")).ADMIN_PASSWORD;
  await page.getByLabel("Owner password", { exact: true }).fill(password);
  await page.getByText("Unlock workspace", { exact: true }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("New task").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await dialog.getByLabel("Details").fill("Review assignment and submit");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  const item = page.locator(".wk-entry").filter({ hasText: title });
  await expect(item).toBeVisible();
  await page.reload();
  await expect(item).toContainText("Review assignment and submit");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await item.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(item).toHaveCount(0);
  await button("History").click();
  await expect(item).toContainText("completed");
});
