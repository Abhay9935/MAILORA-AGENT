import { test, expect, type Page } from "@playwright/test";
import { staticFixture } from "./uiFixture";
import axe from "axe-core";
import { defaults } from "../apps/replyStyle";

const message = {
  id: "first",
  threadId: "first-thread",
  from: "Demo sender <sender@example.org>",
  to: "demo@example.org",
  cc: "",
  subject: "Review request",
  body: "Please review the draft.",
  date: Date.now(),
  labels: ["INBOX", "UNREAD"],
  attachments: [],
};

async function fixtures(page: Page) {
  await staticFixture(page);
  let brokenSession = false;
  let brokenLogout = true;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (
      (path === "/api/session" && brokenSession) ||
      (path === "/api/logout" && brokenLogout)
    )
      return route.fulfill({
        status: 503,
        json: { error: "Service unavailable" },
      });
    const json =
      path === "/api/services"
        ? [
            { name: "GitHub", ready: false, active: false, linked: false },
            { name: "Notion", ready: true, active: false, linked: false },
            { name: "Slack", ready: false, active: false, linked: true },
          ]
        : path === "/api/mailboxes"
          ? []
          : path === "/api/engine"
            ? { items: [], activity: [], stats: {} }
            : path === "/api/ai"
              ? {
                  jobs: [],
                  paired: false,
                  online: false,
                  cloud: false,
                  used: 0,
                  limit: 0,
                }
              : path === "/api/reply-style"
                ? defaults
                : path === "/api/memory" || path === "/api/contact-tones"
                  ? []
                  : path === "/api/session"
                    ? {
                        authenticated: true,
                        workspace: "synthetic-ui",
                        batchReads: false,
                        email: "demo@example.org",
                      }
                    : path === "/api/google/status"
                      ? { email: "demo@example.org", scopes: ["gmail"] }
                      : path === "/api/google/messages"
                        ? [message]
                        : path === "/api/settings"
                          ? { paused: false, mode: "Shadow" }
                          : path === "/api/priority"
                            ? { enabled: false, senders: [] }
                            : path === "/api/google/labels" ||
                                path === "/api/relationships"
                              ? []
                              : {};
    return route.fulfill({ json });
  });
  return {
    failSession: () => {
      brokenSession = true;
    },
    recoverSession: () => {
      brokenSession = false;
    },
  };
}

test("session failure presents a retry without reloading", async ({ page }) => {
  const control = await fixtures(page);
  control.failSession();
  await page.goto("/#Smart%20Inbox");
  await expect(
    page.getByRole("heading", { name: "Unable to open Mailora" }),
  ).toBeVisible();
  control.recoverSession();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "Smart Inbox", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Review request/ }),
  ).toBeVisible();
});

test("keyboard navigation can skip the sidebar and disable single-key shortcuts, with persisted preference", async ({
  page,
}) => {
  await fixtures(page);
  await page.goto("/#Smart%20Inbox");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await skip.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Smart Inbox", exact: true }),
  ).toBeFocused();
  await page.locator(".mx-shortcuts summary").click();
  const toggle = page.getByRole("checkbox", {
    name: "Enable single-key inbox shortcuts",
  });
  await toggle.uncheck();
  await page.getByRole("heading", { name: "Smart Inbox", exact: true }).focus();
  await page.keyboard.press("c");
  await expect(
    page.getByRole("dialog", { name: "Compose message" }),
  ).toHaveCount(0);
  await page.reload();
  await page.locator(".mx-shortcuts summary").click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.getByRole("heading", { name: "Smart Inbox", exact: true }).focus();
  await page.keyboard.press("c");
  await expect(
    page.getByRole("dialog", { name: "Compose message" }),
  ).toBeVisible();
});

test("failed sign-out is visible and can be retried", async ({ page }) => {
  await fixtures(page);
  await page.goto("/#Smart%20Inbox");
  const signOut = page.getByRole("button", { name: "Sign out" });
  await signOut.click();
  await expect(page.locator(".logout-error")).toHaveText("Service unavailable");
  await expect(signOut).toBeEnabled();
});

test("Shadow mode explains that scheduled deliveries require the separate pause control", async ({
  page,
}) => {
  await fixtures(page);
  await page.goto("/#Agent%20Control%20Center");
  await expect(
    page.getByRole("heading", { name: "Inbox autonomy" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Shadow does not pause previously scheduled deliveries/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }).first(),
  ).toBeVisible();
});

for (const width of [320, 1280]) {
  test(`inbox recovery and keyboard preferences remain usable at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript({ content: axe.source });
    await fixtures(page);
    await page.goto("/#Smart%20Inbox");
    await expect(
      page.getByRole("button", { name: /Review request/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Smart Inbox", exact: true }),
    ).toBeVisible();
    await page.locator(".mx-shortcuts summary").click();
    await expect(
      page.getByRole("checkbox", { name: "Enable single-key inbox shortcuts" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      )
      .toBe(0);
    const violations = await page.evaluate(async () => {
      await document.fonts.ready;
      const scanner = (window as typeof window & { axe: typeof axe }).axe;
      const report = await scanner.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
      });
      return report.violations.map(({ id, nodes }) => ({
        id,
        elements: nodes.map((n) => n.target),
      }));
    });
    expect(violations).toEqual([]);
    if (process.env.UI_FIXTURE_ONLY === "1") {
      await page.screenshot({
        path: testInfo.outputPath("mailora-inbox-" + width + ".png"),
      });
    }
  });
}

test("focused navigation removes redundant entries while preserving related views and deep links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fixtures(page);
  await page.goto("/#AI%20Assistant");
  await expect(
    page.getByRole("heading", { name: "Ask your inbox" }),
  ).toBeVisible();
  await expect(
    page.getByText("Research a public topic", { exact: true }),
  ).toHaveCount(0);
  const sidebar = page.getByRole("navigation", { name: "All pages" });
  await expect(sidebar.getByRole("link")).toHaveCount(15);
  for (const name of [
    "Relationship Graph",
    "Opportunities",
    "Commitments",
    "Analytics",
    "AI Memory",
  ]) {
    await expect(sidebar.getByRole("link", { name, exact: true })).toHaveCount(
      0,
    );
  }
  const views = page.getByRole("navigation", { name: "Related views" });
  await views.getByRole("link", { name: "Reply preferences & memory" }).click();
  await expect(
    page.getByRole("heading", { name: "AI Memory", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Communication preferences" }),
  ).toBeVisible();
  await sidebar.getByRole("link", { name: "Attention Center" }).click();
  await views.getByRole("link", { name: "Commitments" }).click();
  await expect(
    page.getByRole("heading", { name: "Commitments", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/Potential promises from conversations/),
  ).toBeVisible();
  await views.getByRole("link", { name: "Opportunities" }).click();
  await expect(page.getByText(/Review potential offers/)).toBeVisible();
  await page.goto("/#Analytics");
  await expect(
    page.getByRole("heading", { name: "Activity report" }),
  ).toBeVisible();
  await expect(
    views.getByRole("link", { name: "Agent Activity" }),
  ).toBeVisible();
  await page.goto("/#Relationship%20Graph");
  await expect(
    page.getByRole("heading", { name: "Relationship Graph", exact: true }),
  ).toBeVisible();
  await expect(views.getByRole("link", { name: "Contacts" })).toBeVisible();
  await page.getByRole("button", { name: "Search pages" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette.getByRole("link")).toHaveCount(20);
  await page.getByRole("textbox", { name: "Page name" }).fill("AI Memory");
  await expect(
    page
      .getByRole("dialog", { name: "Command palette" })
      .getByRole("link", { name: "AI Memory" }),
  ).toBeVisible();
});

test("integrations hide unconfigured placeholders but retain connection and disconnect controls", async ({
  page,
}) => {
  await fixtures(page);
  await page.goto("/#Integrations");
  await expect(
    page.getByRole("button", { name: "Connect Notion" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Disconnect Slack" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "GitHub · Available" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Export source")).toBeVisible();
});
