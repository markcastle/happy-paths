/* Waymark offline tile cache service worker. */
const CACHE = "waymark-tiles-v2";
const OLD_CACHES = ["waymark-tiles-v1"];

/* Saved tiles are refreshed after this long, and the cache never grows past
   MAX_TILES entries (oldest are dropped first). */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_TILES = 12000;
const STAMP = "x-waymark-cached";

const TILE_HOSTS = [
  "tile.openstreetmap.org",
  "tiles.openfreemap.org",
  "demotiles.maplibre.org",
];

function stamp(res) {
  const headers = new Headers(res.headers);
  headers.set(STAMP, String(Date.now()));
  /* Constructing a new Response around an already-decoded cross-origin body
     while retaining content-encoding/content-length corrupts cached PBFs. */
  headers.delete("content-encoding");
  headers.delete("content-length");
  return res.blob().then((body) =>
    new Response(body, { status: res.status, statusText: res.statusText, headers }),
  );
}

function cachedAt(res) {
  const raw = res && res.headers.get(STAMP);
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : 0;
}

function isStale(res) {
  return Date.now() - cachedAt(res) > MAX_AGE_MS;
}

async function prune() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const entries = [];
  for (const req of keys) {
    const res = await cache.match(req, { ignoreVary: true });
    const at = cachedAt(res);
    if (!res || Date.now() - at > MAX_AGE_MS * 2) {
      await cache.delete(req);
      continue;
    }
    entries.push({ req, at });
  }
  if (entries.length > MAX_TILES) {
    entries.sort((a, b) => a.at - b.at);
    const excess = entries.slice(0, entries.length - MAX_TILES);
    for (const e of excess) await cache.delete(e.req);
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await Promise.all(OLD_CACHES.map((name) => caches.delete(name)));
    await self.clients.claim();
    await prune();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "waymark-prune") {
    event.waitUntil(prune());
  }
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

      if (hit && !isStale(hit)) return hit;

      if (hit) {
        // Expired: refresh in the background, serve the saved tile meanwhile.
        event.waitUntil(
          fetch(req)
            .then((res) => {
              if (res && res.ok && res.status === 200) return stamp(res).then((saved) => cache.put(req, saved));
            })
            .catch(() => {}),
        );
        return hit;
      }

      try {
        const res = await fetch(req);
        if (res && res.ok && res.status === 200) {
          event.waitUntil(stamp(res.clone()).then((copy) => cache.put(req, copy)).catch(() => {}));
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
