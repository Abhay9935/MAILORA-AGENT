import { test, expect, type Page } from "@playwright/test";

async function mailbox(page: Page) {
  const email = "member@example.org";
  const state = {
    scopes: [] as string[],
    consent: null as unknown,
    messages: 0,
    error: "",
  };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice(5);
    if (path === "google/messages") state.messages++;
    if (path === "google/connect") {
      state.consent = req.postDataJSON();
      return route.fulfill({ json: { connected: false } });
    }
    if (path === "google/sync") {
      state.error = "Google authorization expired or denied. Reconnect.";
      return route.fulfill({ status: 403, json: { error: "Sync failed" } });
    }
    // An unrelated service failure must not block Gmail recovery.
    if (path === "ai")
      return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    const sample: Record<string, unknown> = {
      session: { authenticated: true, workspace: "member", email },
      settings: {},
      engine: { items: [], stats: {} },
      "google/status": {
        email,
        scopes: state.scopes,
        error: state.error,
        configured: true,
        policyReviewed: true,
      },
    };
    return route.fulfill({ json: sample[path] ?? [] });
  });
  return state;
}

test("an account email alone cannot open the inbox or run a sync", async ({
  page,
}) => {
  const state = await mailbox(page);
  await page.goto("/#Smart%20Inbox");
  await page.getByText("Manage connections →").click();
  const reconnect = page.getByRole("button", { name: "Reconnect Gmail" });
  await expect(reconnect).toBeVisible();
  await expect(page.getByText("Sync now")).toHaveCount(0);
  await expect(page.getByText("Open inbox")).toHaveCount(0);
  expect(state.messages).toBe(0);
  await reconnect.click();
  await expect
    .poll(() => state.consent)
    .toEqual({ scopes: [], reconnect: true });
});

test("new Gmail consent replaces a cached denial on inbox navigation", async ({
  page,
}) => {
  const state = await mailbox(page);
  await page.goto("/#Integrations");
  await expect(
    page.getByText("Reconnect Gmail", { exact: true }),
  ).toBeVisible();
  state.scopes = ["gmail"];
  await page.goto("/#Smart%20Inbox");
  await expect(
    page.getByRole("button", { name: "Compose", exact: true }),
  ).toBeVisible();
  expect(state.consent).toBeNull();
});

test("sync failure rechecks access and offers consent without disconnecting", async ({
  page,
}) => {
  const state = await mailbox(page);
  state.scopes = ["gmail"];
  await page.goto("/#Integrations");
  await page.getByText("Sync now").click();
  await expect(page.getByText(/Google authorization expired/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reconnect Gmail" }),
  ).toBeVisible();
  expect(state.consent).toBeNull();
});

test("manual reconnection preserves selected permissions and requires a click", async ({
  page,
}) => {
  const state = await mailbox(page);
  state.scopes = ["gmail", "calendar"];
  await page.goto("/#Integrations");
  await expect(page.getByText("Open inbox")).toBeVisible();
  expect(state.consent).toBeNull();
  await page.getByRole("button", { name: "Reconnect Gmail" }).click();
  await expect
    .poll(() => state.consent)
    .toEqual({ scopes: ["calendar"], reconnect: true });
});

test("an empty local inbox can fetch older mail directly from Gmail", async ({
  page,
}) => {
  const state = await mailbox(page);
  state.scopes = ["gmail"];
  let searches = 0;
  await page.route("**/api/google/search?*", async (r) => {
    searches++;
    expect(new URL(r.request().url()).searchParams.get("q")).toBe("in:inbox");
    await r.fulfill({
      json: {
        messages: [
          {
            id: "older",
            labels: ["INBOX"],
            subject: "Older review request",
            date: 1,
            from: "Pat",
            to: "Me",
            body: "Please review.",
            attachments: [],
          },
        ],
      },
    });
  });
  await page.goto("/#Smart%20Inbox");
  const search = page.getByRole("button", { name: "Search Gmail inbox" });
  await expect(search).toBeVisible();
  expect(searches).toBe(0);
  await search.click();
  await expect(page.getByLabel("Select Older review request")).toBeVisible();
  expect(searches).toBe(1);
});

test("consent in another tab refreshes an open disconnected inbox", async ({
  page,
  context,
}) => {
  const original = await mailbox(page);
  await page.goto("/#Smart%20Inbox");
  await expect(page.getByText("Check Gmail access")).toBeVisible();
  const callback = await context.newPage();
  const current = await mailbox(callback);
  original.scopes = current.scopes = ["gmail"];
  await callback.goto("/?gmail=connected#Smart%20Inbox");
  await expect(
    callback.getByRole("button", { name: "Compose", exact: true }),
  ).toBeVisible();
  await page.bringToFront();
  await expect(
    page.getByRole("button", { name: "Compose", exact: true }),
  ).toBeVisible();
  expect(original.consent).toBeNull();
});

test("Smart Inbox starts recovery only on request and keeps existing optional grants", async ({
  page,
}) => {
  const state = await mailbox(page);
  state.scopes = ["contacts"];
  await page.goto("/#Smart%20Inbox");
  const action = page.getByRole("button", { name: "Reconnect Gmail" });
  await expect(action).toBeVisible();
  expect(state.consent).toBeNull();
  await action.click();
  await expect
    .poll(() => state.consent)
    .toEqual({ scopes: ["contacts"], reconnect: true });
  await expect(page.getByText(/Gmail connection did not start/)).toBeVisible();
  expect(state.messages).toBe(0);
});

test("an interrupted return from Google tells the user how to recover", async ({
  page,
}) => {
  const state = await mailbox(page);
  await page.goto("/?gmail=browser#Smart%20Inbox");
  await expect(
    page.getByText(/Complete the Google steps in the same browser/),
  ).toBeVisible();
  expect(state.consent).toBeNull();
  expect(state.messages).toBe(0);
});

test("a Google denial explains the approval block without automatic retry", async ({
  page,
}) => {
  const state = await mailbox(page);
  await page.goto("/?gmail=denied#Smart%20Inbox");
  await expect(page.getByText(/Google returned access_denied/)).toBeVisible();
  await page.getByText("Manage connections →").click();
  await expect(page.getByText(/Google returned access_denied/)).toBeVisible();
  expect(state.consent).toBeNull();
  expect(state.messages).toBe(0);
});
