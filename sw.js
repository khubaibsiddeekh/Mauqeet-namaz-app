/* ============================================================
   MAUQEET NAMAZ CLOCK - SERVICE WORKER
   Caches static shell files for installable PWA support
   while keeping /api/ requests fresh from the network.
   ============================================================ */

const CACHE_NAME = 'mauqeet-pwa-v1';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/board.html',
    '/style.css',
    '/shared.js',
    '/app.js',
    '/manifest.json',
    '/icon-192.png',
    '/icon-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key !== CACHE_NAME)
                    .map((oldKey) => caches.delete(oldKey))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    // Always try network first for API & health endpoints
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
        event.respondWith(fetch(event.request));
        return;
    }

    // Network-first with cache fallback for HTML/app shell so updates arrive fast
    event.respondWith(
        fetch(event.request)
            .then((networkResponse) => {
                if (networkResponse && networkResponse.ok) {
                    const copy = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                }
                return networkResponse;
            })
            .catch(() => caches.match(event.request))
    );
});
