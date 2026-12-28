import { test, expect, type Page } from "@playwright/test";
import { staticFixture } from "./uiFixture";
import axe from "axe-core";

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
      path === "/api/session"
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
                : path === "/api/google/labels" || path === "/api/relationships"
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
