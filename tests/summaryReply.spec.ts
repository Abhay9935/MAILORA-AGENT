import { expect, test } from "@playwright/test";
import { singleReads } from "./singleReads";
import { fixtureOnly, syntheticWorkspace } from "./uiFixture";

test.beforeEach(async ({ page }) => {
  if (fixtureOnly) await syntheticWorkspace(page, "owner@example.invalid");
  else await singleReads({ page });
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));

test("summary preserves revised deadline and keeps the reply editable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "LanguageModel", { value: undefined }),
  );
  const base = {
    threadId: "deadline-thread",
    from: "Alex Example <alex@example.invalid>",
    to: "owner@example.invalid",
    cc: "",
    labels: ["INBOX"],
    attachments: [],
    subject: "Synthetic project deadline",
  };
  const messages = [
    {
      ...base,
      id: "latest",
      date: 3000,
      body: "Thanks.\n> Please submit by Friday.",
    },
    {
      ...base,
      id: "revision",
      date: 2000,
      body: "The new deadline is Monday. Please submit by then.",
    },
    { ...base, id: "original", date: 1000, body: "Please submit by Friday." },
  ];
  let sent = false;
  await page.route("**/api/google/**", (route) => {
    const path = new URL(route.request().url()).pathname.split("/").pop();
    if (path === "send") sent = true;
    return route.fulfill({
      json:
        path === "status"
          ? { email: base.to, scopes: ["gmail"] }
          : path === "messages"
            ? messages
            : [],
    });
  });
  await page.goto("/#Smart%20Inbox?message=latest");
  if (!fixtureOnly) {
    await page
      .getByLabel("Owner password", { exact: true })
      .fill(process.env.TEST_PASSWORD!);
    await page.getByText("Unlock workspace", { exact: true }).click();
  }
  const selected = page.locator("#original-latest");
  await selected
    .getByRole("button", { name: "Summarize", exact: true })
    .click();
  const summary = selected.getByRole("region", { name: "Decision summary" });
  await expect(
    summary.getByText("Most recent substantive update"),
  ).toBeVisible();
  await expect(
    summary
      .locator("p:visible")
      .filter({ hasText: /The new deadline is Monday/ }),
  ).toHaveCount(1);
  await expect(
    summary.locator("p:visible").filter({ hasText: /Friday/ }),
  ).toHaveCount(0);
  await summary.getByRole("button", { name: "Show just this message" }).click();
  await expect(summary.getByText("Most recent substantive update")).toHaveCount(
    0,
  );
  await selected.getByRole("button", { name: "Suggest reply" }).click();
  await expect(
    selected.getByText(
      "Optional acknowledgement only · Review before sending.",
    ),
  ).toBeVisible();
  await selected.getByRole("button", { name: "Edit reply" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
    /Thanks for your message/,
  );
  expect(sent).toBe(false);
});
