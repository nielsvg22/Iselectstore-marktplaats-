// Service worker for the mobile PostNL-print test page (/print-mobile).
// Scoped to its own file (not a site-wide sw.js) so it only ever affects
// that one page — this project has no other service worker to conflict with.

self.addEventListener("push", (event) => {
  let payload = { title: "PostNL-label", body: "Er staat een nieuw label klaar." };
  try {
    if (event.data) payload = event.data.json();
  } catch {
    // keep the default payload
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      data: { url: payload.url || "/print-mobile" },
      icon: "/favicon.ico",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/print-mobile";
  event.waitUntil(
    (async () => {
      const allClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.includes("/print-mobile")) {
          client.postMessage({ type: "label-ready" });
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })()
  );
});
