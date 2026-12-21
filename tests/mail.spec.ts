import { expect, test } from "@playwright/test";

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
        attachments: [
          {
            id: "example",
            name: "example.txt",
            type: "text/plain",
            size: unsafe.length,
          },
        ],
        cc: "",
        to: "test@example.com",
      },
    ],
    draft: { id: "testdraft" },
  };
  await page.route("**/api/google/**", (route) => {
    if (route.request().url().endsWith("/attachment/1/example"))
      return route.fulfill({
        body: unsafe,
        contentType: "application/octet-stream",
      });
    return route.fulfill({
      json:
        routes[new URL(route.request().url()).pathname.split("/").pop()!] || [],
    });
  });
  await page.goto("/#Smart%20Inbox");
  const password = process.env.TEST_PASSWORD!;
  await page.getByLabel("Owner password", { exact: true }).fill(password);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByText("Review fixture", { exact: false }).first().click();
  await expect(page.locator(".mx-body")).toHaveText(unsafe);
  await expect(page.locator(".mx-body img")).toHaveCount(0);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.locator(".mx-body")).toHaveText(unsafe);
  await expect(modal.locator("img")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(
    page.getByRole("dialog").locator("input[type=email][required]"),
  ).toHaveValue("person@example.com");
  await modal.getByLabel("Message", { exact: true }).fill(unsafe);
  await modal.getByLabel("Message", { exact: true }).selectText();
  await modal.getByRole("button", { name: "Bold" }).click();
  await expect(modal.locator(".mx-body strong")).toHaveText(unsafe);
  await expect(modal.locator("img")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
