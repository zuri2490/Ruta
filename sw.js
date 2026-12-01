// Service Worker para uso Offline del Geoportal INFyS 2026 — Estado de México
const APP_CACHE = 'infys2026-app-v11';
const TILE_CACHE = 'infys2026-tiles-v1';

const APP_ASSETS = [
  './',
  './index.html',
  './css/style.css?v=3',
  './js/app.js?v=11',
  './data/conglomerados.geojson',
  './data/campamentos.geojson',
  './data/rutas_unidas.geojson',
  './data/circuito_troncal.geojson',
  './data/puntos_control.geojson',
  './data/casetas_2025.geojson',
  './data/nucleos_agrarios.geojson',
  './data/search_index.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(APP_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== TILE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isTile =
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('openstreetmap.org') ||
    url.hostname.includes('basemaps.cartocdn.com');

  if (isTile) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        try {
          const resp = await fetch(event.request);
          if (resp && (resp.ok || resp.type === 'opaque')) {
            cache.put(event.request, resp.clone());
          }
          return resp;
        } catch (e) {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Network-first for app assets with cache fallback
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.ok && event.request.method === 'GET') {
          const copy = resp.clone();
          caches.open(APP_CACHE).then((c) => c.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});
