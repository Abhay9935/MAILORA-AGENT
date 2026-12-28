import { test, expect } from "@playwright/test";
for (const width of [390, 1280]) {
  test(
    "Sample inbox stays separate from Google and the API at " + width,
    async ({ page }) => {
      const requests: string[] = [];
      page.on("request", (r) => {
        const url = new URL(r.url());
        if (url.pathname.startsWith("/api/") || url.hostname !== "127.0.0.1")
          requests.push(url.pathname);
      });
      await page.setViewportSize({ width, height: 830 });
      await page.goto("/demo");
      await expect(page.getByText(/Fictional mail/)).toBeVisible();
      await page.getByPlaceholder("Search sample mail").fill("venue");
      await page.getByRole("button", { name: /Neil Rao/ }).click();
      await page.getByRole("button", { name: "Summarize" }).click();
      await expect(page.locator(".summary")).toContainText("₹12,000");
      await page.getByRole("button", { name: "Draft reply" }).click();
      await expect(page.getByLabel("Reply draft")).not.toHaveValue("");
      await page.getByRole("button", { name: "Create task" }).click();
      await page.getByRole("button", { name: "Tasks (1)" }).click();
      await page.getByRole("button", { name: /Neil Rao/ }).click();
      await page.getByRole("checkbox").check();
      await expect(
        page.getByRole("button", { name: "Tasks (0)" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      expect(requests).toEqual([]);
    },
  );
}
