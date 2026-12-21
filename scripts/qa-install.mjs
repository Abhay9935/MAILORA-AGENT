// Chromium's experimental PWA domain requires the default browser context.
// Use an isolated browser profile and a local-only origin with no mail backend.
import { chromium } from "@playwright/test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { preview } from "vite";
import assert from "node:assert/strict";
const root = mkdtempSync(resolve(tmpdir(), "mailos-install-"));
const server = await preview({
  configFile: false,
  build: { outDir: resolve("dist") },
  preview: { host: "127.0.0.1", port: 4179, strictPort: true, open: false },
});
const manifestId = server.resolvedUrls.local[0];
let context;
try {
  context = await chromium.launchPersistentContext(resolve(root, "profile"), {
    executablePath:
      !process.env.CI && existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : undefined,
    channel: "chromium",
    env: {
      ...process.env,
      HOME: root,
      XDG_DATA_HOME: resolve(root, "data"),
      XDG_CONFIG_HOME: resolve(root, "config"),
      XDG_CACHE_HOME: resolve(root, "cache"),
    },
  });
  const tab = context.pages()[0];
  await tab.goto(manifestId);
  const protocol = await context.newCDPSession(tab);
  await tab.waitForFunction(() => navigator.serviceWorker.controller);
  const { installabilityErrors } = await protocol.send(
    "Page.getInstallabilityErrors",
  );
  console.log("Installability", installabilityErrors);
  assert.deepEqual(installabilityErrors, []);
  for (let attempt = 1; attempt <= 2; attempt++) {
    await protocol.send("PWA.install", {
      manifestId,
      installUrlOrBundleUrl: manifestId,
    });
    console.log("Installed", attempt);
    await protocol.send("PWA.changeAppUserSettings", {
      manifestId,
      displayMode: "standalone",
    });
    try {
      const pending = context.waitForEvent("page", { timeout: 15000 });
      await protocol.send("PWA.launch", { manifestId });
      const app = await pending;
      await app.waitForURL(manifestId);
      console.log(
        "Window mode",
        await app.evaluate(() =>
          [
            "standalone",
            "browser",
            "minimal-ui",
            "window-controls-overlay",
          ].filter((m) => matchMedia("(display-mode: " + m + ")").matches),
        ),
      );
      await app.waitForFunction(
        () => matchMedia("(display-mode: standalone)").matches,
        undefined,
        { timeout: 5000 },
      );
      assert.match(await app.title(), /MailOS/);
      console.log("Standalone window verified");
    } finally {
      await protocol.send("PWA.uninstall", { manifestId });
      console.log("Uninstalled");
    }
  }
} finally {
  await context?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
