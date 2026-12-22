// Exercise the real Worker and a disposable D1 database. Only Google's
// endpoints are simulated. Miniflare intercepts all outbound requests.
import { test, expect, type Page } from "@playwright/test";
import { randomBytes, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { get, put, type Env } from "../apps/api/shared";

test.describe.configure({ timeout: 75000 });
const owner = "owner@example.invalid";
let mf: Miniflare, env: Env;
const drafts: string[] = [];
const changes: {
  ids: string[];
  addLabelIds: string[];
  removeLabelIds: string[];
}[] = [];
const events: any[] = [];
const unexpected: string[] = [];
const downloads: string[] = [];
const files = new Map<string, Buffer>();
const labels: Record<string, string[]> = {
  a: ["INBOX", "UNREAD", "Label_1"],
  b: ["INBOX"],
};
const subjects: Record<string, string> = {
  a: "Lab assignment",
  b: "Meeting agenda",
};
function providerMessage(id: string) {
  return {
    id,
    threadId: id,
    internalDate: String(Date.now()),
    labelIds: labels[id],
    payload: {
      mimeType: id === "b" ? "text/html" : "text/plain",
      headers: [
        { name: "From", value: "professor@example.invalid" },
        { name: "To", value: owner },
        { name: "Subject", value: subjects[id] },
      ],
      body: {
        data: Buffer.from(
          id === "b"
            ? '<!-- conditional --><script>evil()</script><img src="https://tracker.invalid/pixel"><p>Agenda &amp; notes</p><a href="https://docs.invalid/agenda">Read</a><blockquote>Old agenda</blockquote><p>Current response</p>'
            : "Please review this week",
        ).toString("base64url"),
      },
    },
  };
}

async function provider(req: Request) {
  const url = new URL(req.url);
  const path = url.pathname;
  const body = req.method === "GET" ? null : await req.json();
  const json = Response.json;
  if (url.hostname === "gmail.googleapis.com") {
    if (path.endsWith("/labels"))
      return json({ labels: [{ id: "Label_1", name: "School" }] });
    if (path.endsWith("/drafts") || path.endsWith("/drafts/d1")) {
      drafts.push(Buffer.from(body.message.raw, "base64url").toString());
      return json({ id: "d1" });
    }
    if (path.endsWith("/messages/batchModify")) {
      changes.push(body);
      for (const id of body.ids)
        labels[id] = [...new Set([...labels[id], ...body.addLabelIds])].filter(
          (label) => !body.removeLabelIds.includes(label),
        );
      return new Response(null, { status: 204 });
    }
    const id = path.split("/").at(-1)!;
    if (path.includes("/attachments/") && files.has(id)) {
      downloads.push(id);
      return json({ data: files.get(id)!.toString("base64url") });
    }
    if (labels[id] && path.includes("/messages/"))
      return json(providerMessage(id));
    if (labels[id] && path.includes("/threads/"))
      return json({ messages: [providerMessage(id)] });
  }
  if (
    url.hostname === "www.googleapis.com" &&
    path.endsWith("/primary/events")
  ) {
    if (req.method === "POST") {
      const item = { ...body, id: "created" };
      events.push(item);
      return json(item);
    }
    if (req.method === "GET") {
      const start = Date.parse(url.searchParams.get("timeMin")!),
        end = Date.parse(url.searchParams.get("timeMax")!);
      return json({
        items: events.filter(
          (e) =>
            Date.parse(e.start.dateTime) < end &&
            Date.parse(e.end.dateTime) > start,
        ),
      });
    }
  }
  unexpected.push(req.method + " " + path);
  return new Response(null, { status: 403 });
}

test.beforeAll(async ({ baseURL }) => {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  const bindings = {
    ORIGIN: baseURL!,
    ADMIN_PASSWORD: randomBytes(20).toString("hex"),
    KEY: randomBytes(32).toString("base64"),
    OWNER_EMAIL: owner,
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
  };
  const built = await build({
    entryPoints: [config.main],
    format: "esm",
    bundle: true,
    write: false,
  });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      cf: false,
      script: built.outputFiles[0].text,
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      bindings,
      d1Databases: ["DB"],
      outboundService: provider,
    }),
  );
  env = { ...bindings, DB: await mf.getD1Database("DB") };
  const dir = config.d1_databases[0].migrations_dir;
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = readFileSync(dir + "/" + file, "utf8");
    await env.DB.batch(
      unstable_splitSqlQuery(sql).map((s) => env.DB.prepare(s)),
    );
  }
  await put(env, "google", "grant", {
    email: owner,
    scopes: ["gmail", "calendar"],
    token: "fixture",
    expires: Date.now() + 3600000,
  });
  for (const id of Object.keys(labels))
    await put(env, "messages", id, {
      id,
      threadId: id,
      subject: subjects[id],
      labels: labels[id],
      date: Date.now(),
      from: "professor@example.invalid",
      to: owner,
      cc: "",
      body: "Please review this week",
      attachments: [],
    });
});
test.afterAll(async () => {
  await mf?.dispose();
});
test.afterEach(() => expect(unexpected).toEqual([]));

async function open(page: Page, hash: string) {
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      headers = await req.allHeaders();
    delete headers["accept-encoding"];
    const res = await mf.dispatchFetch(req.url(), {
      method: req.method(),
      headers,
      body: req.postDataBuffer(),
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  await page.goto("/#" + hash);
  await page
    .getByLabel("Owner password", { exact: true })
    .fill(env.ADMIN_PASSWORD);
  await page.getByText("Unlock workspace", { exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    decodeURIComponent(hash),
    { timeout: 10000 },
  );
}

test("compose a rich draft with signature and attachment, schedule and cancel", async ({
  page,
}) => {
  await open(page, "Smart%20Inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByText("Signature", { exact: true }).click();
  await editor.getByLabel("Plain text signature").fill("A. Student");
  await editor.getByRole("button", { name: "Save signature" }).click();
  await expect.poll(() => get(env, "settings", "signature")).toBe("A. Student");
  const message = editor.getByLabel("Message", { exact: true });
  await message.fill("Review attached");
  await message.selectText();
  await editor.getByRole("button", { name: "Bold" }).click();
  await editor.getByRole("button", { name: "Insert signature" }).click();
  await expect(editor.locator(".mx-body strong")).toHaveText("Review attached");
  await editor.getByLabel("Subject", { exact: true }).fill("Lab handoff");
  await editor.getByLabel("CC", { exact: true }).fill("review@example.invalid");
  await editor
    .getByLabel("BCC", { exact: true })
    .fill("private@example.invalid");
  await editor.locator("input[type=file]").setInputFiles({
    name: "lab.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("lab contents"),
  });
  await editor.getByLabel("Delay in minutes", { exact: false }).fill("60");
  await editor
    .getByLabel("TO", { exact: true })
    .fill("professor@example.invalid");
  await expect(editor.getByText("Saved in Gmail drafts")).toBeVisible({
    timeout: 12000,
  });
  expect(drafts.at(-1)).toContain("Bcc: private@example.invalid");
  expect(drafts.at(-1)).toContain("multipart/alternative");
  expect(drafts.at(-1)).toContain('filename="lab.txt"');
  expect(drafts.at(-1)).toContain(
    Buffer.from("lab contents").toString("base64"),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Queue delivery" }).click();
  await page
    .getByText("Review or cancel pending mail", { exact: false })
    .click();
  const job = await env.DB.prepare(
    "SELECT id,due,state FROM engine_jobs WHERE kind='send'",
  ).first<{ id: string; due: number; state: string }>();
  expect(job?.state).toBe("queued");
  expect(job!.due).toBeGreaterThan(Date.now() + 3500000);
  expect(await get(env, "outbox", job!.id)).toMatchObject({
    subject: "Lab handoff",
    body: "**Review attached**\n\n-- \nA. Student",
    rich: true,
  });
  await page.getByRole("button", { name: "Cancel delivery" }).click();
  await expect(page.getByText("No pending deliveries.")).toBeVisible();
  expect(await get(env, "outbox", job!.id)).toBeNull();
  expect(
    await env.DB.prepare("SELECT state FROM engine_jobs WHERE id=?")
      .bind(job!.id)
      .first("state"),
  ).toBe("cancelled");
});

test("filter cached mail, snooze and restore, bulk apply a label and undo changed messages only", async ({
  page,
}) => {
  await open(page, "Smart%20Inbox");
  const filter = page.getByLabel("Filter loaded messages");
  const list = page.locator(".mx-item");
  await expect(list).toHaveCount(2);
  await filter.selectOption("unread");
  await expect(list).toHaveCount(1);
  await list.getByRole("button", { name: /Lab assignment/ }).click();
  await page.getByLabel("Snooze in MailOS").selectOption("24");
  await expect(list).toHaveCount(0);
  const until = await env.DB.prepare(
    "SELECT at FROM records WHERE bucket='snooze' AND id='a'",
  ).first<number>("at");
  expect(until!).toBeGreaterThan(Date.now() + 23 * 3600000);
  await page.getByRole("button", { name: "Snoozed", exact: true }).click();
  await list.getByRole("button", { name: /Lab assignment/ }).click();
  await page.getByRole("button", { name: /Unsnooze/ }).click();
  await expect(list).toHaveCount(0);
  expect(
    await env.DB.prepare(
      "SELECT at FROM records WHERE bucket='snooze' AND id='a'",
    ).first(),
  ).toBeNull();
  await page
    .locator(".mx-folders")
    .getByRole("button", { name: "Inbox", exact: true })
    .click();
  await page.getByRole("button", { name: "Select first 2" }).click();
  await page.getByLabel("Apply label").selectOption("Label_1");
  await expect(page.getByText("Updated 1 message(s).")).toBeVisible();
  expect(changes[0]).toEqual({
    ids: ["b"],
    addLabelIds: ["Label_1"],
    removeLabelIds: [],
  });
  expect((await get(env, "messages", "b")).labels).toContain("Label_1");
  await page.getByRole("button", { name: "Undo last change" }).click();
  await expect(
    page.getByText("Reversed changes to 1 message(s)."),
  ).toBeVisible();
  expect(changes[1]).toEqual({
    ids: ["b"],
    addLabelIds: [],
    removeLabelIds: ["Label_1"],
  });
  expect((await get(env, "messages", "a")).labels).toContain("Label_1");
  expect((await get(env, "messages", "b")).labels).not.toContain("Label_1");
});

test("calendar detects overlap, suggests a free time and sends only the approved invitation", async ({
  page,
}) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 8 - (date.getUTCDay() || 7));
  const day = date.toISOString().slice(0, 10);
  events.push({
    id: "lecture",
    summary: "Lecture",
    start: { dateTime: day + "T03:30:00.000Z" },
    end: { dateTime: day + "T04:00:00.000Z" },
  });
  await open(page, "Calendar");
  await page.getByLabel("View", { exact: true }).selectOption("Day");
  await page.getByLabel("Date", { exact: true }).fill(day);
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible();
  await page.getByRole("button", { name: "New event" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title").fill("Project planning");
  await form.getByLabel("Guest emails").fill("guest@example.invalid");
  await form.getByLabel("Reminder").selectOption("15");
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    return dialog.message().startsWith("Send invitations")
      ? dialog.accept()
      : dialog.dismiss();
  });
  const save = form.getByRole("button", { name: "Save to Google Calendar" });
  await save.click();
  await expect.poll(() => dialogs[0]).toContain("overlaps");
  expect(events).toHaveLength(1);
  await form.getByRole("button", { name: "Find times this week" }).click();
  await form
    .getByRole("button", { name: day.slice(5) + " 09:30 – 10:00" })
    .click();
  await save.click();
  await expect(
    page.getByRole("button", { name: /Project planning/ }),
  ).toBeVisible();
  expect(dialogs).toHaveLength(2);
  expect(dialogs[1]).toContain("guest@example.invalid");
  expect(events[1]).toMatchObject({
    summary: "Project planning",
    start: { dateTime: day + "T04:00:00.000Z" },
    end: { dateTime: day + "T04:30:00.000Z" },
    attendees: [{ email: "guest@example.invalid" }],
    reminders: {
      useDefault: false,
      overrides: [{ method: "popup", minutes: 15 }],
    },
  });
});

test("reads an HTML-only thread without trackers and pins it on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const external: string[] = [];
  await page.route("https://**", (route) => {
    external.push(new URL(route.request().url()).hostname);
    return route.abort();
  });
  await open(page, "Smart%20Inbox");
  const agenda = page
    .locator(".mx-item")
    .getByRole("button", { name: /Meeting agenda/ });
  await agenda.click();
  const reader = page.locator(".mx-entry .mx-body");
  await expect(reader).toContainText("Agenda & notes");
  await expect(reader).not.toContainText("conditional");
  await expect(reader.locator("img, script")).toHaveCount(0);
  await expect(
    reader.getByText("Old agenda", { exact: false }).last(),
  ).not.toBeVisible();
  await expect(
    reader.getByText("Current response", { exact: false }).first(),
  ).toBeVisible();
  await reader.getByText("Quoted text", { exact: false }).click();
  await expect(reader.locator(".mx-quote div")).toContainText("Old agenda");
  await expect(reader.locator(".mx-quote div")).toBeVisible();
  const destination = reader.getByRole("link", {
    name: "https://docs.invalid/agenda",
  });
  await expect(destination).toHaveAttribute("rel", /noreferrer/);
  page.once("dialog", (d) => d.dismiss());
  await destination.click();
  expect(external).toEqual([]);
  await page
    .getByRole("button", { name: "Pin in MailOS", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Unpin in MailOS" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to list" }).click();
  await page.getByLabel("Filter loaded messages").selectOption("pinned");
  await expect(page.locator(".mx-item")).toHaveCount(1);
  await agenda.click();
  await page.getByRole("button", { name: "Unpin in MailOS" }).click();
  await expect(page.locator(".mx-item")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("uses a saved template only after confirmation and keeps the recipient unchanged", async ({
  page,
}) => {
  await open(page, "Smart%20Inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const editor = page.getByRole("dialog");
  const body = editor.getByLabel("Message", { exact: true });
  const subject = editor.getByLabel("Subject", { exact: true });
  await subject.fill("Invitation");
  await body.fill("Thanks for the invitation");
  await editor.getByText("Message templates", { exact: true }).click();
  await editor.getByLabel("Template name").fill("Acknowledge");
  await editor.getByRole("button", { name: "Save template" }).click();
  await editor.getByText("Acknowledge", { exact: true }).click();
  await body.fill("Work in progress");
  await subject.fill("Other");
  await editor.getByLabel("TO", { exact: true }).fill("new@example.invalid");
  page.once("dialog", (d) => d.dismiss());
  await editor.getByRole("button", { name: "Use template" }).click();
  await expect(body).toHaveValue("Work in progress");
  page.once("dialog", (d) => d.accept());
  await editor.getByRole("button", { name: "Use template" }).click();
  await expect(body).toHaveValue("Thanks for the invitation");
  await expect(subject).toHaveValue("Invitation");
  await expect(editor.getByLabel("TO", { exact: true })).toHaveValue(
    "new@example.invalid",
  );
  page.once("dialog", (d) => d.accept());
  await editor.getByRole("button", { name: "Remove template" }).click();
  await expect(editor.getByText("No templates saved yet.")).toBeVisible();
});

test("finds files locally, previews text and transfers a DOCX only after consent", async ({
  page,
  baseURL,
}) => {
  const python = process.platform === "win32" ? "python" : "python3";
  const doc = execFileSync(python, [
    "-c",
    `
import io, zipfile, sys
data = io.BytesIO()
with zipfile.ZipFile(data, "w") as archive:
    archive.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:t>Invoice due 2027-01-25.</w:t></w:p></w:document>')
sys.stdout.buffer.write(data.getvalue())
`,
  ]);
  const notes = Buffer.from("Receipt 123\nPayment details");
  files.set("doc", doc);
  files.set("notes", notes);
  for (const id of ["a", "b"]) {
    const source = await get(env, "messages", id);
    await put(env, "messages", id, {
      ...source,
      attachments: [
        {
          id: "notes",
          name: "Receipt.txt",
          size: notes.length,
          type: "text/plain",
        },
        ...(id === "a"
          ? [
              {
                id: "doc",
                name: "Invoice.docx",
                size: doc.length,
                type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              },
            ]
          : []),
      ],
    });
  }
  const token = randomBytes(36).toString("hex");
  await env.DB.prepare("INSERT INTO ai_device(id,token_hash) VALUES(1,?)")
    .bind(createHash("sha256").update(token).digest("hex"))
    .run();
  await open(page, "Smart%20Inbox");
  await page
    .locator(".mx-folders")
    .getByRole("button", { name: "Attachments" })
    .click();
  const list = page.locator(".mx-file");
  const category = page.getByLabel("Filter attachments");
  await expect(list).toHaveCount(3);
  await category.selectOption("Possible duplicates");
  await expect(list).toHaveCount(2);
  const query = page.getByLabel("Find attachments");
  await query.fill("Lab assignment");
  await expect(list).toHaveCount(1);
  expect(downloads).toEqual([]);
  await list.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Receipt 123");
  await page.keyboard.press("Escape");
  await category.selectOption("Invoices");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(list).toHaveCount(1);
  const request = list.getByRole("button", {
    name: "Request local text preview",
  });
  page.once("dialog", (d) => d.dismiss());
  await request.click();
  expect(downloads).toEqual(["notes"]);
  page.once("dialog", (d) => d.accept());
  await request.click();
  await expect(
    list.getByText("Queued for the paired computer.", { exact: false }),
  ).toBeVisible();
  expect(downloads).toEqual(["notes", "doc"]);
  const send = (path: string, data: unknown) =>
    mf.dispatchFetch(baseURL + "/api/companion/" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const job: any = await (await send("claim", { documents: true })).json();
  expect(job.document.suffix).toBe(".docx");
  const answer = execFileSync(
    python,
    [
      "-c",
      `
import sys, json
sys.path.insert(0, "local-companion")
from mailos import document_report
print(document_report(json.load(sys.stdin)))
`,
    ],
    { input: JSON.stringify(job.document), encoding: "utf8" },
  );
  expect(
    (await send("result", { id: job.id, lease: job.lease, answer })).ok,
  ).toBeTruthy();
  await list.getByRole("button", { name: "Check text preview" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Invoice due 2027-01-25.",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
