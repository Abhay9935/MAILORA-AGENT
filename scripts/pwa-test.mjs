// Run after building. Isolated static server, no credentials or remote APIs.
import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { storageKey, unlockVault } from "../apps/web/OfflineVault.ts";
const root = process.argv[2] ?? "dist";
const worker = readFileSync(root + "/sw.js", "utf8");
const assets = new Map(
  JSON.parse(worker.split("\n")[0].slice("const SHELL = new Map(".length, -2)),
);

// Seed a fresh encrypted vault with the real app code.
// This server deliberately has no session or sync endpoint.
const password = crypto.randomUUID();
const vault = new Map();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key) => vault.get(key) ?? null,
    setItem: (key, val) => vault.set(key, val),
  },
});
await unlockVault(password, null, crypto.randomUUID());
const browser = await chromium.launch({
  executablePath:
    !process.env.CI && existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined,
});
let ver = 1,
  failed = false;
const logs = [];
const server = createServer((req, res) => {
  logs.push(req.url);
  const file = req.url === "/" ? "/index.html" : req.url;
  const type = {
    js: "text/javascript",
    html: "text/html",
    css: "text/css",
    woff2: "font/woff2",
    svg: "image/svg+xml",
    png: "image/png",
    webmanifest: "application/manifest+json",
  }[file.split(".").pop()];
  if (!type || (!assets.has(req.url) && file !== "/sw.js")) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader("content-type", type);
  const data = readFileSync(root + file);
  if (file === "/sw.js")
    res.end(
      data
        .toString()
        .replace(/const VERSION = "[^"]+"/, 'const VERSION = "' + ver + '"'),
    );
  else if (file === "/index.html" && failed) res.end("should fail");
  else res.end(data);
}).listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const url = "http://127.0.0.1:" + server.address().port;
  const ctx = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: url,
          localStorage: [{ name: storageKey, value: vault.get(storageKey) }],
        },
      ],
    },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  console.log("installed");
  await ctx.setOffline(true);
  assert((await page.reload()).fromServiceWorker());
  assert(
    await page.evaluate(() =>
      fetch("/api/health").then(
        () => false,
        () => true,
      ),
    ),
  );
  assert(
    await page.evaluate(() =>
      fetch("/?token=x").then(
        () => false,
        () => true,
      ),
    ),
  );
  console.log("offline cache ok");
  await page.evaluate(() => {
    const f = document.createElement("form");
    f.action = "/share";
    f.method = "POST";
    f.innerHTML = '<input name="text" value="hello world"/>';
    document.body.append(f);
    f.submit();
  });
  await expect(page.getByText(/share is waiting/)).toBeVisible();
  assert.equal(page.url(), url + "/#Device");
  assert.equal(logs.filter((p) => p.includes("share")).length, 0);
  const unlock = async () => {
    await page.getByLabel("Draft passphrase").fill(password);
    await page.getByRole("button", { name: "Unlock drafts" }).click();
  };
  await unlock();
  await page.getByRole("button", { name: "Import shared text" }).click();
  const message = page.getByLabel("Draft message");
  await expect(message).toHaveValue("hello world");
  console.log("offline share POST ok");
  await ctx.setOffline(false);
  const update = async () =>
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update();
      const sw = reg.installing;
      if (sw)
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("Update timed out")), 30000);
          sw.addEventListener("statechange", () => {
            if (sw.state === "installed" || sw.state === "redundant") {
              clearTimeout(timer);
              resolve();
            }
          });
        });
      return (await caches.keys()).sort();
    });
  // Finish any check triggered by the online event before simulating a release.
  await update();
  ver = 2;
  failed = true;
  assert.deepEqual(await update(), ["mailos-shell-1"]);
  console.log("integrity-protected update rollback");
  failed = false;
  for (let i = 2; i <= 3; i++) {
    ver = i;
    await update();
    await page.waitForFunction(
      async () => !!(await navigator.serviceWorker.ready).waiting,
    );
    const apply = page.getByRole("button", { name: "Update and reload" });
    if (i === 2) {
      await apply.click();
      await expect(page.getByText(/Save your draft and close/)).toBeVisible();
      await expect(message).toHaveValue("hello world");
      await page.getByRole("button", { name: "Save draft" }).click();
      await expect(page.getByText(/1 pending/)).toBeVisible();
    }
    await Promise.all([page.waitForEvent("load"), apply.click()]);
    await unlock();
    await expect(page.getByText(/1 pending/)).toBeVisible();
    await page.getByRole("button", { name: "hello world" }).click();
    await expect(message).toHaveValue("hello world");
    assert.deepEqual(await page.evaluate(() => caches.keys()), [
      "mailos-shell-" + (i - 1),
      "mailos-shell-" + i,
    ]);
  }
  console.log("update and cleanup ok");
} finally {
  await browser.close();
  server.close();
}
