import { test, expect } from "@playwright/test";
test("private workspace, keyboard navigation, emergency pause and erasure", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  expect((await request.get("/api/settings")).status()).toBe(401);
  expect(
    (
      await request.post("/api/login", { data: { password: "invalid" } })
    ).status(),
  ).toBe(403);
  await page.goto("/");
  const capture = async (name: string) => {
    if (process.env.CAPTURE)
      await page.screenshot({ path: "docs/screens/" + name + ".png" });
  };
  await page.getByText("Unlock workspace").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "light");
  await capture("login");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Welcome to Mailora")).toBeVisible();
  const route = "/api/reads?path=/settings&path=/priority";
  const workspace = { "X-Workspace": "admin" };
  expect((await request.get(route, { headers: workspace })).status()).toBe(401);
  expect((await page.request.get(route)).status()).toBe(400);
  expect(
    (
      await page.request.get(route, { headers: { "X-Workspace": "other" } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await page.request.get(route + "&path=/members", { headers: workspace })
    ).status(),
  ).toBe(400);
  const grouped = await page.request.get(route, { headers: workspace });
  expect(grouped.headers()["cache-control"]).toBe("no-store");
  expect(await grouped.json()).toEqual({
    "/settings": await (await page.request.get("/api/settings")).json(),
    "/priority": await (await page.request.get("/api/priority")).json(),
  });
  const index = await page.request.get("/api/ai/context-index", {
    headers: workspace,
  });
  expect(await index.json()).toEqual({ ids: [], paused: false });
  const usage = await (await page.request.get("/api/status")).json();
  expect(usage.budget.counters.requests).toBeGreaterThan(0);
  expect(usage.budget.counters.reads).toBeGreaterThan(0);
  await capture("dashboard");
  const toggle = page.getByRole("button", { name: "Change theme" });
  await expect(root).toHaveCSS("color-scheme", "light");
  await toggle.click();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.reload();
  await expect(toggle).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await toggle.click();
  await expect(root).toHaveCSS("color-scheme", "light");
  expect((await request.get("/cdn-cgi/handler/scheduled")).ok()).toBe(true);
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/status")).json()).scheduler
          ?.failed,
    )
    .toEqual([]);

  const r = page.request;
  const post = (path: string, data: any) =>
    r.post("/api/" + path, { data, headers });
  expect(
    (
      await r.post("/api/settings", {
        data: { paused: true },
        headers: { Origin: "https://example.invalid" },
      })
    ).status(),
  ).toBe(403);
  expect((await post("settings", { owner: "other" })).status()).toBe(400);
  expect((await post("erase", { confirm: "ERASE" })).status()).toBe(409);
  const responses = await Promise.all([
    post("settings", { mode: "Shadow" }),
    post("settings", { cloudAI: false }),
  ]);
  expect(responses.every((r) => r.ok())).toBe(true);
  expect((await (await r.get("/api/settings")).json()).mode).toBe("Shadow");
  await page.keyboard.press("Control+k");
  await page.getByLabel("Page name").fill("Agent Control");
  await page.keyboard.press("Enter");
  await page
    .getByText("Background processing", { exact: false })
    .first()
    .waitFor();
  await capture("agents");
  await page.locator("header").getByRole("button", { name: /Pause/ }).click();
  await expect(page.getByText(/Agents paused/)).toBeVisible();
  expect((await post("memory", { text: "Use brief replies" })).ok()).toBe(true);
  const [record] = await (await r.get("/api/memory")).json();
  expect(
    (await post("memory", { id: record.id, text: "Use formal English" })).ok(),
  ).toBe(true);
  expect((await (await r.get("/api/memory")).json())[0].text).toBe(
    "Use formal English",
  );
  expect((await post("erase", { confirm: "ERASE" })).ok()).toBe(true);
  expect((await r.get("/api/memory")).status()).toBe(401);
  expect(
    (await post("login", { password: process.env.TEST_PASSWORD })).ok(),
  ).toBe(true);
  expect(await (await r.get("/api/memory")).json()).toEqual([]);
});
