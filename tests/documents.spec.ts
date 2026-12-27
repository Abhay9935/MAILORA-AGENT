import { test, expect } from "@playwright/test";
import { singleReads } from "./singleReads";
test.beforeEach(singleReads);
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));
import { zipSync, strToU8 } from "fflate";
import { readFileSync } from "node:fs";
test("local document preview, category correction and English OCR", async ({
  page,
}) => {
  page.on("pageerror", (e) => console.log(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 160));
  });
  const files = [
    readFileSync("tests/fixtures/scan.pdf"),
    Buffer.from(
      zipSync({
        "word/document.xml": strToU8("<w:p><w:t>Monday report</w:t></w:p>"),
      }),
    ),
    Buffer.from(
      zipSync({
        "xl/sharedStrings.xml": strToU8("<si><t>Meeting</t></si>"),
        "xl/worksheets/sheet1.xml": strToU8(
          '<row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>SUM(B2:B3)</f><v>42</v></c></row>',
        ),
      }),
    ),
  ];
  const image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 710;
    c.height = 180;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 710, 180);
    ctx.fillStyle = "black";
    ctx.font = "60px sans-serif";
    ctx.fillText("Monday meeting", 50, 110);
    return c.toDataURL().split(",")[1];
  });
  files.push(Buffer.from(image, "base64"));
  const msg = {
    id: "doc",
    threadId: "d",
    from: "Test <a@example.org>",
    to: "b@example.org",
    cc: "",
    labels: ["INBOX"],
    date: Date.now(),
    subject: "Document",
    body: "Read",
    attachments: ["scan.pdf", "report.docx", "invoice.xlsx", "meeting.png"].map(
      (name, i) => ({
        name,
        id: String(i),
        size: files[i].length,
      }),
    ),
  };
  let downloads = 0;
  await page.route("**/api/google/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/").pop()!;
    if (path === msg.attachments[3].id) downloads++;
    if (/^\d$/.test(path))
      return r.fulfill({
        body: files[Number(path)],
        contentType: "application/octet-stream",
      });
    return r.fulfill({
      json:
        path === "status"
          ? { email: msg.to, scopes: ["gmail"] }
          : path === "messages"
            ? [msg]
            : [],
    });
  });
  await page.goto("/#Smart%20Inbox");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.locator(".mx-item button").first().click();
  const category = page.getByLabel("Category for invoice.xlsx");
  await expect(category.locator("option").first()).toHaveText("Auto · Finance");
  await category.selectOption("Legal");
  await expect(category).toHaveValue("Legal");
  const preview = page.getByRole("button", { name: "Preview", exact: true });
  await preview.nth(2).click();
  await expect(page.locator("pre")).toContainText("Meeting");
  await expect(page.locator("pre")).toContainText("42");
  await expect(page.locator("pre")).not.toContainText("SUM");
  await preview.nth(1).click();
  await expect(page.locator("pre").first()).toContainText("Monday report");
  await page.getByText(/Scan text/).click();
  await expect(page.locator("pre").first()).toContainText("Meeting Monday", {
    timeout: 15000,
  });
  await preview.last().click();
  await expect(page.getByAltText("meeting.png")).toBeVisible();
  await page.getByText("Scan image · English").click();
  await expect(page.locator("pre").last()).toContainText("Monday meeting", {
    timeout: 10000,
  });
  expect(downloads).toBe(1);
  await page.reload();
  await page.locator(".mx-item button").first().click();
  await expect(category).toHaveValue("Legal");
});
test("offline inbox is opt-in, encrypted, locked and cleared on sign out", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const msg = {
    id: "snapshot",
    threadId: "d",
    from: "Test <a@example.org>",
    to: "b@example.org",
    cc: "",
    labels: ["INBOX"],
    date: Date.now(),
    subject: "Private sample",
    body: "Confidential test text",
    attachments: [],
  };
  await page.route("**/api/google/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/").pop()!;
    return r.fulfill({
      json:
        path === "status"
          ? { email: msg.to, scopes: ["gmail"] }
          : path === "messages"
            ? [msg]
            : [],
    });
  });
  await page.goto("/#Smart%20Inbox");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByText("Offline reading").click();
  const pass = "synthetic local passphrase";
  await page.getByLabel("Offline passphrase").fill(pass);
  await page.getByLabel(/Also download an encrypted file/).check();
  const transfer = page.waitForEvent("download");
  await page.getByText("Save encrypted copy").click();
  await expect(page.getByText(/Saved 1 messages/)).toBeVisible();
  const storage = () =>
    page.evaluate(() => localStorage.getItem("mailora.offline.v1"));
  expect(await storage()).not.toContain("Confidential");
  expect(readFileSync(await (await transfer).path(), "utf8")).toBe(
    await storage(),
  );
  await (await transfer).delete();
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill("wrong value");
  await page.getByText("Unlock copy").click();
  await expect(page.getByText(/Unable to unlock/)).toBeVisible();
  await page.getByLabel("Offline passphrase").fill(pass);
  await page.getByText("Unlock copy").click();
  await page.getByText("Private sample").click();
  await expect(page.getByText(/Confidential test/)).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search saved messages" });
  await search.fill("missing phrase");
  await expect(page.getByText("Private sample")).toBeHidden();
  await search.fill("CONFIDENTIAL");
  await expect(page.getByText("Private sample")).toBeVisible();
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(search).toHaveCount(0);
  await expect(page.getByText(/Confidential test/)).toHaveCount(0);
  await expect(page.getByLabel("Offline passphrase")).toBeFocused();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Remove offline copy" }).click();
  expect(await storage()).toBeTruthy();
  await context.setOffline(false);
  await page.reload();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await expect(
    page.getByLabel("Owner password", { exact: true }),
  ).toBeVisible();
  await expect.poll(storage).toBeNull();
});
test("analytics date filters and CSV export use the same events", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/engine", (r) =>
    r.fulfill({
      json: {
        items: [],
        activity: [1, 2].map((day) => ({
          agent: "Demo",
          action: "Activity" + day,
          result: "done",
          reason: "Private",
          at: new Date(2025, 0, day, 12).getTime(),
        })),
        stats: { jobs: 99 },
      },
    }),
  );
  await page.goto("/#Analytics");
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(process.env.TEST_PASSWORD!);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await page.getByLabel("From", { exact: true }).fill("2025-01-02");
  await expect(page.getByText(/1 logged events/)).toBeVisible();
  const wait = page.waitForEvent("download");
  await page.getByText("Download CSV").click();
  const csv = readFileSync(await (await wait).path(), "utf8");
  expect(csv).toContain("Activity2");
  expect(csv).not.toContain("Activity1");
  expect(csv).not.toContain("Private");
});
