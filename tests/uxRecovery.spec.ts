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

test("assistant keeps the last answer and question on a failed retry", async ({
  page,
}) => {
  await fixtures(page);
  await page.addInitScript(() =>
    Object.defineProperty(window, "LanguageModel", { value: undefined }),
  );
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  let calls = 0;
  await page.route("**/api/ai/context", async (route) => {
    if (++calls === 1)
      return route.fulfill({
        json: {
          paused: false,
          evidence: [
            {
              id: "demo",
              n: 1,
              subject: "Spring plan",
              excerpt: "Review due Friday.",
            },
          ],
        },
      });
    await pending;
    return route.fulfill({
      status: 503,
      json: { error: "Temporarily unavailable" },
    });
  });
  await page.goto("/#AI%20Assistant");
  const ask = page.getByRole("button", { name: "Ask", exact: true });
  const input = page.getByLabel("Question", { exact: true });
  await page.getByRole("button", { name: "Summarize unread messages" }).click();
  await expect(input).toBeFocused();
  await ask.click();
  const source = page.getByRole("link", { name: "[1] Spring plan" });
  await expect(source).toBeVisible();
  await input.fill("Show deadlines");
  await ask.click();
  try {
    await expect(input).not.toBeEditable();
    await expect(page.getByLabel("Processing mode")).toBeDisabled();
    await expect(source).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole("alert")).toContainText(
    "Temporarily unavailable",
  );
  await expect(input).toHaveValue("Show deadlines");
  await expect(input).toBeEditable();
  await expect(source).toBeVisible();
  expect(calls).toBe(2);
});

test("tablet folders and keyboard aliases stay reachable", async ({ page }) => {
  await fixtures(page);
  await page.goto("/#Smart%20Inbox");
  const folder = page.getByLabel("Mail folder", { exact: true });
  for (const width of [768, 820, 901, 1024, 1100]) {
    await page.setViewportSize({ width, height: 768 });
    await expect(folder).toBeVisible();
    expect(
      await page
        .locator(".mx-folders")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Control+k");
  await page.getByLabel("Page name").fill("reply preferences");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".palette a:focus")).toHaveText("AI Memory");
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toHaveText("AI Memory");
});

test("a failed delivery keeps the frozen composer editable for review", async ({
  page,
}) => {
  await fixtures(page);
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/google/send", async (route) => {
    await pending;
    return route.fulfill({
      status: 503,
      json: { error: "Delivery unavailable" },
    });
  });
  await page.goto("/#Smart%20Inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("TO", { exact: true }).fill("demo@example.org");
  await editor.getByLabel("Subject", { exact: true }).fill("Spring plan");
  const message = editor.getByLabel("Message", { exact: true });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect((await message.boundingBox())!.height).toBeGreaterThanOrEqual(116);
    const upload = editor.locator("input[type=file]").last();
    await upload.scrollIntoViewIfNeeded();
    const box = (await upload.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(
      (await editor.locator(".mx-compose-actions").boundingBox())!.y + 1,
    );
    expect(
      await editor
        .locator("form")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await message.fill("Please review.");
  page.on("dialog", (d) => d.accept());
  await editor.getByRole("button", { name: "Send", exact: true }).click();
  try {
    await expect(message).toBeDisabled();
    await expect(editor.getByLabel("Subject", { exact: true })).toBeDisabled();
  } finally {
    release();
  }
  await expect(message).toBeEditable();
  await expect(message).toHaveValue("Please review.");
  await expect(editor.getByText(/Check Sent and Outbox/)).toBeVisible();
});

test("activity filters search all pages and reset pagination", async ({
  page,
}) => {
  await fixtures(page);
  const activity = Array.from({ length: 12 }, (_, i) => ({
    at: Date.now() - i * 60000,
    agent: i === 11 ? "Rules" : "Inbox",
    action: "review",
    result: "active",
    reason: "Example " + i,
  }));
  await page.route("**/api/engine", (route) =>
    route.fulfill({ json: { activity, stats: {}, items: [] } }),
  );
  await page.goto("/#Agent%20Activity");
  const rows = page.locator(".wk-timeline > li");
  await expect(rows).toHaveCount(10);
  await page.getByRole("button", { name: "Next", exact: true }).first().click();
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Filter by agent").selectOption("Rules");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Rules");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("Inbox");
});

test("Smart Inbox keeps long unread lists inside their pane without overlapping controls", async ({
  page,
}) => {
  await fixtures(page);
  const messages = Array.from({ length: 150 }, (_, index) => ({
    ...message,
    id: String(index),
    threadId: "thread-" + index,
    subject: "Review request " + index + " " + "detail".repeat(16),
    labels: ["INBOX", "UNREAD", "STARRED"],
  }));
  await page.route("**/api/google/messages", (route) =>
    route.fulfill({ json: messages }),
  );
  await page.goto("/#Smart%20Inbox");
  const list = page.locator(".mx-list");
  const rows = list.locator(".mx-item");
  await expect(rows).toHaveCount(messages.length);
  await expect(rows.first().getByRole("button")).toHaveAccessibleName(
    /Unread.*Starred/,
  );
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1200, 1101, 1440, 390]) {
    await page.setViewportSize({ width, height: width === 1200 ? 965 : 768 });
    const bounds = await list.evaluate((el) => {
      const root = document.documentElement;
      const items = Array.from(el.querySelectorAll(".mx-item"));
      const clear = items.every((item, index) => {
        const label = item.querySelector("label")!.getBoundingClientRect();
        const button = item.querySelector("button")!.getBoundingClientRect();
        const row = item.getBoundingClientRect();
        return (
          label.right <= button.left &&
          button.right <= row.right + 1 &&
          (!index || items[index - 1].getBoundingClientRect().bottom <= row.top)
        );
      });
      el.scrollTop = el.scrollHeight;
      const end = el.scrollTop;
      const lastBottom = items.at(-1)!.getBoundingClientRect().bottom;
      el.scrollTop = 0;
      return {
        clear,
        end,
        lastBottom,
        height: innerHeight,
        pageScroll: root.scrollHeight - innerHeight,
        horizontal: root.scrollWidth - innerWidth,
      };
    });
    expect(bounds.clear).toBe(true);
    expect(bounds.horizontal).toBeLessThanOrEqual(1);
    if (width > 1100) {
      expect(bounds.pageScroll).toBeLessThanOrEqual(1);
      expect(bounds.end).toBeGreaterThan(0);
      expect(bounds.lastBottom).toBeLessThanOrEqual(bounds.height);
    } else {
      expect(bounds.end).toBe(0);
      expect(bounds.pageScroll).toBeGreaterThan(0);
    }
  }
});
