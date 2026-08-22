/* Waymark offline tile cache service worker. */
const CACHE = "waymark-tiles-v1";

const TILE_HOSTS = [
  "tile.openstreetmap.org",
  "tiles.openfreemap.org",
  "demotiles.maplibre.org",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (!TILE_HOSTS.includes(url.hostname)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreVary: true, ignoreSearch: false });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok && res.status === 200) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      } catch (err) {
        const fallback = await cache.match(url.pathname, { ignoreVary: true });
        if (fallback) return fallback;
        throw err;
      }
    })(),
  );
});
