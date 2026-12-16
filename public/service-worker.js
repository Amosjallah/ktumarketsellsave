/*
 * HairBudget service worker.
 *
 * It makes the shop installable on a phone's home screen, lets the site tell
 * an open tab when a new version is ready, and shows order alerts on staff
 * phones. It does not cache pages or product data, so shoppers always see
 * live prices and stock.
 */

self.addEventListener('install', () => {
  // Wait for the page to ask before taking over (see components/UpdatePrompt.tsx).
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ── Order alerts (sent by lib/push.ts) ───────────────────────────────── */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (err) {
    data = { body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'HairBudget';
  const options = {
    body: data.body || '',
    icon: '/admin-icon-192.png',
    badge: '/admin-badge-96.png',
    data: { url: data.url || '/admin/orders' },
  };
  if (data.tag) {
    options.tag = data.tag;
    options.renotify = true;
  }

  // A phone must always be shown something for a push, or the browser may
  // stop delivering them.
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || '/admin/orders',
    self.location.origin
  );
  // Only ever open this site's own pages.
  const url = target.origin === self.location.origin ? target.href : self.location.origin + '/admin/orders';

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        let path = '';
        try {
          path = new URL(client.url).pathname;
        } catch (err) {
          path = '';
        }
        if (path.startsWith('/admin') && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) {
            try {
              await client.navigate(url);
            } catch (err) {
              // The open page stays where it is; the alert has still been dealt with.
            }
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
