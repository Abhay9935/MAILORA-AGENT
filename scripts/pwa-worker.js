// SHELL and VERSION are generated in vite.config.ts. No runtime cache writes.
const PREFIX = "mailos-shell-";
const CURRENT = PREFIX + VERSION;

self.addEventListener("install", (event) => {
  event.waitUntil(installShell());
});

async function installShell() {
  const cache = await caches.open(CURRENT);
  try {
    // One atomic addAll. A missing chunk, SPA fallback, redirect or mixed
    // deployment must not evict the currently usable version.
    await cache.addAll(
      Array.from(
        SHELL,
        ([path, integrity]) =>
          new Request(path, {
            credentials: "omit",
            mode: "same-origin",
            cache: "reload",
            redirect: "error",
            integrity,
          }),
      ),
    );
  } catch (error) {
    await caches.delete(CURRENT);
    throw error;
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});

async function olderCaches() {
  return (await caches.keys()).filter(
    (name) => name.startsWith(PREFIX) && name !== CURRENT,
  );
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activateShell());
});

async function activateShell() {
  // Keep one previous generation of lazy chunks for other open tabs.
  const obsolete = (await olderCaches()).slice(0, -1);
  await Promise.all(obsolete.map((name) => caches.delete(name)));
  await self.clients.claim();
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  if (
    request.method === "POST" &&
    url.pathname === "/share" &&
    request.mode === "navigate"
  ) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (
    request.method !== "GET" ||
    request.headers.has("authorization") ||
    request.headers.has("range")
  )
    return;
  if (SHELL.has(url.pathname) || url.pathname.startsWith("/assets/")) {
    event.respondWith(serveShell(request, url.pathname));
  }
});

async function serveShell(request, path) {
  const names = SHELL.has(path) ? [CURRENT] : await olderCaches();
  for (const cacheName of names) {
    const hit = await caches.match(path, { cacheName, ignoreVary: true });
    if (hit) return hit;
  }
  return fetch(request);
}

// Text is offered to the draft editor for review, never sent or cached.
// Fragments are local to the browser, unlike query strings.
async function receiveShare(request) {
  if (
    !request.headers
      .get("content-type")
      ?.startsWith("application/x-www-form-urlencoded")
  ) {
    return new Response("Share text or a link only.", { status: 415 });
  }
  const data = await request.formData();
  const text = ["title", "text", "url"]
    .map((key) => data.get(key))
    .filter(Boolean)
    .join("\n");
  if (text.length > 10000)
    return new Response("Shared text too long.", { status: 413 });
  return Response.redirect(
    new URL("/#share=" + encodeURIComponent(text), self.location.origin),
    303,
  );
}

const previews = new Map([
  ["urgent", "Urgent mail"],
  ["deadline", "Upcoming deadline"],
  ["business", "Business inquiry"],
  ["approval", "Decision awaiting approval"],
  ["meeting", "Meeting reminder"],
  ["failure", "Workflow failed"],
  ["brief", "Daily briefing ready"],
]);

self.addEventListener("push", (event) => {
  let preview;
  try {
    preview = previews.get(event.data?.json()?.category);
  } catch {
    // Never show raw payloads or message content.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification("MailOS", {
        body: preview ?? "Open MailOS to review an update.",
        icon: "/icon-192.png",
        badge: "/badge-96.png",
      }),
      self.navigator.setAppBadge?.().catch(() => {}),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openApp());
});

async function openApp() {
  await self.navigator.clearAppBadge?.().catch(() => {});
  const [active] = await self.clients.matchAll({ type: "window" });
  if (active) return active.focus();
  return self.clients.openWindow("/");
}
