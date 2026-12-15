// Presyo service worker: lets the web app open offline.
// - Pages: network first (so new deploys show up), falling back to the cached copy.
// - Hashed bundles, fonts and images under /_expo/static/ and /assets/: cache first,
//   since a changed file gets a new name.
// - Everything else (price data under /data/, manifest, icons): network first, cached copy when offline.
// Only same-origin GETs are handled; /api/* and other origins are never cached.
// Bump CACHE to drop everything cached by an older worker.

const CACHE = 'presyo-v1';
const SHELL = ['/', '/index.html', '/manifest.json', '/logo192.png', '/logo512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function put(req, res) {
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}

function networkFirst(req, fallback) {
  return fetch(req)
    .then((res) => put(req, res))
    .catch(() => caches.match(req).then((hit) => hit || (fallback ? caches.match(fallback) : undefined)).then((hit) => hit || Response.error()));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, '/index.html'));
    return;
  }

  if (url.pathname.startsWith('/_expo/static/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res))));
    return;
  }

  event.respondWith(networkFirst(req));
});
