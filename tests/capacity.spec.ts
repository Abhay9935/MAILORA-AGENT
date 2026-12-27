import { test, expect, type Page } from "@playwright/test";

// The request counter advances before the app gets its response. Jumping the
// clock at that point can skip the next timer or time out a healthy request.
async function waitForCheck(page: Page, trigger: () => Promise<unknown>) {
  await Promise.all([
    page.waitForEvent("requestfinished", (request) =>
      request.url().endsWith("/api/google/check-new"),
    ),
    trigger(),
  ]);
}

test("an idle inbox keeps fast alerts without repeated full inbox reads", async ({
  page,
}) => {
  await page.clock.install();
  const counts: Record<string, number> = {};
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    counts[path] = (counts[path] ?? 0) + 1;
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "google/status": {
        email: "test@example.org",
        scopes: ["gmail"],
        configured: true,
        push: true,
        fast: true,
      },
      "google/check-new": { checked: true, changed: counts[path] === 3 },
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  await waitForCheck(page, () => page.goto("/#Smart%20Inbox"));
  await expect.poll(() => counts["google/messages"]).toBe(1);
  await expect.poll(() => counts["google/check-new"]).toBe(1);
  await waitForCheck(page, () => page.clock.fastForward(30100));
  await expect.poll(() => counts["google/check-new"]).toBe(2);
  expect(counts["google/messages"]).toBe(1);
  await waitForCheck(page, () => page.clock.fastForward(30100));
  await expect.poll(() => counts["google/messages"]).toBe(2);
  expect(counts["google/labels"]).toBe(1);
  expect(counts.engine).toBe(1);
});

test("type to filter memory, submit to search Gmail and only reload labels after creation", async ({
  page,
}) => {
  const paths: string[] = [];
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    paths.push(path);
    const mail = {
      labels: ["INBOX"],
      date: 1,
      from: "Pat",
      to: "Me",
      attachments: [],
      body: "hello",
    };
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "google/status": { scopes: ["gmail"], configured: true },
      "google/messages": [
        { ...mail, id: "1", subject: "Invoice", body: "Tuesday" },
        { ...mail, id: "2", subject: "Workshop" },
      ],
      "google/search": {
        messages: [{ ...mail, id: "3", subject: "Older mail result" }],
      },
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  await page.goto("/#Smart%20Inbox");
  const input = page.getByLabel("Search Gmail", { exact: true });
  await expect(page.getByLabel("Select Workshop")).toBeVisible();
  await page.getByLabel("Select Workshop").check();
  await input.fill("TUESDAY");
  await expect(page.getByLabel("Select Invoice")).toBeVisible();
  await expect(page.getByLabel("Select Workshop")).toHaveCount(0);
  await expect(page.getByText("Clear 1 selected")).toHaveCount(0);
  expect(paths).not.toContain("google/search");
  await input.press("Enter");
  await expect(page.getByLabel("Select Older mail result")).toBeVisible();
  await input.clear();
  await expect(page.getByLabel("Select Workshop")).toBeVisible();
  expect(paths.filter((p) => p === "google/search")).toHaveLength(1);
  expect(paths.filter((p) => p === "google/messages")).toHaveLength(1);
  page.once("dialog", (d) => d.accept("Research"));
  paths.length = 0;
  await page.getByText("New label", { exact: true }).click();
  await expect.poll(() => paths).toEqual(["google/labels", "google/labels"]);
});

test("switching folders cancels a slow search and overlapping pages show each message once", async ({
  page,
}) => {
  const message = {
    id: "one",
    subject: "First match",
    from: "A",
    to: "B",
    date: 1,
    labels: ["INBOX"],
    body: "sample",
    attachments: [],
  };
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.slice(5);
    if (path === "google/search") {
      if (url.searchParams.get("q") === "slow") await waiting;
      return r.fulfill({
        json: url.searchParams.get("page")
          ? {
              messages: [
                message,
                { ...message, id: "two", subject: "Second match" },
              ],
            }
          : { messages: [message], nextPageToken: "next" },
      });
    }
    const payload: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.invalid",
      },
      "google/status": { scopes: ["gmail"], configured: true },
      "google/messages": [message],
      settings: {},
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: payload[path] ?? [] });
  });
  await page.goto("/#Smart%20Inbox");
  const input = page.getByLabel("Search Gmail", { exact: true });
  await input.fill("slow");
  const start = page.waitForRequest((r) => r.url().includes("/google/search?"));
  const cancelled = page.waitForEvent("requestfailed", (r) =>
    r.url().includes("/google/search?"),
  );
  await input.press("Enter");
  await start;
  const sent = page.getByRole("button", { name: "Sent", exact: true });
  await sent.click();
  release();
  await cancelled;
  await expect(sent).toHaveAttribute("aria-current", "true");
  await expect(input).toBeEnabled();
  await input.fill("match");
  await input.press("Enter");
  await page.getByText("Load more", { exact: true }).click();
  await expect(page.getByLabel("Select Second match")).toBeVisible();
  await expect(page.getByLabel("Select First match")).toHaveCount(1);
});
test("a recent fast check replaces a timer check and failed checks restore it", async ({
  page,
}) => {
  await page.clock.install();
  let sessions = 0,
    checks = 0,
    fail = false;
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    if (path === "session") sessions++;
    if (path === "google/check-new") {
      checks++;
      if (fail) return r.fulfill({ status: 503, json: { error: "busy" } });
    }
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "google/status": {
        scopes: ["gmail"],
        configured: true,
        push: true,
        fast: true,
      },
      "google/check-new": { checked: true, changed: false },
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  await waitForCheck(page, () => page.goto("/#Smart%20Inbox"));
  await expect.poll(() => checks).toBe(1);
  for (let i = 2; i <= 5; i++) {
    await waitForCheck(page, () => page.clock.fastForward(30100));
    await expect.poll(() => checks).toBe(i);
  }
  expect(sessions).toBe(1);
  await page.clock.fastForward(31000);
  expect(checks).toBe(5);
  fail = true;
  await page.clock.fastForward(91000);
  await expect.poll(() => sessions).toBe(2);
});

test("signing out clears the other tab's in-memory inbox", async ({
  page,
  context,
}) => {
  let signedIn = true;
  await context.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    if (path === "logout") signedIn = false;
    const data: Record<string, unknown> = {
      session: signedIn
        ? { authenticated: true, workspace: "abc", email: "test@example.org" }
        : { authenticated: false },
      "google/status": { scopes: ["gmail"], configured: true },
      "google/messages": [
        {
          labels: ["INBOX"],
          date: 1,
          from: "Pat",
          body: "hello",
          id: "1",
          subject: "Sample private message",
        },
      ],
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  const second = await context.newPage();
  for (const tab of [page, second]) {
    await tab.goto("/#Smart%20Inbox");
    await expect(tab.getByLabel("Select Sample private message")).toBeVisible();
  }
  await second.getByRole("button", { name: "Sign out", exact: true }).click();
  for (const tab of [page, second]) {
    await expect(
      tab.getByLabel("Owner password", { exact: true }),
    ).toBeVisible();
    await expect(tab.getByText("Sample private message")).toHaveCount(0);
  }
});

test("visible tabs share Gmail checks and take over when the first closes", async ({
  page,
  context,
}) => {
  let checks = 0,
    reads = 0;
  await context.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    if (path === "google/check-new") checks++;
    if (path === "google/messages") reads++;
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "google/status": {
        scopes: ["gmail"],
        configured: true,
        push: true,
        fast: true,
      },
      "google/check-new": { checked: true, changed: checks === 2 },
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  await page.goto("/#Smart%20Inbox");
  await expect.poll(() => checks).toBe(1);
  const second = await context.newPage();
  await second.goto("/#Smart%20Inbox");
  await expect.poll(() => reads).toBe(2);
  await second.waitForTimeout(350);
  expect(checks).toBe(1);
  await page.close();
  await expect.poll(() => checks).toBe(2);
  await expect.poll(() => reads).toBe(3);
});

test("a verified quiet inbox reuses mail, then falls back after a failed check", async ({
  page,
}) => {
  await page.clock.install();
  let checks = 0,
    reads = 0,
    failed = false;
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    if (path === "google/messages") reads++;
    if (path === "google/check-new") {
      checks++;
      if (failed) return r.fulfill({ status: 503, json: { error: "busy" } });
    }
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "google/status": {
        scopes: ["gmail"],
        configured: true,
        push: true,
        fast: true,
      },
      "google/check-new": {
        checked: true,
        changed: false,
        unchangedMs: 3600000,
      },
      settings: {},
      priority: { enabled: false, senders: [] },
      snooze: {},
      engine: { items: [], activity: [], stats: {} },
    };
    return r.fulfill({ json: data[path] ?? [] });
  });
  await waitForCheck(page, () => page.goto("/#Smart%20Inbox"));
  await expect.poll(() => reads).toBe(1);
  await expect.poll(() => checks).toBe(1);
  for (let i = 2; i <= 5; i++) {
    await waitForCheck(page, () => page.clock.fastForward(30100));
    await expect.poll(() => checks).toBe(i);
  }
  await waitForCheck(page, () => page.clock.fastForward(121000));
  await expect.poll(() => checks).toBe(6);
  await page.clock.fastForward(65000);
  await page.waitForTimeout(150);
  expect(reads).toBe(1);
  failed = true;
  await waitForCheck(page, () => page.clock.fastForward(121000));
  await expect.poll(() => checks).toBe(7);
  await page.clock.fastForward(180000);
  await expect.poll(() => reads).toBe(2);
});

test("workspace refreshes are grouped on startup and after fifteen minutes", async ({
  page,
}) => {
  await page.clock.install();
  const groups: string[][] = [];
  const paths: string[] = [];
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.slice(4);
    paths.push(path);
    const data: Record<string, unknown> = {
      "/session": {
        authenticated: true,
        batchReads: true,
        workspace: "abc",
        email: "test@example.org",
      },
      "/settings": {},
      "/google/status": { email: "test@example.org", scopes: ["gmail"] },
      "/priority": { enabled: false, senders: [] },
      "/snooze": {},
      "/engine": { items: [], activity: [], stats: {} },
    };
    if (path === "/reads") {
      const keys = url.searchParams.getAll("path").sort();
      groups.push(keys);
      return r.fulfill({
        json: Object.fromEntries(keys.map((key) => [key, data[key]])),
      });
    }
    return r.fulfill({ json: data[path] ?? [] });
  });
  await page.goto("/#Smart%20Inbox");
  await expect(page.locator(".mx-list")).toBeVisible();
  await expect.poll(() => groups.length).toBe(2);
  expect(groups).toEqual([
    ["/google/status", "/settings"],
    ["/engine", "/priority", "/snooze"],
  ]);
  for (let i = 0; i < 3; i++) await page.clock.fastForward(300100);
  await expect.poll(() => groups.length).toBe(3);
  expect(groups[2]).toEqual([
    "/engine",
    "/google/status",
    "/settings",
    "/snooze",
  ]);
  expect(paths).not.toContain("/settings");
});
