import { expect, test, type Page, type Request } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Never seed a real mailbox. Each Playwright run gets a private local D1 store.
test.describe.configure({ timeout: 60000 });
test.beforeEach(async ({ page, baseURL }) => {
  expect(
    (
      await page.request.post("/api/login", {
        headers: { Origin: baseURL! },
        data: { password: process.env.TEST_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
});
async function capture(page: Page, name: string) {
  if (process.env.CAPTURE_QA)
    await page.screenshot({ path: "docs/screens/qa-" + name + ".png" });
}

for (const [width, height] of [
  [1440, 900],
  [820, 1180],
  [390, 844],
]) {
  test(
    "workspace navigation and content fit at " + width + "px",
    async ({ page }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height });
      const failures: string[] = [];
      const pending = new Set<Request>();
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/"))
          pending.add(request);
      });
      page.on("requestfinished", (request) => pending.delete(request));
      page.on("requestfailed", (request) => pending.delete(request));
      page.on("pageerror", (error) => failures.push(error.message));
      page.on("response", (r) => {
        if (r.status() >= 500) failures.push(new URL(r.url()).pathname);
      });
      await page.goto("/");
      const sidebar = page.locator(".sidebar");
      const openMenu = async () => {
        if (!(await sidebar.isVisible()))
          await page
            .getByRole("button", { name: "Navigation", exact: true })
            .click();
      };
      await expect(
        page.getByRole("heading", { name: "Command Center", exact: true }),
      ).toBeVisible();
      await openMenu();
      const destinations = await sidebar.getByRole("link").allTextContents();
      expect(destinations.length).toBeGreaterThanOrEqual(21);
      for (const name of destinations) {
        await test.step(name, async () => {
          await openMenu();
          await sidebar.getByRole("link", { name, exact: true }).click();
          const main = page.getByRole("main");
          await expect(
            main.getByRole("heading", { name, exact: true, level: 1 }),
          ).toBeVisible();
          await expect(main.getByText("Loading workspace…")).toHaveCount(0);
          // Same-document navigation does not reset the load state. Wait for
          // the data queries started by this screen before measuring its layout.
          await expect.poll(() => pending.size, { timeout: 15000 }).toBe(0);
          await page.evaluate(() => document.fonts.ready);
          await expect(
            main.locator(":scope > :not(h1):visible").first(),
          ).toBeVisible();
          await expect.soft(main.getByRole("alert"), name).toHaveCount(0);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          );
          expect.soft(overflow, name).toBeLessThanOrEqual(0);
          if (name === "Command Center") await capture(page, String(width));
        });
      }
      expect(failures).toEqual([]);
      await openMenu();
      await sidebar.getByRole("button", { name: "Sign out" }).click();
      await expect(
        page.getByLabel("Owner password", { exact: true }),
      ).toBeVisible({ timeout: 15000 });
      expect((await page.request.get("/api/settings")).status()).toBe(401);
    },
  );
}

test("business owner reviews an out-of-policy quote and closes it without sending", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const title = "Studio equipment " + randomUUID().slice(0, 8);
  const mailWrites: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/api/google/"))
      mailWrites.push(r.url());
  });
  await page.goto("/#Workflows");
  await page.getByText("Track an offer").click();
  await page.getByLabel("Counterparty and scope").fill(title);
  await page.getByLabel("Currency").selectOption("USD");
  await page.getByLabel("Your limit").fill("550");
  await page.getByLabel("Quoted price").fill("583.69");
  await page.getByRole("button", { name: "Track negotiation" }).click();
  const offer = page.getByRole("article").filter({ hasText: title });
  await expect(offer).toContainText("Review required");
  await expect(offer).toContainText("Outside limit by USD 33.69");
  const quotes = async () =>
    (await page.request.get("/api/journeys/quotes")).json();
  const record = (await quotes()).find(
    (q: { title: string }) => q.title === title,
  );
  expect(record).toMatchObject({ review: true, excess: 3369, closed: false });
  await offer.getByLabel("Revised offer").fill("550");
  await offer.getByRole("button", { name: "Record price" }).click();
  await expect(offer).toContainText("Within limit");
  expect(
    (
      await page.request.post("/api/journeys/quotes", {
        headers: { Origin: baseURL! },
        data: { id: record.id, revision: record.revision, action: "close" },
      })
    ).status(),
  ).toBe(409);
  await page.reload();
  await offer.getByText("Quote history").click();
  await expect(offer.locator("details p")).toHaveCount(2);
  await offer.getByRole("button", { name: "Close tracking" }).click();
  await expect(offer).toContainText("Closed");
  page.once("dialog", (d) => d.accept());
  await offer.getByRole("button", { name: "Delete history" }).click();
  await expect(offer).toHaveCount(0);
  expect(await quotes()).not.toContainEqual(
    expect.objectContaining({ id: record.id }),
  );
  expect(mailWrites).toEqual([]);
});

test.use({ timezoneId: "UTC" });
test("student sees a due task in Exam mode and a deterministic deadline answer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = "Submit astronomy assignment " + randomUUID().slice(0, 8);
  const { schedule } = await (await page.request.get("/api/brief")).json();
  const day = new Intl.DateTimeFormat("sv-SE", {
    timeZone: schedule.zone,
  }).format(Date.now() + 86400000);
  await page.goto("/#Tasks");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await dialog.getByLabel("Due ·").fill(day + "T12:00");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page.locator(".wk-entry").filter({ hasText: title }),
  ).toBeVisible();

  const original = (await (await page.request.get("/api/settings")).json())
    .mode;
  await page.goto("/#Settings");
  const modes = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Personal mode" }) })
    .last();
  await modes
    .getByRole("combobox", { name: "Mode", exact: true })
    .selectOption("Exam");
  await modes.getByRole("button", { name: "Save and activate" }).click();
  await expect(modes.getByText("Exam preferences saved.")).toBeVisible();
  expect((await (await page.request.get("/api/settings")).json()).mode).toBe(
    original,
  );
  await page.goto("/#Command%20Center");
  await expect(
    page.getByRole("link", { name: title, exact: true }),
  ).toBeVisible();
  await page.goto("/#AI%20Assistant");
  await page
    .getByRole("button", { name: "What deadlines do I have tomorrow?" })
    .click();
  await expect(page.getByLabel("Processing mode")).toHaveValue("rules");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page.getByText(title + " · active · " + day, { exact: false }),
  ).toBeVisible();
});

test("logged-out worker publishes a daily snapshot after the last page closes and ignores a repeated cron", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  await page.goto("/#Settings");
  await page.getByLabel("Prepare a daily snapshot").check();
  await page.getByLabel("Briefing time", { exact: true }).fill("00:00");
  await page.getByLabel("Briefing time zone").selectOption("Asia/Tokyo");
  await page.getByRole("button", { name: "Save briefing" }).click();
  await expect(page.getByText("Briefing settings saved.")).toBeVisible();
  const current = await (await page.request.get("/api/brief")).json();
  expect(current.schedule).toEqual({
    enabled: true,
    time: "00:00",
    zone: "Asia/Tokyo",
  });
  expect(current.latest).toBeNull();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByLabel("Owner password", { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page.close();
  const run = async () =>
    request.get(
      "/cdn-cgi/handler/scheduled?cron=" +
        encodeURIComponent("12,27,42,57 * * * *"),
    );
  expect((await request.get("/api/brief")).status()).toBe(401);
  expect((await run()).ok()).toBe(true);
  expect(
    (
      await request.post("/api/login", {
        headers,
        data: { password: process.env.TEST_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
  const latest = async () =>
    (await (await request.get("/api/brief")).json()).latest;
  const snapshot = await latest();
  expect(snapshot).toMatchObject({
    zone: "Asia/Tokyo",
    at: expect.any(Number),
  });
  expect((await run()).ok()).toBe(true);
  expect(await latest()).toEqual(snapshot);
  expect(
    (
      await request.post("/api/brief", {
        headers,
        data: { ...current.schedule, enabled: false },
      })
    ).ok(),
  ).toBe(true);
});
