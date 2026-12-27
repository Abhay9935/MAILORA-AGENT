import { expect, test, type Page, type Locator } from "@playwright/test";
import axe from "axe-core";
import { singleReads } from "./singleReads";

test.use({
  hasTouch: true,
  viewport: { width: 320, height: 640 },
  reducedMotion: "reduce",
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: axe.source });
});

async function audit(page: Page, state: string) {
  const result = await page.evaluate(async () => {
    await document.fonts.ready;
    const scanner = (window as typeof window & { axe: typeof axe }).axe;
    const report = await scanner.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      violations: report.violations.map(({ id, nodes }) => [
        id,
        nodes.map((node) => node.target),
      ]),
    };
  });
  expect.soft(result, state).toEqual({ overflow: 0, violations: [] });
}

async function checkTarget(target: Locator) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(
    Math.min(box!.width, box!.height),
    await target.evaluate((e) => e.outerHTML.slice(0, 95)),
  ).toBeGreaterThanOrEqual(44);
}

async function login(page: Page, baseURL: string) {
  const response = await page.request.post("/api/login", {
    headers: { Origin: baseURL },
    data: { password: process.env.TEST_PASSWORD },
  });
  expect(response.ok()).toBe(true);
}

test("mobile sign-in, navigation dialog, keyboard focus and page search", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000);
  await page.goto("/");
  await checkTarget(
    page.getByRole("button", { name: "Toggle password visibility" }),
  );
  await audit(page, "Owner login");
  await login(page, baseURL!);
  await page.reload();
  await expect(page.getByText("Welcome to Mailora")).toBeVisible();
  const trigger = page.getByRole("button", { name: "Navigation", exact: true });
  for (const item of await page
    .locator(".bar button:visible, .quick-nav :is(a,button)")
    .all())
    await checkTarget(item);
  await trigger.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Navigation" });
  await expect(
    drawer.getByRole("button", { name: "Close navigation" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drawer.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Control+k");
  await expect(page.locator(".palette")).toBeHidden();
  await audit(page, "Menu");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.getByRole("button", { name: "Menu", exact: true }).tap();
  await drawer.getByRole("link", { name: "Settings" }).tap();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Page name")).toBeFocused();
  await page.getByLabel("Page name").fill("calendar");
  await page.keyboard.press("Enter");
  await expect(page.locator(".quick-nav [aria-current]")).toHaveText(
    "Calendar",
  );
  await page.getByText(/Manage connections/).waitFor();
  await audit(page, "Disconnected calendar");
  await trigger.tap();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(drawer).toBeHidden();
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.getByRole("button", { name: "Change theme" }).click();
  await audit(page, "Desktop dark calendar");
});

test("mobile mail selection, reading, return position and composing", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000);
  await singleReads({ page });
  await login(page, baseURL!);
  const messages = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    threadId: String(i),
    from: "Test sender <sender@example.org>",
    labels: ["INBOX", "UNREAD"],
    subject: "Project review " + i,
    date: Date.now() - i * 60000,
    body: "Review the latest version together.",
    attachments: [],
    to: "test@example.org",
    cc: "",
  }));
  await page.route("**/api/google/**", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop();
    return route.fulfill({
      json:
        key === "status"
          ? { email: "test@example.org", scopes: ["gmail"] }
          : key === "messages"
            ? messages
            : [],
    });
  });
  await page.goto("/");
  await page.locator(".quick-nav").getByRole("link", { name: "Inbox" }).tap();
  const picker = page.getByRole("combobox", { name: "Mail folder" });
  await checkTarget(picker);
  await picker.selectOption("STARRED");
  await expect(
    page.getByText("No messages here.", { exact: false }),
  ).toBeVisible();
  await picker.selectOption("INBOX");
  const row = page.locator(".mx-item").nth(7);
  const label = row.locator("label");
  const button = row.getByRole("button");
  await checkTarget(label);
  await expect(button).toHaveAccessibleName(/Unread/);
  await label.tap({ position: { x: 4, y: 5 } });
  await expect(row.getByRole("checkbox")).toBeChecked();
  await label.tap();
  await audit(page, "Inbox");
  await button.tap();
  const back = page.getByRole("button", { name: "Back to list" });
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport({ ratio: 1 });
  await audit(page, "Message");
  await page.getByRole("button", { name: "Menu", exact: true }).tap();
  await page.keyboard.press("Escape");
  await expect(back).toBeVisible();
  await back.tap();
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Compose", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Compose message" });
  await checkTarget(dialog.getByRole("button", { name: "Close" }));
  await expect(dialog.locator("textarea").first()).toHaveCSS(
    "font-size",
    "16px",
  );
  await audit(page, "Compose");
  await page.setViewportSize({ width: 640, height: 320 });
  await expect(page.locator(".quick-nav")).toBeHidden();
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

for (const width of [320, 1280]) {
  test(`workspace pages reflow in both themes at ${width}px`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(180000);
    await login(page, baseURL!);
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/");
    await expect(page.getByText("Welcome to Mailora")).toBeVisible();
    const routes = await page.locator("#sidebar nav a").allTextContents();
    expect(routes).toHaveLength(20);
    for (const theme of ["light", "dark"]) {
      if (theme === "dark")
        await page.getByRole("button", { name: "Change theme" }).click();
      await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
      for (const route of routes) {
        await test.step(theme + " · " + route, async () => {
          await page.goto("/#" + encodeURIComponent(route));
          await expect(page.locator("main > h1")).toHaveText(route);
          await expect(
            page
              .locator("main")
              .getByText(
                /^(Loading |Opening your workspace|Checking Google access)/,
              )
              .first(),
          ).toBeHidden();
          await audit(page, route + " " + theme);
        });
      }
    }
  });
}
