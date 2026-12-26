const CACHE = 'krikbuzz-shell-v16';
const SHELL = ['/', '/style.css', '/client.js', '/fan.js', '/venues.js', '/pages.js', '/predict.js', '/extras.js', '/manifest.webmanifest', '/icon-192.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Scorecards: newest from the network, with the last copy kept for offline use.
  if (/^\/api\/matches\/[^/]+\/scorecard$/.test(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => fetch(event.request).then(response => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    }).catch(async () => (await cache.match(event.request)) || Response.error())));
    return;
  }
  if (!SHELL.includes(url.pathname)) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request, { ignoreSearch: true })));
});
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data.json(); } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'Krikbuzz Live', {
    body: data.body, tag: data.tag, renotify: !!data.tag, icon: '/icon-192.png', data: { url: data.url || '/' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data.url, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(windows => {
    const open = windows.find(client => client.url === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
