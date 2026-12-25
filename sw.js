const PREFIX = 'rally-control:' + self.registration.scope + ':';
const CACHE_NAME = PREFIX + '4.0-alpha.11';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'css/race-control.css',
  'js/race-control.js',
  'js/events.js',
  'js/sport-log.js',
  'js/simulator.js',
  'js/app.js',
  'js/geo.js',
  'js/gpx.js',
  'js/alerts.js',
  'js/wizard.js',
  'js/scoring.js',
  'js/parser.js',
  'js/map.js',
  'js/mapCanvas.js',
  'js/rallyranking_bridge.js',
  'js/export.js',
  'js/storage.js',
  'js/telegram-client.js',
  'favicon.png',
  'icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting(); // Force the waiting service worker to become the active service worker.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim()) // Force the newly active service worker to take control of all open clients.
  );
});

// Seule la coque de cette application est disponible en repli.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(request, {ignoreSearch:true});
    return response || Response.error();
  }));
});
