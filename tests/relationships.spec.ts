import { test, expect } from "@playwright/test";
import { singleReads } from "./singleReads";
test.beforeEach(singleReads);
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));
test("mobile graph, contact review and suggestion controls work without Google Contacts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = "demo@example.org";
  const messages = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    from: "Person " + i + " <p" + i + "@example.org>",
    to: owner,
    labels: ["INBOX"],
    subject: "Hello " + i,
    date: Date.now() - 20 * 86400000,
  }));
  messages.push({
    ...messages[0],
    id: "sent",
    from: owner,
    to: "p0@example.org",
    labels: ["SENT"],
  });
  const requests: string[] = [];
  await page.route("**/api/google/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    requests.push(path);
    return r.fulfill({
      json: path.endsWith("/status")
        ? { email: owner, scopes: ["gmail"] }
        : path.endsWith("/messages")
          ? messages
          : [],
    });
  });
  await page.goto("/#Relationship%20Graph");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".rel-map button")).toHaveCount(8);
  await page
    .getByRole("group", { name: "People", exact: true })
    .getByRole("button")
    .last()
    .press("Enter");
  await expect(
    page.locator(".rel-map button[aria-pressed=true]"),
  ).toHaveAccessibleName("Show Person 9, p9@example.org");
  await expect(
    page.getByRole("region", { name: "Contact details" }),
  ).toBeFocused();
  await page.getByRole("button", { name: /Back to people/ }).click();
  await expect(
    page
      .getByRole("group", { name: "People", exact: true })
      .getByRole("button")
      .last(),
  ).toBeFocused();
  await page.getByLabel("Find contacts").fill("p0@");
  await expect(page.locator(".rel-map button")).toHaveCount(1);
  await button("Review and save").click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Person 0",
  );
  await page.getByLabel("Name", { exact: true }).fill("Pat Example");
  await page.getByLabel("Private notes").fill("Follow up on notes");
  await button("Save contact").click();
  await expect(page.getByText("Follow up on notes")).toBeVisible();
  await button("Dismiss suggestion").click();
  await button("Dismissed · 1").click();
  await button("Restore suggestion").click();
  await button("Suggestions · 1").click();
  await page.reload();
  await expect(page.getByText("Follow up on notes")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await button("Write").click();
  await expect(page.locator("dialog input[type=email]").first()).toHaveValue(
    "p0@example.org",
  );
  expect(requests).not.toContain("/api/google/contacts");
  expect(requests).not.toContain("/api/google/send");
});
