import { expect, test } from "@playwright/test";

test("mobile writing keeps notes isolated and waits for paired model output", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(60000);
  expect(baseURL).toBe("http://127.0.0.1:8787");
  expect(process.env.TEST_STORE).toMatch(/^\.wrangler\/e2e-/);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = async (path: string, data: object = {}) => {
    const res = await page.request.post("/api/" + path, {
      headers: { Origin: baseURL! },
      data,
    });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  await owner("login", { password: process.env.TEST_PASSWORD });
  await page.goto("/#AI%20Assistant");
  const task = page.getByLabel("Assistant task");
  await task.selectOption("translate");
  await page.getByLabel("Target language").fill("French");
  await page.getByLabel("Question", { exact: true }).fill("Good evening");
  await expect(
    page.getByRole("button", { name: "Generate", exact: true }),
  ).toBeDisabled();
  const pair = await owner("ai/pair");
  const paired = await request.post("/api/companion/pair", { data: pair });
  expect(paired.ok()).toBe(true);
  const { token } = await paired.json();
  const headers = { Authorization: "Bearer " + token };
  try {
    await page.reload();
    await expect(
      page.locator("summary").filter({ hasText: "Local companion" }),
    ).toContainText("Offline");
    await task.selectOption("compose");
    await page.getByLabel("Writing style").selectOption("formal");
    await expect(page.getByLabel("Processing mode")).toHaveValue("local");
    await page
      .getByLabel("Question", { exact: true })
      .fill("Propose next steps");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    const job = page
      .getByRole("article")
      .filter({ hasText: "Propose next steps" });
    await expect(job).toContainText("Waiting for local companion");
    const claim = await request.post("/api/companion/claim", {
      headers,
      data: {},
    });
    const { messages, id, lease } = await claim.json();
    expect(messages[0].content).toContain("formal");
    expect(JSON.parse(messages[1].content)).toMatchObject({
      question: "Propose next steps",
      evidence: [],
    });
    // Use a controlled companion response. No live generation or email delivery.
    const result = await request.post("/api/companion/result", {
      headers,
      data: { id, lease, answer: "Could we review the next steps?" },
    });
    expect(result.ok()).toBe(true);
    await page.reload();
    await expect(job).toContainText("Could we review the next steps?");
    await expect(
      job.getByRole("button", { name: /Send|Draft reply/ }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await page
      .getByRole("button", { name: "Weekly productivity summary" })
      .click();
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: "Weekly productivity summary" }),
    ).toContainText("Last seven days");
  } finally {
    await owner("ai/revoke");
    await owner("ai/clear");
  }
});
