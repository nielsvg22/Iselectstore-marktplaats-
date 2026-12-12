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
      data: { invoiceUrl: payload.invoiceUrl, labelUrl: payload.labelUrl },
      icon: "/favicon.ico",
    })
  );
});

// Opens the invoice and label PDFs each in their own tab, straight into the
// browser's native PDF viewer (Safari and Chrome both show a print/share
// icon there) — no intermediate app page, so printing is a single tap.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { invoiceUrl, labelUrl } = event.notification.data || {};
  event.waitUntil(
    (async () => {
      if (invoiceUrl) await clients.openWindow(invoiceUrl);
      if (labelUrl) await clients.openWindow(labelUrl);
      if (!invoiceUrl && !labelUrl) await clients.openWindow("/print-mobile");
    })()
  );
});
