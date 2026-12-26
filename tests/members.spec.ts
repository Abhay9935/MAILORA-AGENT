import { expect, test } from "@playwright/test";
test("admin can add and suspend a tester on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#Integrations");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await page.getByLabel("Tester email").fill("browser@example.org");
  await page.getByRole("button", { name: "Add tester" }).click();
  await expect(page.getByText("browser@example.org · Invited")).toBeVisible();
  await page.getByRole("button", { name: "Pause access" }).click();
  await expect(page.getByText("browser@example.org · Paused")).toBeVisible();
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).resolves.toBe(true);
});
test("shows Google sign-in separately from admin login", async ({ page }) => {
  await page.route("**/api/session", (r) =>
    r.fulfill({ json: { google: true, authenticated: false } }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await expect(page.getByLabel("Owner password", { exact: true })).toBeHidden();
  await expect(page.getByText("Admin login")).toHaveCount(0);
  await page.goto("/admin");
  await expect(
    page.getByLabel("Owner password", { exact: true }),
  ).toBeVisible();
});
test("Mailora can be installed and shows an offline page without caching mail", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest.name).toBe("Mailora");
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons)
    expect((await page.request.get(icon.src)).ok()).toBe(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Install Mailora" }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("You’re offline")).toBeVisible();
  await context.setOffline(false);
});

test("on-device answers cite a source without a cloud AI call", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async () => ({
          prompt: async (text: string) =>
            text.includes("Review report") ? "1" : "No source",
          destroy() {},
        }),
      },
    }),
  );
  await page.route("**/api/ai/context", (route) =>
    route.fulfill({
      json: {
        evidence: [
          {
            id: "fixture",
            n: 1,
            subject: "Review report",
            excerpt: "Due Friday",
          },
        ],
        preferences: [],
        paused: false,
      },
    }),
  );
  await page.goto("/#AI%20Assistant");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByRole("button", { name: "Summarize unread messages" }).click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("“Due Friday” [1]")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "[1] Review report" }),
  ).toHaveAttribute("href", "#Smart%20Inbox?message=fixture");
});
test("searches older Gmail with an explicit filter and shows deadlines without a model", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "LanguageModel", { value: undefined }),
  );
  let filter = "";
  await page.route("**/api/ai/context", (r) => {
    filter = r.request().postDataJSON().gmailQuery;
    return r.fulfill({
      json: {
        preferences: [],
        paused: false,
        evidence: [
          {
            id: "old",
            subject: "Workshop",
            n: 1,
            excerpt: "Good morning. Slides are due by Friday.",
          },
        ],
      },
    });
  });
  await page.goto("/#AI%20Assistant");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByLabel("Search Gmail directly").fill("subject:Workshop");
  await page.getByRole("button", { name: "Show deadlines" }).click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/Slides are due by Friday/)).toBeVisible();
  expect(filter).toBe("subject:Workshop");
});

test("switches accounts and displays the new sender after reload", async ({
  page,
}) => {
  let active = "one";
  await page.route("**/api/**", async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname.slice(5);
    if (path === "mailboxes/switch") {
      expect(req.headers()["x-workspace"]).toBe("one");
      active = req.postDataJSON().id;
    }
    const sample: Record<string, unknown> = {
      status: { budget: { limits: {}, counters: {} } },
      session: {
        authenticated: true,
        workspace: active,
        email: active + "@example.org",
      },
      mailboxes:
        active === "one" ? [{ id: "two", email: "two@example.org" }] : [],
      settings: {},
      engine: { items: [], stats: {} },
      "google/status": {
        scopes: ["gmail"],
        email: active + "@example.org",
        configured: true,
        policyReviewed: true,
      },
    };
    await r.fulfill({ json: sample[path] || [] });
  });
  await page.goto("/#Integrations");
  await page.getByRole("button", { name: "Switch to two@example.org" }).click();
  await expect(page.getByText("Using two@example.org")).toBeVisible();
  await page.goto("/#Smart%20Inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  await expect(page.getByText("From two@example.org")).toBeVisible();
});

test("changing a question or retrying a failed AI request needs fresh consent", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(5);
    if (path === "ai/ask") {
      requests++;
      return r.fulfill({ status: 503, json: { error: "Temporary problem" } });
    }
    const data: Record<string, unknown> = {
      session: {
        authenticated: true,
        workspace: "synthetic",
        email: "me@example.org",
      },
      settings: { cloudAI: true },
      ai: { jobs: [], cloud: true, paired: false, used: 0, limit: 20 },
      "google/status": { scopes: ["gmail"] },
    };
    return r.fulfill({ json: data[path] ?? {} });
  });
  await page.goto("/#AI%20Assistant");
  await page.getByLabel("Processing mode").selectOption("cloud");
  const question = page.getByLabel("Question", { exact: true });
  const consent = page.getByLabel(/Allow Workers AI/);
  const ask = page.getByRole("button", { name: "Ask", exact: true });
  await question.fill("First question");
  await consent.check();
  await question.fill("Different question");
  await expect(consent).not.toBeChecked();
  await expect(ask).toBeDisabled();
  await consent.check();
  await ask.click();
  await expect(page.getByText("Temporary problem")).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(ask).toBeDisabled();
  expect(requests).toBe(1);
});
