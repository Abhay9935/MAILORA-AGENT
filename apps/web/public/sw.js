// Only the static offline reader is cached. Never cache tokens or API responses.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin === self.location.origin &&
    ["/reader", "/reader.js"].includes(url.pathname)
  ) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(url.pathname)),
    );
    return;
  }
  if (
    event.request.mode !== "navigate" ||
    url.origin !== self.location.origin ||
    url.pathname !== "/"
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      async () =>
        (await caches.match("/reader")) ||
        new Response(
          '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mailora</title><main style="font:18px system-ui;margin:10vh auto;max-width:32rem;padding:24px"><h1>You’re offline</h1><p>Connect to the internet to open Mailora.</p><a href="/">Try again</a></main></html>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        ),
    ),
  );
});
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: "window" })
      .then((tabs) =>
        tabs.forEach((tab) => tab.postMessage("mailora-refresh")),
      ),
  );
  event.waitUntil(
    self.registration.showNotification("Mailora", {
      body: "New mail arrived. Open your inbox to read it.",
      tag: "mailora-inbox",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/#Smart%20Inbox"));
});
