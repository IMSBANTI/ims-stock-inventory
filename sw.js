// IMS Asset & Inventory Manager - Offline-Ready PWA Service Worker (Stage 4)
const CACHE_NAME = 'ims-inventory-shell-v18';
const APP_SHELL_ASSETS = [
    '/',
    '/index.html',
    '/styles.css',
    '/app.js',
    '/demo-data.js',
    '/manifest.json',
    '/image/IMS-Logo-C.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL_ASSETS))
            .then(() => self.skipWaiting())
            .catch(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Never cache live API responses — always hit network first
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
        return;
    }

    // Same-origin app shell: Network-first with cache fallback for offline resilience
    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(req)
                .then((networkRes) => {
                    if (networkRes && networkRes.status === 200) {
                        const copy = networkRes.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                    }
                    return networkRes;
                })
                .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
        );
    }
});
