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
  await page.getByLabel("Page name").fill("unmatched name");
  await expect(page.getByText(/No matching pages/)).toBeVisible();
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
  const modified: string[][] = [];
  await page.route("**/api/google/**", (route) => {
    if (route.request().url().endsWith("/modify"))
      modified.push(route.request().postDataJSON().ids);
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
  const other = page.locator(".mx-item button").nth(1);
  await other.tap();
  await expect(page.locator(".mx-reader")).not.toContainText(
    "Clear 1 selected",
  );
  await page.getByRole("button", { name: "Mark as read", exact: true }).tap();
  await expect.poll(() => modified).toEqual([["1"]]);
  await page.goBack();
  await expect(other).toBeFocused();
  await expect(row.getByRole("checkbox")).not.toBeChecked();
  await other.tap();
  await page.locator(".quick-nav").getByRole("link", { name: "Inbox" }).tap();
  await expect(other).toBeFocused();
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
  await expect(dialog.locator("textarea").first()).toBeInViewport({ ratio: 1 });
  await dialog.getByText("Cc and Bcc").tap();
  await expect(dialog.getByLabel("BCC", { exact: true })).toBeVisible();
  await audit(page, "Compose");
  await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 640, height: 320 });
  await expect(page.locator(".quick-nav")).toBeHidden();
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Compose", exact: true }),
  ).toBeFocused();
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
    // Sidebar now contains only primary workflows. The command palette still
    // exposes every route, including related views; continue auditing all 20.
    await expect(page.locator("#sidebar nav a")).toHaveCount(15);
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    const routes = await palette.getByRole("link").allTextContents();
    expect(routes).toHaveLength(20);
    expect(new Set(routes).size).toBe(20);
    await palette.getByRole("button", { name: "Close" }).click();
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
          if (width === 320 && theme === "light") {
            // Resize actual text independently of the viewport. Snapshot
            // computed sizes first to avoid multiplying inherited sizes twice.
            const layout = await page.evaluate(() => {
              const nodes = Array.from(
                document.querySelectorAll<HTMLElement>("body *"),
              ).filter((el) => el instanceof HTMLElement && el.clientWidth > 0);
              const original = nodes.map((el) => el.style.fontSize);
              const sizes = nodes.map((el) =>
                parseFloat(getComputedStyle(el).fontSize),
              );
              try {
                nodes.forEach((el, i) => {
                  el.style.fontSize = 2 * sizes[i] + "px";
                });
                return {
                  width: document.documentElement.scrollWidth,
                  overlap: Array.from(
                    document.querySelectorAll(".quick-nav > *"),
                  ).some(
                    (el) =>
                      el.scrollWidth > el.clientWidth + 1 ||
                      el.scrollHeight > el.clientHeight + 1,
                  ),
                };
              } finally {
                nodes.forEach((el, i) => {
                  el.style.fontSize = original[i];
                });
              }
            });
            expect
              .soft(layout, route + " at 200% text")
              .toEqual({ width: 320, overlap: false });
          }
        });
      }
    }
  });
}

test("connected calendar and contacts fit narrow screens and announce names", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000);
  await singleReads({ page });
  await login(page, baseURL!);
  const messages = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    threadId: String(i),
    from: "Alex " + i + " <alex" + i + "@example.org>",
    labels: ["INBOX"],
    subject: "Review " + i,
    date: Date.now() - i * 60000,
    body: "Review",
    attachments: [],
    to: "me@example.org",
    cc: "",
  }));
  await page.route("**/api/google/**", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop();
    return route.fulfill({
      json:
        key === "status"
          ? { email: "me@example.org", scopes: ["gmail", "calendar"] }
          : key === "messages"
            ? messages
            : [],
    });
  });
  await page.goto("/#Calendar");
  await expect(page.locator(".mx-grid > div")).toHaveCount(7);
  const tools = page.locator(".mx-calendar-tools");
  const positions = await tools
    .locator("button[aria-label],input[type=date]")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().top));
  expect(positions).toHaveLength(3);
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(4);
  await tools.getByLabel("View").selectOption("Month");
  await expect(page.locator(".mx-grid > div").first()).toBeVisible();
  await audit(page, "Month calendar");
  const add = tools.getByRole("button", { name: "New event" });
  await add.tap();
  const editor = page.getByRole("dialog", { name: "Create event" });
  await editor.getByLabel("Repeat").selectOption("WEEKLY");
  await editor.getByLabel("Agenda").focus();
  await expect(editor.getByRole("button", { name: "Close" })).toBeInViewport({
    ratio: 1,
  });
  await audit(page, "Recurring event form");
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await page.goto("/#Relationship%20Graph");
  const nodes = page.locator(".rel-map button");
  await expect(nodes).toHaveCount(8);
  for (const button of await nodes.all()) await checkTarget(button);
  await audit(page, "Relationship graph");
  await nodes.nth(2).tap();
  await expect(
    page.getByRole("region", { name: "Contact details" }),
  ).toBeFocused();
  await page.getByRole("button", { name: /Back to people/ }).tap();
  await expect(nodes.nth(2)).toBeFocused();
  await page.goto("/#Contacts");
  await page.getByRole("button", { name: "Add contact" }).tap();
  await audit(page, "Contact editor");
});

test("public information and locked reader pages reflow at 320px", async ({
  page,
}) => {
  test.setTimeout(60000);
  for (const name of [
    "about",
    "privacy",
    "permissions",
    "terms",
    "pricing",
    "reader",
  ]) {
    await page.goto("/" + name);
    await expect(page.locator("h1")).toBeVisible();
    await audit(page, name);
  }
  await expect(
    page.getByText("No saved messages on this device."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove offline copy" }),
  ).toBeHidden();
});
