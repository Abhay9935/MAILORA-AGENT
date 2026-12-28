import type { Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { defaults } from "../apps/replyStyle";

export const fixtureOnly = process.env.UI_FIXTURE_ONLY === "1";

// Serve the real built SPA through the browser's route interceptor. This
// requires neither a listening socket nor a Google account.
export async function staticFixture(page: Page) {
  if (!fixtureOnly) return;
  const root = resolve("dist");
  await page.route("http://127.0.0.1:8794/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const path = resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    return path.startsWith(root + sep) && existsSync(path)
      ? route.fulfill({ path })
      : route.fulfill({ status: 404, body: "Fixture not found" });
  });
}

export async function syntheticWorkspace(page: Page, email: string) {
  await staticFixture(page);
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json =
      path === "/api/session"
        ? {
            authenticated: true,
            workspace: "synthetic-ui",
            batchReads: false,
            email,
          }
        : path === "/api/reply-style"
          ? defaults
          : path === "/api/settings"
            ? { paused: false }
            : path === "/api/priority"
              ? { enabled: false, senders: [] }
              : path === "/api/engine"
                ? { items: [] }
                : [
                      "/api/contact-tones",
                      "/api/relationships",
                      "/api/google/labels",
                    ].includes(path)
                  ? []
                  : {};
    return route.fulfill({ json });
  });
}
