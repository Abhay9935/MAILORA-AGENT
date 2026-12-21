import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

test("untrusted markup stays inert while viewing and replying to mail", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const unsafe =
    '<img src="https://example.invalid/tracker" onerror="alert(1)">';
  const routes: Record<string, unknown> = {
    status: { email: "test@example.com", scopes: ["gmail"] },
    messages: [
      {
        id: "1",
        threadId: "1",
        labels: ["INBOX"],
        from: "Person <person@example.com>",
        subject: "Review fixture",
        body: unsafe,
        date: Date.now(),
        attachments: [],
        cc: "",
        to: "test@example.com",
      },
    ],
    draft: { id: "testdraft" },
  };
  await page.route("**/api/google/**", (route) =>
    route.fulfill({
      json:
        routes[new URL(route.request().url()).pathname.split("/").pop()!] || [],
    }),
  );
  await page.goto("/#Smart%20Inbox");
  const password = parseEnv(readFileSync(".dev.vars", "utf8")).ADMIN_PASSWORD;
  await page.getByLabel("Owner password", { exact: true }).fill(password);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByText("Review fixture", { exact: false }).first().click();
  await expect(page.locator(".mx-body")).toHaveText(unsafe);
  await expect(page.locator(".mx-body img")).toHaveCount(0);
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByRole("dialog").locator("input[required]")).toHaveValue(
    "person@example.com",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
