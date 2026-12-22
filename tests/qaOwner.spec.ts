import { expect, test, type Page, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({ timezoneId: "UTC" });
test.describe.configure({ timeout: 60000 });
test.beforeEach(async ({ page, baseURL }) => {
  // The owner is disposable. No external account, mail, or model is attached.
  expect(baseURL).toBe("http://127.0.0.1:8787");
  expect(process.env.TEST_STORE).toMatch(/^\.wrangler\/e2e-/);
  expect(
    (
      await page.request.post("/api/login", {
        headers: { Origin: baseURL! },
        data: { password: process.env.TEST_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
});
const get = async (page: Page, path: string) => {
  const res = await page.request.get("/api/" + path);
  expect(res.ok()).toBe(true);
  return res.json();
};
const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });
const accept = (page: Page) => page.once("dialog", (dialog) => dialog.accept());
const item = async (page: Page, title: string) =>
  (await get(page, "engine")).items.find(
    (entry: { title: string }) => entry.title === title,
  );
const future = (days: number) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 16);

test("owner pauses processing, reviews permissions and confirms a change to Autonomous", async ({
  page,
  baseURL,
}) => {
  const before = await get(page, "settings");
  const original = {
    mode: before.mode,
    paused: before.paused,
    reviewCategories: before.reviewCategories,
  };
  try {
    await page.goto("/#Agent%20Control%20Center");
    const main = page.getByRole("main");
    if (!before.paused) await button(main, "Pause").click();
    await expect(button(main, "Process due work")).toBeDisabled();
    await expect
      .poll(async () => (await get(page, "settings")).paused)
      .toBe(true);
    const mode = (label: string) =>
      main.locator(".wk-mode").filter({ hasText: new RegExp("^" + label) });
    for (const name of ["Shadow", "Assisted", "Manual"]) {
      if ((await get(page, "settings")).mode !== name) await mode(name).click();
      await expect(mode(name)).toHaveAttribute("aria-pressed", "true");
      expect((await get(page, "settings")).mode).toBe(name);
    }
    page.once("dialog", (d) => d.dismiss());
    await mode("Autonomous").click();
    expect((await get(page, "settings")).mode).toBe("Manual");
    await main.getByRole("checkbox", { name: "task", exact: true }).check();
    await button(main, "Save limits").click();
    await expect
      .poll(async () => (await get(page, "settings")).reviewCategories)
      .toContain("task");
    accept(page);
    await mode("Autonomous").click();
    await expect(mode("Autonomous")).toHaveAttribute("aria-pressed", "true");
    expect(await get(page, "settings")).toMatchObject({
      paused: true,
      mode: "Autonomous",
      reviewCategories: expect.arrayContaining(["task"]),
    });
    await mode("Shadow").click();
    await expect(mode("Shadow")).toHaveAttribute("aria-pressed", "true");
    accept(page);
    await button(main, "Resume").click();
    await button(main, "Process due work").click();
    await expect(main.getByText("Processing cycle finished.")).toBeVisible();
    expect(await get(page, "settings")).toMatchObject({
      mode: "Shadow",
      paused: false,
    });
  } finally {
    expect(
      (
        await page.request.post("/api/settings", {
          headers: { Origin: baseURL! },
          data: original,
        })
      ).ok(),
    ).toBe(true);
  }
});

test("local companion enrollment, heartbeat, revoke and canceled code are enforced by D1", async ({
  page,
  request,
}) => {
  await page.goto("/#AI%20Assistant");
  const summary = page
    .locator("summary")
    .filter({ hasText: "Local companion" });
  await summary.click();
  await button(page, "Generate pairing code").click();
  const code = await page.locator("details code").innerText();
  const pair = () => request.post("/api/companion/pair", { data: { code } });
  const paired = await pair();
  expect(paired.ok()).toBe(true);
  const { token } = await paired.json();
  expect((await pair()).status()).toBe(403);
  const claim = () =>
    request.post("/api/companion/claim", {
      headers: { Authorization: "Bearer " + token },
      data: {},
    });
  expect(await get(page, "ai")).toMatchObject({ paired: true, online: false });
  expect((await claim()).ok()).toBe(true);
  expect(await get(page, "ai")).toMatchObject({ paired: true, online: true });
  await page.reload();
  await expect(summary).toContainText("Online");
  await page.getByText("Analyze a trusted attachment locally").click();
  await expect(button(page, "Analyze on companion")).toBeDisabled();
  await expect(
    page.getByText("No supported attachments found in cached mail."),
  ).toBeVisible();
  await page.getByLabel("Processing mode").selectOption("semantic");
  await page
    .getByLabel("Question", { exact: true })
    .fill("Review software design notes");
  await button(page, "Ask").click();
  await expect(page.getByRole("alert")).toContainText(
    "No cached messages available.",
  );
  await page.getByLabel("Processing mode").selectOption("local");
  await summary.click();
  accept(page);
  await button(page, "Revoke").click();
  await expect(summary).toContainText("Not paired");
  expect((await claim()).status()).toBe(403);
  await expect(page.getByLabel("Processing mode")).toHaveValue("rules");
  const asked = page.waitForRequest(
    (r) => r.url().endsWith("/api/ai/ask") && r.method() === "POST",
  );
  await page
    .getByLabel("Question", { exact: true })
    .fill("Show software design notes");
  await button(page, "Ask").click();
  expect((await asked).postDataJSON()).toMatchObject({
    mode: "rules",
    consent: false,
  });
  await expect(
    page.getByRole("article").filter({ hasText: "Show software design notes" }),
  ).toBeVisible();
  expect(await get(page, "ai")).toMatchObject({ paired: false, online: false });
  await button(page, "Generate pairing code").click();
  const fresh = await page.locator("details code").innerText();
  accept(page);
  await button(page, "Revoke").click();
  await expect(page.locator("details code")).toHaveCount(0);
  expect(
    (
      await request.post("/api/companion/pair", { data: { code: fresh } })
    ).status(),
  ).toBe(403);
});

test("owner searches scoped memory, handles stale edits and clears assistant history", async ({
  page,
  baseURL,
}) => {
  const text = "Prefer a concise meeting agenda " + randomUUID().slice(0, 8);
  const contact = "PROJECT@example.com";
  await page.goto("/#AI%20Assistant");
  await button(page, "Show pending commitments").click();
  await button(page, "Ask").click();
  await expect(
    page
      .getByRole("article")
      .filter({ hasText: "Show pending commitments" })
      .first(),
  ).toBeVisible();
  expect((await get(page, "ai")).jobs[0]).toMatchObject({
    state: "rules",
    question: "Show pending commitments",
  });
  await page.goto("/#AI%20Memory");
  await page.getByLabel("Apply to one sender").fill(contact);
  const expires = future(7).slice(0, 10);
  await page.getByLabel("Expire at end").fill(expires);
  await page.getByLabel("Preference", { exact: true }).fill(text);
  accept(page);
  await button(page, "Save preference").click();
  const entry = page.getByRole("article").filter({ hasText: text });
  await expect(entry).toContainText(contact.toLowerCase());
  const record = (await get(page, "memory")).find(
    (m: { text: string }) => m.text === text,
  );
  expect(record).toMatchObject({
    contact: contact.toLowerCase(),
    expires: Date.parse(expires + "T23:59:59Z"),
  });
  await page.getByLabel("Search preferences").fill("nobody@example.invalid");
  await expect(entry).toHaveCount(0);
  await page.getByLabel("Search preferences").fill(contact);
  const newer = text + " with a deadline";
  expect(
    (
      await page.request.post("/api/memory", {
        headers: { Origin: baseURL! },
        data: { id: record.id, version: record.version, text: newer, contact },
      })
    ).ok(),
  ).toBe(true);
  accept(page);
  await button(entry, "Delete preference").click();
  await expect(page.getByRole("alert")).toContainText("Preference changed");
  await button(entry, "Edit preference").click();
  await page.getByLabel("Preference", { exact: true }).fill(text + " stale");
  const stale = page.waitForResponse(
    (r) => r.url().endsWith("/api/memory") && r.request().method() === "POST",
  );
  accept(page);
  await button(page, "Save preference").click();
  await expect(page.getByRole("alert")).toContainText("Preference changed");
  expect((await stale).status()).toBe(409);
  expect((await get(page, "ai")).jobs).toEqual([]);
  await page.reload();
  await expect(entry).toContainText(newer);
  accept(page);
  await button(entry, "Delete preference").click();
  await expect(entry).toHaveCount(0);
  expect(await get(page, "memory")).not.toContainEqual(
    expect.objectContaining({ id: record.id }),
  );
});

test("developer previews a restricted rule and controls a private review workflow", async ({
  page,
}) => {
  const keyword = "Review " + randomUUID().slice(0, 8);
  const title = "Check reviewer notes " + randomUUID().slice(0, 8);
  const d = page.getByRole("dialog");
  await page.goto("/#Automations");
  await button(page, "New automation").click();
  await d
    .getByLabel("Use a sentence")
    .fill("When subject contains " + keyword + ", create task " + title);
  await button(d, "Fill fields for review").click();
  await expect(d.getByLabel("When the subject contains")).toHaveValue(keyword);
  await expect(d.getByLabel("Propose this task")).toHaveValue(title);
  await d.getByText("Conditions and private actions").click();
  await d.getByLabel("Sender address").fill("review@example.com");
  await d.getByLabel("Personal mode").selectOption("Developer");
  await d.getByLabel("Tag this task").fill("code-review");
  await d.getByLabel("Set task due").fill("48");
  await d.getByLabel("Require approval").check();
  await d.getByLabel("Received after").fill(future(2));
  await d.getByLabel("Received before").fill(future(1));
  await expect(button(d, "Create")).toBeDisabled();
  await d.getByLabel("Received before").fill(future(3));
  await expect(
    d.getByText(/cached messages match in Developer mode/),
  ).toBeVisible();
  expect(await item(page, keyword)).toBeUndefined();
  await button(d, "Create").click();
  const rule = page.getByRole("article").filter({ hasText: keyword });
  await expect(rule).toContainText(title);
  expect(await item(page, keyword)).toMatchObject({
    kind: "rule",
    detail: title,
    state: "active",
    rule: {
      approval: true,
      mode: "Developer",
      hours: 48,
      tag: "code-review",
      sender: "review@example.com",
    },
  });
  await button(rule, "Pause").click();
  await expect(button(rule, "Resume")).toBeEnabled();
  expect((await item(page, keyword)).state).toBe("paused");
  await button(rule, "Resume").click();
  await expect(button(rule, "Pause")).toBeEnabled();
  expect((await item(page, keyword)).state).toBe("active");
  accept(page);
  await button(rule, "Cancel").click();
  await expect(rule).toHaveCount(0);
  expect((await item(page, keyword)).state).toBe("cancelled");

  await page.goto("/#Workflows");
  await button(page, "New workflow").click();
  await d.getByLabel("Objective").fill(title);
  await d.getByLabel("Next action").fill("Read review comments");
  const first = future(1);
  await d.getByLabel("Review at").fill(first);
  await button(d, "Create").click();
  const work = page.getByRole("article").filter({ hasText: title });
  await expect(work).toBeVisible();
  expect(await item(page, title)).toMatchObject({
    kind: "workflow",
    state: "active",
    due: Date.parse(first + "Z"),
  });
  await button(work, "Edit").click();
  await d.getByLabel("Next action").fill("Verify revised test plan");
  await button(d, "Save changes").click();
  await expect(work).toContainText("Verify revised test plan");
  expect((await item(page, title)).detail).toBe("Verify revised test plan");
  await button(work, "Snooze").click();
  const second = future(2);
  await d.getByLabel("Snooze until").fill(second);
  await button(d, "Snooze").click();
  await expect(button(work, "Resume")).toBeEnabled();
  expect(await item(page, title)).toMatchObject({
    state: "snoozed",
    due: Date.parse(second + "Z"),
  });
  await button(work, "Resume").click();
  await expect(button(work, "Complete")).toBeEnabled();
  expect((await item(page, title)).state).toBe("active");
  await button(work, "Complete").click();
  await expect(work).toHaveCount(0);
  await button(page, "History").click();
  await expect(work).toContainText("completed");
  expect((await item(page, title)).state).toBe("completed");
});

test("dashboard question stays private until submitted and approved feedback is scoped", async ({
  page,
}) => {
  const question = "Show tasks for review " + randomUUID().slice(0, 8);
  const correction = "Mention the reviewer first " + randomUUID().slice(0, 8);
  const before = await get(page, "ai");
  // Simulate a policy-blocked Web Storage API. Keep cookies and D1 real.
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("Storage blocked", "SecurityError");
        },
      });
  });
  await page.goto("/");
  const home = page.getByLabel("Ask about your inbox");
  await home.fill(question);
  await home.press("Enter");
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
    question,
  );
  expect((await get(page, "ai")).jobs).toEqual(before.jobs);
  await button(page, "Ask").click();
  const job = page.getByRole("article").filter({ hasText: question });
  await expect(job).toContainText("Recent workspace items");
  const saved = (await get(page, "ai")).jobs[0];
  expect(saved).toMatchObject({ question, state: "rules" });
  await job.getByText("Teach a preference").click();
  await job.getByLabel("Correction").fill(correction);
  await job.getByLabel("Only for sender").fill("review@example.com");
  page.once("dialog", (dialog) => dialog.dismiss());
  await button(job, "Approve correction").click();
  expect(await get(page, "memory")).not.toContainEqual(
    expect.objectContaining({ feedback: saved.id }),
  );
  const confirmDone = page.waitForEvent(
    "dialog",
    (dialog) => dialog.type() === "alert",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await button(job, "Approve correction").click();
  expect((await confirmDone).message()).toContain("Approved correction saved");
  expect(await get(page, "memory")).toContainEqual(
    expect.objectContaining({
      feedback: saved.id,
      contact: "review@example.com",
      text: correction,
    }),
  );
  await button(page, "Clear history").click();
  await expect(job).toHaveCount(0);
  expect((await get(page, "ai")).jobs).toEqual([]);
  const memoryRead = page.waitForResponse(
    (r) => r.url().endsWith("/api/memory") && r.request().method() === "GET",
  );
  await page.goto("/#AI%20Memory");
  const loaded = await memoryRead;
  expect(loaded.ok()).toBe(true);
  expect(await loaded.json()).toContainEqual(
    expect.objectContaining({ feedback: saved.id, text: correction }),
  );
  const row = page.getByRole("article").filter({ hasText: correction });
  await expect(row).toContainText("Approved feedback");
  await button(row, "Delete preference").click();
  await expect(row).toHaveCount(0);
  expect(await get(page, "memory")).not.toContainEqual(
    expect.objectContaining({ feedback: saved.id }),
  );
});
