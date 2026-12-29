// Pentad's service worker (APP-001): keeps the app's own files so it opens with no connection. It never touches
// /api: an answer about money is shown as saved only by the screen that says so. The build fills in FILES.
const FILES = ['FILES'];
const CACHE = `pentad-shell-${FILES.join('|').split('').reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7).toString(36)}`;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // A page: ask the network first, so an expired sign-in reaches the sign-in page. The saved shell is for no connection.
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/')));
  else if (FILES.includes(url.pathname) && url.pathname !== '/') e.respondWith(caches.match(url.pathname).then(hit => hit ?? fetch(e.request)));
});

/** Where a tap leads: a page of this app, or the start (ALR-004). An address of anyone else's is never opened. */
const inside = link => {
  try { const url = new URL(link, self.location.origin); return typeof link === 'string' && link.startsWith('/') && url.origin === self.location.origin ? url.href : self.location.origin; } catch { return self.location.origin; }
};

// The title and the text the Worker wrote, and nothing else: no buttons (ALR-003, ALR-004). A browser wants every push shown,
// so one that cannot be read still says something true.
self.addEventListener('push', e => {
  let said = {};
  try { said = e.data?.json() ?? {}; } catch { /* shown without its words */ }
  const known = typeof said.title === 'string' && typeof said.body === 'string';
  e.waitUntil(self.registration.showNotification(known ? said.title : 'Pentad', {
    body: known ? said.body : 'Open the app to see what is new.', icon: '/icons/icon-192.png', data: { link: said.link },
    // The same notice again takes the place of the first and is heard again: a safety notice repeats until it is seen (ALR-009).
    ...(typeof said.id === 'string' && said.id && { tag: said.id, renotify: true }),
  }));
});

// The page itself is opened, not only drawn: with an expired sign-in the browser then goes through it and comes back here (ALR-012).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const to = inside(e.notification.data?.link);
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    // Wherever the window goes, being refused the front must not keep it from the right screen.
    // No window comes back when it ends at another site, as an expired sign-in does. It has moved all the same.
    if (open) try { await open.focus().catch(() => {}); await open.navigate(to); return; } catch { /* that window cannot be moved: a new one can */ }
    await self.clients.openWindow(to);
  })());
});
