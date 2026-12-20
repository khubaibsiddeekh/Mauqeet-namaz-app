/* ============================================================
   MAUQEET NAMAZ CLOCK - SERVICE WORKER
   1. Caches static shell files for installable PWA support
   2. Handles background Web Push events (locked screen / closed app)
   3. Opens or focuses the app when user clicks a notification
   ============================================================ */

const CACHE_NAME = 'mauqeet-pwa-v2';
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

    // Always use network for API & health endpoints
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
        event.respondWith(fetch(event.request));
        return;
    }

    // Network-first with cache fallback for app shell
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

self.addEventListener('push', (event) => {
    let payload = {
        title: 'Mauqeet Namaz Alert',
        body: 'Prayer time is approaching.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'mauqeet-prayer-alert',
        url: '/'
    };

    if (event.data) {
        try {
            const parsed = event.data.json();
            payload = { ...payload, ...parsed };
        } catch (e) {
            const text = event.data.text();
            if (text) payload.body = text;
        }
    }

    const options = {
        body: payload.body,
        icon: payload.icon || '/icon-192.png',
        badge: payload.badge || '/icon-192.png',
        tag: payload.tag || 'mauqeet-prayer-alert',
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: [250, 100, 250, 100, 250],
        data: {
            url: payload.url || '/'
        }
    };

    event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetPath = (event.notification.data && event.notification.data.url) || '/';
    const targetUrl = new URL(targetPath, self.location.origin).href;

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
            for (const client of windowClients) {
                if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                    if ('navigate' in client && client.url !== targetUrl) {
                        client.navigate(targetUrl).catch(() => {});
                    }
                    return client.focus();
                }
            }
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
        })
    );
});
