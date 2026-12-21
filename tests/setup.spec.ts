import { expect, test } from "@playwright/test";
test("configure a fresh installation, persist limits, run a briefing and verify all cron lanes", async ({
  page,
  baseURL,
}) => {
  const r = page.request,
    headers = { Origin: baseURL! };
  expect(
    (
      await r.post("/api/login", {
        headers,
        data: { password: process.env.TEST_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
  await page.goto("/");
  await page.getByText(/Workspace setup ·/).click();
  await expect(page.getByText("2. Connect Gmail")).toBeVisible();
  await page.getByRole("button", { name: "Generate now" }).click();
  await expect(page.getByText(/On demand ·/)).toBeVisible();
  await page.goto("/#Agent%20Control%20Center");
  await page.getByLabel("Deliveries per hour").fill("7");
  await page.getByLabel("Cloud requests per day").fill("0");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Permissions saved.")).toBeVisible();
  expect(await (await r.get("/api/settings")).json()).toMatchObject({
    dailyAI: 0,
    hourlySends: 7,
  });
  expect(
    (
      await r.post("/api/settings", { headers, data: { hourlySends: 21 } })
    ).status(),
  ).toBe(400);
  for (const cron of [
    "*/15 * * * *",
    "3,18,33,48 * * * *",
    "6,21,36,51 * * * *",
    "9,24,39,54 * * * *",
    "12,27,42,57 * * * *",
  ]) {
    const response = await r.get(
      "/cdn-cgi/handler/scheduled?cron=" + encodeURIComponent(cron),
    );
    expect(response.ok()).toBe(true);
  }
  const { services } = await (await r.get("/api/status")).json();
  expect(services).toHaveLength(7);
  expect(services.every((s: { state: string }) => s.state === "ok")).toBe(true);
});
