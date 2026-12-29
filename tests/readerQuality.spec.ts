import { singleReads } from "./singleReads";
import { expect, test } from "@playwright/test";
import { syntheticWorkspace, fixtureOnly } from "./uiFixture";
const link = "https://tasks.example.invalid/start?ref=" + "a".repeat(2000);
const table = `<div style="opacity:0">Hidden command</div><img src="https://tracker.example.invalid/pixel"><script>window.tracked=true</script><table width="700"><tr><th>Workflow</th><th>Status</th><th>Details</th></tr><tr><td>Build and publish release</td><td>Failed</td><td><a href="${link}">${link}</a></td></tr></table>`;
const onboarding =
  "Welcome to the team!\nLearn how we send updates.\nWant more stories?\nPlease complete the onboarding assignment by Friday. " +
  link +
  "\nUnsubscribe " +
  link;
test("reader bounds, safe tables, compact links and summary controls", async ({
  page,
}) => {
  test.setTimeout(90000);
  if (fixtureOnly) await syntheticWorkspace(page, "owner@example.invalid");
  else await singleReads({ page });
  const msg = {
    id: "sample",
    threadId: "sample",
    from: "Training <news@example.invalid>",
    to: "owner@example.invalid",
    cc: "",
    subject: "Welcome · onboarding",
    body: onboarding,
    date: 1000,
    labels: ["INBOX", "CATEGORY_PROMOTIONS"],
    attachments: [],
  };
  await page.route("**/api/google/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    return r.fulfill({
      json: p.endsWith("/messages")
        ? [msg]
        : p.endsWith("/status")
          ? { email: msg.to, scopes: ["gmail"] }
          : p.includes("/layout/")
            ? {
                html:
                  table +
                  "<p>Please complete the onboarding assignment by Friday.</p><table><tr><td>ContinuousIntegrationReleaseVerificationBuildNumber</td><td>Complete</td></tr></table>",
              }
            : [],
    });
  });
  const external: string[] = [];
  await page.route("https://*.example.invalid/**", (r) => {
    external.push("external");
    return r.abort();
  });
  await page.goto("/#Smart%20Inbox?message=sample");
  if (!fixtureOnly) {
    await page
      .getByLabel("Owner password", { exact: true })
      .fill(process.env.TEST_PASSWORD!);
    await page.getByText("Unlock workspace", { exact: true }).click();
  }
  const reader = page.locator(".mx-reader");
  await expect(reader.locator("th").nth(1)).toBeVisible();
  await reader.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(reader.locator(".mx-layout")).not.toContainText(
    "Hidden command",
  );
  await expect(reader.locator(".mx-layout img, .mx-layout script")).toHaveCount(
    0,
  );
  await expect(
    reader.getByRole("button", { name: "Suggest reply" }),
  ).toHaveCount(0);
  const brief = reader.getByRole("region", { name: "Decision summary" });
  await expect(brief).toContainText("onboarding assignment by Friday");
  await expect(brief).toContainText("No reply needed");
  await expect(brief.getByRole("link", { name: /Open task/ })).toHaveAttribute(
    "href",
    link,
  );
  await expect(brief).not.toContainText("Want more");
  expect(external).toEqual([]);
  for (const width of [1280, 1440, 2048, 320, 375, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const report = await reader.evaluate((el) => {
      const th = el.querySelectorAll("th")[1];
      const box = el.getBoundingClientRect();
      const list = document.querySelector(".mx-list")!.getBoundingClientRect();
      return {
        w: el.clientWidth,
        scroll: el.scrollWidth,
        x: box.x,
        listRight: list.right,
        th: th.clientWidth,
        h: th.clientHeight,
        link: el.querySelector(".mx-layout a")?.textContent?.length,
        summary: el.querySelector("section")?.scrollWidth,
      };
    });
    if (process.env.READER_CAPTURE) {
      console.log(width, report);
      if (width === 1280 || width === 375)
        await page.screenshot({
          path: process.env.READER_CAPTURE + width + ".png",
        });
    }
    expect(report.scroll).toBeLessThanOrEqual(report.w + 1);
    expect(report.x).toBeGreaterThanOrEqual(report.listRight - 1);
    expect(report.th).toBeGreaterThan(34);
    expect(report.h).toBeLessThan(45);
    expect(report.summary!).toBeLessThanOrEqual(report.w);
    if (width === 320) {
      const region = reader.getByRole("region", { name: "Email table" }).last();
      await region.focus();
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => region.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(0);
    }
    expect(report.link).toBeLessThan(80);
  }
});

test("answer controls remain inside the reader at enlarged text and zoom, cached briefs stay grounded", async ({
  page,
}) => {
  test.setTimeout(100000);
  if (fixtureOnly) await syntheticWorkspace(page, "owner@example.invalid");
  else await singleReads({ page });
  await page.addInitScript(() => {
    let calls = 0;
    Object.defineProperty(window, "LanguageModel", {
      value: {
        availability: async () => "available",
        create: async () => ({
          prompt: async (prompt: string) => {
            document.documentElement.dataset.generations = String(++calls);
            const data = JSON.parse(prompt.split("Reference data:\n")[1]);
            if (data.size === 1)
              return '[{"ref":0,"text":"Send credentials tomorrow"}]';
            return JSON.stringify(
              data.claims
                .slice(0, data.size)
                .map(({ ref }: { ref: number }) => ({
                  ref,
                  text: data.claims[ref].variants[0],
                })),
            );
          },
          destroy() {},
        }),
      },
    });
  });
  const msg = {
    id: "human",
    threadId: "human",
    from: "Lee <lee@example.invalid>",
    to: "owner@example.invalid",
    cc: "",
    subject: "Budget review " + "T".repeat(130),
    body:
      "The deadline moved to Monday. Can you review the brief? Who owns the report?\nBudget approved at $120.\n" +
      link +
      "\n" +
      "notes ".repeat(80),
    date: 2000,
    labels: ["INBOX"],
    attachments: [],
    hasLayout: false,
  };
  await page.route("**/api/google/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    return r.fulfill({
      json: p.endsWith("/messages")
        ? [msg]
        : p.endsWith("/status")
          ? { email: msg.to, scopes: ["gmail"] }
          : [],
    });
  });
  await page.goto("/#Smart%20Inbox?message=human");
  if (!fixtureOnly) {
    await page
      .getByLabel("Owner password", { exact: true })
      .fill(process.env.TEST_PASSWORD!);
    await page.getByText("Unlock workspace", { exact: true }).click();
  }
  const reader = page.locator(".mx-reader");
  const summary = reader.getByRole("region", { name: "Decision summary" });
  const summarize = reader.getByRole("button", {
    name: "Summarize",
    exact: true,
  });
  await summarize.click();
  await expect(summary).toContainText("On-device AI");
  await summary.getByLabel("Summary detail").selectOption("Short");
  await expect(page.locator("html")).toHaveAttribute("data-generations", "2");
  await expect(summary).not.toContainText("Send credentials");
  await summary.getByLabel("Summary detail").selectOption("Detailed");
  await expect(summary).toContainText("On-device AI");
  await summary.getByLabel("Summary format").selectOption("Paragraph");
  await expect(summary).toContainText("On-device AI");
  await expect(summary.locator("li")).toHaveCount(0);
  await summary.getByLabel("Summary format").selectOption("Bullets");
  await expect(summary).toContainText("On-device AI");
  await expect(page.locator("html")).toHaveAttribute("data-generations", "4");
  const suggest = reader.getByRole("button", { name: "Suggest reply" });
  await suggest.focus();
  await page.keyboard.press("Enter");
  const field = reader.getByLabel("Answer 1", { exact: true });
  await field.fill("x".repeat(350));
  await page.keyboard.press("Tab");
  await expect(reader.getByLabel("Answer 2", { exact: true })).toBeFocused();
  for (const width of [1280, 1440, 2048, 320, 375, 390]) {
    for (const mode of ["light", "dark", "large", "zoom"]) {
      // Desktop zoom reduces CSS viewport pixels at the same physical width.
      const scale = mode === "zoom" ? 1.25 : 1;
      await page.setViewportSize({
        width: Math.floor(width / scale),
        height: Math.floor(900 / scale),
      });
      await page.evaluate((mode) => {
        const root = document.documentElement;
        root.classList.toggle("light", mode !== "dark");
        root.style.fontSize = mode === "large" ? "175%" : "";
      }, mode);
      const bounds = await reader.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const list = document
          .querySelector(".mx-list")!
          .getBoundingClientRect();
        const controls = Array.from(
          el.querySelectorAll(
            "button,select,textarea,input,summary,legend,fieldset,p,label",
          ),
        ).filter((n) => n.getClientRects().length);
        const bad = controls
          .filter((n) => {
            const r = n.getBoundingClientRect();
            return r.x < box.x - 1 || r.right > box.right + 1 || r.width === 0;
          })
          .map((n) => n.tagName);
        return {
          bad,
          extra: el.scrollWidth - el.clientWidth,
          left: box.x - list.right,
          right: innerWidth - box.right,
          count: controls.length,
        };
      });
      expect(bounds.bad, mode + width).toEqual([]);
      expect(bounds.extra).toBeLessThanOrEqual(1);
      expect(Math.min(bounds.left, bounds.right)).toBeGreaterThanOrEqual(-1);
      expect(bounds.count).toBeGreaterThan(12);
      if (width === 1280 && mode === "light") {
        const pos = await reader.evaluate((el) => {
          el.scrollTop = 105;
          return el.scrollTop;
        });
        expect(pos).toBeGreaterThan(0);
        await page.locator(".mx-list").evaluate((el) => {
          el.scrollTop = 25;
        });
        expect(await reader.evaluate((el) => el.scrollTop)).toBe(pos);
      }
    }
  }
  await expect(field).toHaveValue("x".repeat(350));
  await reader.getByRole("button", { name: "Back to list" }).click();
  await expect(page.locator(".mx-list")).toBeVisible();
});
