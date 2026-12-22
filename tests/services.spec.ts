import { test, expect } from "@playwright/test";
test("local file preview on mobile saves only a reviewed task", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const posts: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      r.url().includes("/api/") &&
      !r.url().endsWith("/login")
    )
      posts.push(r.postData() || "");
  });
  await page.goto("/#Integrations");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByLabel("Export source").selectOption("WhatsApp");
  await page.getByLabel("Choose export").setInputFiles({
    name: "_chat.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "12/12/24, 12:31 - Taylor: Call back\n12/12/24, 12:32 - Dana: Private detail",
    ),
  });
  await page.getByLabel("Search preview").fill("Call");
  await page.getByText("Review as task").click();
  expect(posts.join(" ")).not.toContain("Taylor");
  await page.getByLabel("Review task title").fill("Return call");
  await page.getByText("Save to Tasks").click();
  await expect(page.getByText(/Saved in Tasks/)).toBeVisible();
  expect(posts.join(" ")).not.toMatch(/Private detail|Taylor|Call back/);
  await page.getByText("Clear preview").click();
  await expect(page.getByLabel("Search preview")).toHaveCount(0);
  await page.goto("/#Tasks");
  await expect(page.getByText("Return call", { exact: true })).toBeVisible();
});

test("merges local preview files without uploading or repeating entries", async ({
  page,
}) => {
  await page.goto("/#Integrations");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByLabel("Export source").selectOption("Zoom");
  const csv = (name: string, content: string) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from("Topic\n" + content),
  });
  await page
    .getByLabel("Choose export")
    .setInputFiles([
      csv("a.csv", "Review\nPlanning"),
      csv("b.csv", "Review\nBudget"),
    ]);
  await expect(page.getByText("3 matches · 3 rows loaded")).toBeVisible();
});
