import type { Page } from "@playwright/test";

// These fixtures intercept individual Google/engine endpoints. Use the
// single-read contract for them, and exercise batching in capacity.spec.ts.
export async function singleReads({ page }: { page: Page }) {
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), batchReads: false },
    });
  });
}
