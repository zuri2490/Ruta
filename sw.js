// Service Worker para uso 100% Offline del Geoportal INFyS 2026 — Estado de México
const APP_CACHE = 'infys2026-app-v13';
const TILE_CACHE = 'infys2026-tiles-v2';

const APP_ASSETS = [
  './',
  './index.html',
  './css/style.css?v=3',
  './js/app.js?v=13',
  './data/conglomerados.geojson',
  './data/campamentos.geojson',
  './data/rutas_unidas.geojson',
  './data/circuito_troncal.geojson',
  './data/puntos_control.geojson',
  './data/casetas_2025.geojson',
  './data/nucleos_agrarios.geojson',
  './data/distancias_nucleos_cgl.geojson',
  './data/search_index.json',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js',
  'https://unpkg.com/shpjs@latest/dist/shp.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) =>
      Promise.all(APP_ASSETS.map((u) => cache.add(u).catch(() => {})))
    )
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
        const cached = await cache.match(event.request, { ignoreSearch: true });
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

  // Network-first for app assets with offline cache fallback
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && (resp.ok || resp.type === 'opaque') && event.request.method === 'GET') {
          const copy = resp.clone();
          caches.open(APP_CACHE).then((c) => c.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
