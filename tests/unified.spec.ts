import { test, expect } from "@playwright/test";
test("unified inbox separates identical IDs and requests the next provider page", async ({
  page,
  baseURL,
}) => {
  const id = "1".repeat(64);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post("/api/login", {
    headers: { Origin: baseURL! },
    data: { password: process.env.TEST_PASSWORD },
  });
  await page.route("**/api/accounts", (r) =>
    r.fulfill({
      json: {
        accounts: [{ provider: "outlook", id, email: "other@example.org" }],
      },
    }),
  );
  await page.route("**/api/accounts/*/inbox?*", (r) => {
    const second = !!new URL(r.request().url()).searchParams.get("page");
    return r.fulfill({
      json: {
        letters: [
          {
            account: id,
            id: "same",
            from: "other@example.org",
            date: 2,
            body: "<script>test</script>",
            subject: second ? "Later mail" : "New mail",
          },
        ],
        next: second ? null : "8",
      },
    });
  });
  await page.route("**/api/google/status", (r) =>
    r.fulfill({ json: { email: "owner@example.org" } }),
  );
  await page.route("**/api/google/messages", (r) =>
    r.fulfill({
      json: [
        {
          id: "same",
          date: 1,
          subject: "Primary mail",
          labels: ["INBOX", "UNREAD"],
          from: "first@example.org",
          body: "Primary",
        },
      ],
    }),
  );
  await page.goto("/#Unified%20Inbox");
  await expect(page.getByText("Primary mail", { exact: false })).toBeVisible();
  await page.getByText("New mail").click();
  await expect(page.getByText("<script>test</script>")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Later mail")).toBeVisible();
  await page.getByRole("checkbox", { name: "Unread" }).check();
  await expect(page.getByText("Later mail")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
