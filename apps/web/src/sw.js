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
