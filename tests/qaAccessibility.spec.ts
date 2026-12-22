import { expect, test, type Request } from "@playwright/test";
import axe from "axe-core";

// Use the real Worker, real browser styles and the same D1 sandbox as the other
// journeys. No app-side injection, route interception or rule exceptions.
for (const width of [1440, 390]) {
  test("WCAG A and AA scan at " + width + "px", async ({ page }, info) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript({ content: axe.source });
    const active = new Set<Request>();
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) active.add(r);
    });
    page.on("requestfinished", (r) => active.delete(r));
    page.on("requestfailed", (r) => active.delete(r));
    const audit = async (name: string) => {
      await expect
        .poll(() => active.size, { timeout: 15000, intervals: [60, 120, 200] })
        .toBe(0);
      await page.evaluate(() => document.fonts.ready);
      const { failures, manual, passed } = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
          },
          resultTypes: ["violations", "incomplete"],
        });
        return {
          failures: result.violations.flatMap((rule) =>
            rule.nodes.map((n) => [
              rule.id,
              n.target.join(" "),
              n.failureSummary,
            ]),
          ),
          manual: result.incomplete.map((rule) => [
            rule.id,
            rule.nodes.map((node) => node.target.join(" ")),
          ]),
          passed: result.passes.length,
        };
      });
      if (process.env.AXE_REPORT)
        console.log(JSON.stringify({ width, name, passed, manual, failures }));
      await info.attach(name, {
        contentType: "application/json",
        body: JSON.stringify({ failures, manual, passed }),
      });
      expect(passed, name).toBeGreaterThan(0);
      expect.soft(failures, name).toEqual([]);
    };
    await page.goto("/");
    const pwd = page.getByLabel("Owner password", { exact: true });
    await expect(pwd).toBeVisible();
    await audit("Sign in");
    await pwd.focus();
    await page.keyboard.press("Tab");
    const toggle = page.getByRole("button", {
      name: "Toggle password visibility",
    });
    await expect(toggle).toBeFocused();
    await toggle.press("Space");
    await expect(pwd).toHaveAttribute("type", "text");
    await toggle.press("Space");
    await expect(pwd).toHaveAttribute("type", "password");
    await pwd.fill(process.env.TEST_PASSWORD!);
    await pwd.press("Enter");
    await page
      .getByRole("heading", { name: "Command Center", exact: true })
      .waitFor();
    const sidebar = page.locator(".sidebar");
    const destinations = await sidebar.locator("a").allTextContents();
    expect(destinations.length).toBeGreaterThanOrEqual(22);
    for (const title of destinations) {
      await test.step(title, async () => {
        await page.goto("/#" + encodeURIComponent(title));
        await expect(
          page.getByRole("heading", { level: 1, name: title, exact: true }),
        ).toBeVisible();
        await expect(page.getByText("Loading workspace…")).toHaveCount(0);
        await audit(title + " · dark");
        const theme = page.getByRole("button", { name: "Change theme" });
        await theme.click();
        await expect(page.locator("html")).toHaveClass(/light/);
        await audit(title + " · light");
        await theme.click();
        await expect(page.locator("html")).not.toHaveClass(/light/);
      });
    }
  });
}
